// set.js — место действия одним проходом: задник, спроецированный на настоящую стену и пол, плюс живая тень, контакт и отражение.
// Задник нарисован под камеру «в рост», поэтому проекция тем же объективом кладёт рисованный пол ровно на y = 0:
// при движении камеры появляется честный параллакс, а тень и отражение ложатся поверх рисунка.
import * as THREE from 'three';
import { PLATE_CAM, WALL_Z, TABLE_SIZE } from './places.js';

const FLOOR_PX = 256;        // буфер пола: R — свет ключа, G — контактное затенение
const CONTACT_PX = 128, CONTACT_H = .42;   // съёмка снизу: всё, что ниже 42 см над полом, темнит пол
const BOKEH_W = 270, BOKEH_R = 30;         // размытый двойник задника: ширина и радиус кружка в пикселях задника
const ZOOM_MAX = 2.6;        // насколько рисунок может вырасти, чтобы закрыть широкий кадр: пику твирла нужно до 2,1

const setVS = `
varying vec3 vDir; uniform mat4 uInvVP; uniform vec3 uCam; uniform mat3 uSetRot;
void main() { vec4 f = uInvVP * vec4( position.xy, 1., 1. ); vDir = uSetRot * ( f.xyz / f.w - uCam ); gl_Position = vec4( position.xy, 1., 1. ); }`;

const setFS = `
#ifndef saturate
#define saturate( a ) clamp( a, 0., 1. )
#endif
varying vec3 vDir; uniform vec3 uCamSet; uniform mat4 uPlateVP; uniform float uWallZ, uZoom, uJoin;   // uJoin: высота линии пола на рисунке
uniform sampler2D tA, tB, tBokA, tBokB, tTable, tFloor, tRefl; uniform float uPlateMix, uFocus, uTableA, uTableB, uFade;
uniform vec4 uRect; uniform mat4 uReflVP; uniform mat3 uSetInv; uniform vec4 uRefl; // uRefl: сила, размытие, есть ли, радиус фигуры
uniform vec3 uShTint, uFig; uniform vec4 uSh; uniform vec2 uGlow; uniform vec2 uReflPx; uniform vec4 uBack, uShaft; uniform vec3 uTone; uniform float uAsp, uTime, uDeep; // uDeep: за краем пола земля продолжается (сад) — тень идёт по ней дальше
vec2 mirror( vec2 u ) { return 1. - abs( 1. - mod( u, 2. ) ); }
// Фон — сцена для платья: тише, темнее и глубже рисунка (uBack: яркость, насыщенность, глубина полутонов, тень за фигурой).
// Яркими остаются только нарисованные окна и лампы: они чуть выше единицы и дают настоящее сияние.
vec3 hdr( vec3 c, float g ) { float l = dot( c, vec3( .3, .55, .15 ) ), hi = smoothstep( .46, .92, l ); c = mix( vec3( l ), c, mix( uBack.y, 1.05, hi * hi ) ) * mix( uTone, vec3( 1. ), hi ); return c * ( mix( uBack.x * mix( 1., min( l * 1.9, 1.15 ), uBack.z ), 1., hi * .72 ) + g * smoothstep( .74, 1., l ) ); }
vec3 plate( vec2 u, float blur ) {
  vec3 a = hdr( texture2D( tA, u ).rgb, uGlow.x ), b = hdr( texture2D( tB, u ).rgb, uGlow.y );
  vec3 s = mix( a, b, uPlateMix ), k = hdr( mix( texture2D( tBokA, u ).rgb, texture2D( tBokB, u ).rgb, uPlateMix ), 0. );
  return mix( s, k, blur );
}
// мягкая выборка отражения из мип-уровней: четыре соседних пробы убирают квадраты
vec4 refl( vec2 u, float lod ) { vec2 d = uReflPx * exp2( lod ) * .5; return .25 * ( textureLod( tRefl, u + d * vec2( .5, 1. ), lod ) + textureLod( tRefl, u + d * vec2( -1., .5 ), lod ) + textureLod( tRefl, u + d * vec2( -.5, -1. ), lod ) + textureLod( tRefl, u + d * vec2( 1., -.5 ), lod ) ); }
// луч из верхнего левого окна: три мягкие полосы за спиной героини, чуть дышат
uniform vec2 uPx; const float WALLN = -2.4;
float beams( vec2 u ) {
  vec2 p = ( u - vec2( -.08, 1.06 ) ) * vec2( uAsp, 1. ); float r = length( p ), a = atan( - p.y, p.x );
  float b = exp( -pow( ( a - .98 ) / .055, 2. ) ) * .9 + exp( -pow( ( a - 1.13 ) / .035, 2. ) ) * .6 + exp( -pow( ( a - .80 ) / .045, 2. ) ) * .5;
  return b * ( .85 + .15 * sin( uTime * .35 + a * 9. ) ) * smoothstep( 1.25, .15, r ) * smoothstep( .0, .22, r );
}
void main() {
  vec3 d = normalize( vDir ), c = uCamSet; vec3 col;
  float tf = d.y < -1e-4 ? - c.y / d.y : 1e6; vec3 F = c + d * tf;
  float tw = ( uWallZ - c.z ) / min( d.z, -1e-4 ); vec3 W = c + d * tw;
  float table = mix( uTableA, uTableB, uPlateMix );
  bool onFloor = F.z > uWallZ && tf < 60.;
  vec3 P = onFloor ? F : W;
  // камера смотрит шире рисунка (твирл) — он растёт от линии пола и закрывает кадр, см. cover(). Пол растёт только вширь: отблески на нём остаются прямыми, а плиты не едут под ногами
  vec4 q = uPlateVP * vec4( P, 1. ); vec2 qn = q.xy / q.w; qn.x /= uZoom; if ( ! onFloor ) qn.y = uJoin + ( qn.y - uJoin ) / uZoom;
  vec2 u = mirror( qn * .5 + .5 ), out2 = max( abs( qn ) - 1., 0. );
  float far = onFloor ? smoothstep( .2, 2.6, - P.z ) : 1.;
  col = plate( u, max( uFocus * far, .9 * smoothstep( 0., .22, max( out2.x, out2.y ) ) ) );  // за краем рисунка он отражается зеркально — там размыт, как передний план
  if ( table > .001 ) { // столешница: своя картинка в метрах, за дальним краем — размытая мастерская
    vec3 t = texture2D( tTable, mirror( F.xz / vec2( ${TABLE_SIZE[0].toFixed(2)}, ${TABLE_SIZE[1].toFixed(2)} ) + .5 ) ).rgb;
    vec4 qb = uPlateVP * vec4( W.x * 1.4, W.y * 1.1 + .75, uWallZ, 1. ); vec3 bk = plate( mirror( qb.xy / qb.w * .5 + .5 ), 1. ) * .9;
    float edge = tf < 40. ? smoothstep( -.70, -.66, F.z ) : 0.; col = mix( col, mix( bk, t, edge ), table );
  }
  float ground = onFloor || table > .5 ? 1. : uDeep;
  if ( tf < 60. && ground > .01 ) {
    vec3 Fw = uSetInv * F; vec2 fu = ( Fw.xz - uRect.xy ) / uRect.z + .5; vec2 e = abs( fu - .5 ); float in1 = ( 1. - smoothstep( .40, .5, max( e.x, e.y ) ) ) * ground;
    if ( in1 > 0. ) {
      vec4 f = texture2D( tFloor, fu ); float sh = ( 1. - f.r ) * in1, ct = f.g * in1;
      col *= mix( vec3( 1. ), uShTint, uSh.x * sh );
      col *= 1. - uSh.y * ct; col *= mix( vec3( 1. ), uShTint * 1.25, uSh.z * ct );
    }
    if ( uRefl.z > .5 && table < .5 && onFloor ) {
      vec4 r = uReflVP * vec4( Fw, 1. ); vec2 ru = r.xy / r.w * .5 + .5;
      // на какой высоте отражённый луч проходит сквозь фигуру: у ног отражение чёткое, выше расплывается и гаснет
      float hz = max( 0., dot( F.xz - uFig.xz, normalize( - d.xz ) ) ) * ( - d.y ) / max( length( d.xz ), 1e-3 );
      float lod = uRefl.y + 3.2 * smoothstep( 0., 1.2, hz ); vec4 rc = refl( ru, lod );
      float fr = .35 + .65 * pow( 1. - saturate( - d.y ), 3. ); col = mix( col, rc.rgb / max( rc.a, 1e-3 ), saturate( rc.a ) * uRefl.x * fr * exp( - hz * 1.1 ) * in1 );
    }
  }
  // за фигурой фон ещё чуть темнее: силуэт отделяется сам, без обводки
  vec2 pq = ( ( onFloor ? vec2( P.x, 0. ) : P.xy ) - vec2( uFig.x * .6, 1.15 ) ) / vec2( 1.05, 1.5 ); col *= 1. - uBack.w * exp( - dot( pq, pq ) * 1.3 ) * ( onFloor ? 1. - smoothstep( WALLN, 0., P.z ) : 1. );
  col += uShaft.rgb * beams( gl_FragCoord.xy * uPx ) * uShaft.a;
  gl_FragColor = vec4( col * uFade, 1. );
}`;

/** Буфер пола: тень ключа с полутенью, растущей от ног, и контактное затенение, размытое из съёмки снизу. */
const floorFS = `
#ifndef saturate
#define saturate( a ) clamp( a, 0., 1. )
#endif
varying vec2 vUv; uniform highp sampler2DShadow tSh; uniform sampler2D tCt; uniform mat4 uShM; uniform vec4 uRect; uniform vec3 uL, uFig; uniform vec4 uPen; uniform float uHas;
vec2 disk( int i, float n ) { float r = sqrt( ( float( i ) + .5 ) / n ), a = float( i ) * 2.39996323; return vec2( cos( a ), sin( a ) ) * r; }
void main() {
  vec3 P = vec3( uRect.x + ( vUv.x - .5 ) * uRect.z, 0., uRect.y + ( vUv.y - .5 ) * uRect.z );
  vec3 s = ( uShM * vec4( P, 1. ) ).xyz; s.z -= uPen.w;
  float d = max( 0., dot( P.xz - uFig.xz, - normalize( uL.xz ) ) ), r = clamp( uPen.x + uPen.y * d, uPen.x, uPen.z ), sum = 0.;
  vec2 e = abs( s.xy - .5 ); float in1 = 1. - smoothstep( .47, .5, max( e.x, e.y ) );
  for ( int i = 0; i < 24; i ++ ) sum += texture( tSh, vec3( s.xy + disk( i, 24. ) * r, s.z ) );
  float sh = mix( 1., sum / 24., in1 * uHas );
  float near = 0., wide = 0.;
  for ( int i = 0; i < 10; i ++ ) { vec2 k = disk( i, 10. ); near += textureLod( tCt, vUv + k * .012, 1. ).r; wide += textureLod( tCt, vUv + k * .055, 3. ).r; }
  float ct = saturate( near * .055 + wide * .065 );
  gl_FragColor = vec4( sh, ct, 0., 1. );
}`;
const quadVS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
/** Боке: круг из 90 проб, яркие места весят больше — окна и фонари раскрываются дисками. */
const bokFS = `
varying vec2 vUv; uniform sampler2D t; uniform vec2 uR; uniform float uG;
vec2 mirror( vec2 u ) { return 1. - abs( 1. - mod( u, 2. ) ); }
void main() {
  vec3 s = vec3( 0. ); float w = 0.;
  for ( int i = 0; i < 90; i ++ ) { float r = sqrt( ( float( i ) + .5 ) / 90. ), a = float( i ) * 2.39996323; vec3 c = textureLod( t, mirror( vUv + vec2( cos( a ), sin( a ) ) * r * uR ), 2.2 ).rgb;
    float l = dot( c, vec3( .3, .55, .15 ) ); c *= 1. + uG * smoothstep( .55, 1., l ); float k = 1. + 3.5 * smoothstep( .5, 1., l ); s += c * k; w += k; }
  gl_FragColor = vec4( s / w, 1. );
}`;

const gray = (() => { const t = new THREE.DataTexture(new Uint8Array([214, 196, 178, 255]), 1, 1); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; })();
const white = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();

export function createSet(renderer) {
  const cam = new THREE.PerspectiveCamera(PLATE_CAM.fov, PLATE_CAM.aspect, .1, 100); cam.position.set(...PLATE_CAM.pos); cam.lookAt(...PLATE_CAM.at); cam.updateMatrixWorld();
  const plateVP = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, ...o });
  const floorRT = rt(FLOOR_PX, FLOOR_PX, { type: THREE.UnsignedByteType }); floorRT.texture.name = 'floor.light';
  const ctRT = rt(CONTACT_PX, CONTACT_PX, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); ctRT.texture.name = 'floor.contact';
  const U = {
    uInvVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uCamSet: { value: new THREE.Vector3() }, uSetRot: { value: new THREE.Matrix3() }, uSetInv: { value: new THREE.Matrix3() },
    uPlateVP: { value: plateVP }, uWallZ: { value: WALL_Z }, uZoom: { value: 1 }, uJoin: { value: new THREE.Vector3(0, 0, WALL_Z).applyMatrix4(plateVP).y }, tA: { value: gray }, tB: { value: gray }, tBokA: { value: gray }, tBokB: { value: gray }, tTable: { value: gray }, tFloor: { value: white }, tRefl: { value: white },
    uPlateMix: { value: 1 }, uFocus: { value: 0 }, uTableA: { value: 0 }, uTableB: { value: 0 }, uFade: { value: 1 }, uRect: { value: new THREE.Vector4(0, 0, 4.4, 0) }, uReflVP: { value: new THREE.Matrix4() },
    uRefl: { value: new THREE.Vector4(0, 2, 0, .4) }, uShTint: { value: new THREE.Color(.4, .3, .35) }, uBack: { value: new THREE.Vector4(.6, .8, .4, .2) }, uTone: { value: new THREE.Color(1, 1, 1) }, uShaft: { value: new THREE.Vector4(1, .85, .6, 0) }, uAsp: { value: .46 }, uTime: { value: 0 }, uDeep: { value: 0 }, uPx: { value: new THREE.Vector2(.001, .001) }, uFig: { value: new THREE.Vector3() }, uSh: { value: new THREE.Vector4(.6, .5, .5, 0) }, uGlow: { value: new THREE.Vector2(1.5, 1.5) }, uReflPx: { value: new THREE.Vector2(.004, .002) },
  };
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  // рисуется последним из непрозрачного, на самой дальней глубине: под героиней пол и стена не считаются
  const mesh = new THREE.Mesh(tri, new THREE.ShaderMaterial({ name: 'set', uniforms: U, vertexShader: setVS, fragmentShader: setFS, depthWrite: false, toneMapped: false })); mesh.frustumCulled = false; mesh.renderOrder = 900; mesh.name = 'set';

  const FU = { tSh: { value: null }, tCt: { value: ctRT.texture }, uShM: { value: new THREE.Matrix4() }, uRect: U.uRect, uL: { value: new THREE.Vector3(0, 1, 0) }, uFig: U.uFig, uPen: { value: new THREE.Vector4(.002, .02, .03, .002) }, uHas: { value: 0 } };
  const floorMat = new THREE.ShaderMaterial({ name: 'floor.light', uniforms: FU, vertexShader: quadVS, fragmentShader: floorFS, depthTest: false, depthWrite: false, toneMapped: false });
  const bokMat = new THREE.ShaderMaterial({ name: 'bokeh', uniforms: { t: { value: null }, uR: { value: new THREE.Vector2() }, uG: { value: 1.5 } }, vertexShader: quadVS, fragmentShader: bokFS, depthTest: false, depthWrite: false, toneMapped: false });
  const quad = new THREE.Mesh(tri, floorMat), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qs.add(quad);
  const pass = (mat, target) => { const o = renderer.getRenderTarget(); quad.material = mat; renderer.setRenderTarget(target); renderer.render(qs, qc); renderer.setRenderTarget(o); };

  // съёмка снизу: глубина = высота над полом; скелет и инстансы MeshDepthMaterial понимает сам
  const ctCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, CONTACT_H); ctCam.up.set(0, 0, 1);
  const ctMat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); ctMat.name = 'contact'; ctMat.blending = THREE.NoBlending;
  ctMat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace(/gl_FragColor = vec4\( vec3\( 1\.0 - fragCoordZ \), opacity \);/, 'gl_FragColor = vec4( pow( 1. - gl_FragCoord.z, 1.6 ), 0., 0., 1. );'); };
  const black = new THREE.Color(0), oldC = new THREE.Color(), ray = new THREE.Vector3();

  return {
    mesh, U, FU, floorRT, ctRT, tri,
    rect: U.uRect.value,
    /** Во сколько раз вырастить рисунок, чтобы он закрыл стену в этом кадре: проверяем верхние углы и бока. Звать после uInvVP, uCam, uCamSet. */
    cover() {
      let s = 1; const c = U.uCamSet.value, j = U.uJoin.value;
      for (let i = 0; i < 4; i++) {
        ray.set(i & 1 ? 1 : -1, i & 2 ? 1 : 0, 1).applyMatrix4(U.uInvVP.value).sub(U.uCam.value).applyMatrix3(U.uSetRot.value); if (ray.z > -1e-3) continue;
        ray.multiplyScalar((WALL_Z - c.z) / ray.z).add(c).applyMatrix4(plateVP); s = Math.max(s, Math.abs(ray.x), (ray.y - j) / (1 - j));
      }
      U.uZoom.value = Math.min(s, ZOOM_MAX);
    },
    /** Контакт: снять фигуру снизу. shadow — заодно обновить карту тени ключа (она рисуется в начале того же прохода). */
    contact(scene, shadow = false) {
      const r = U.uRect.value, s = r.z / 2; ctCam.left = -s; ctCam.right = s; ctCam.top = s; ctCam.bottom = -s; ctCam.position.set(r.x, -.002, r.y); ctCam.rotation.set(Math.PI / 2, 0, 0); ctCam.updateProjectionMatrix(); ctCam.updateMatrixWorld();
      const o = renderer.getRenderTarget(), bg = scene.background, ov = scene.overrideMaterial, a = renderer.getClearAlpha(); renderer.getClearColor(oldC);
      scene.background = null; scene.overrideMaterial = ctMat; renderer.setClearColor(black, 1); renderer.shadowMap.needsUpdate = shadow;
      renderer.setRenderTarget(ctRT); renderer.clear(); renderer.render(scene, ctCam);
      scene.overrideMaterial = ov; scene.background = bg; renderer.setClearColor(oldC, a); renderer.setRenderTarget(o);
    },
    /** Собрать буфер пола из карты тени ключа и контакта. */
    floorPass(key, lightDir) {
      const m = key.shadow.map; FU.tSh.value = m ? m.depthTexture : null; FU.uHas.value = m ? 1 : 0; if (!m) return; FU.uShM.value.copy(key.shadow.matrix); FU.uL.value.copy(lightDir);
      const w = key.shadow.camera.right - key.shadow.camera.left; FU.uPen.value.set(.010 / w, .085 / w, .16 / w, .0025); pass(floorMat, floorRT);
    },
    /** Размытый двойник задника — один раз на картинку. */
    bokeh(tex, glow = 1.5) {
      const b = rt(BOKEH_W, Math.round(BOKEH_W * 2340 / 1080), { type: THREE.HalfFloatType }); b.texture.name = 'plate.bokeh'; bokMat.uniforms.t.value = tex; bokMat.uniforms.uR.value.set(BOKEH_R / 1080, BOKEH_R / 2340); bokMat.uniforms.uG.value = glow; pass(bokMat, b); return b;
    },
    pass,
  };
}
