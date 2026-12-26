// shape.js — силуэт: латунные точки на платье, ткань течёт за пальцем, готовые силуэты чипами, свайп по пустому поворачивает героиню.
// createPoints — сами точки: латунная головка булавки, кольцо и стрелочки «куда тянуть». Ими же пользуется отделка.
import * as THREE from 'three';
import { clamp, damp, ease, lerp, log } from '../util.js';
import { createTurn, createRustle, createTimers } from './twirl.js';
import { createJoy, createTalk } from './fabric.js';

/** Числа ощущения. */
export const SHAPE = {
  touch: 44,           // px — радиус касания точки
  flow: 0.6,           // с — платье перетекает в готовый силуэт
  lean: 0.75, back: 1.1, linger: 0.45, // с — наезд камеры, возврат, пауза перед возвратом
  peek: 0.1,           // с — как часто сверять пожелания, пока палец ведёт
  rest: 5,             // с — постояла спиной и сама повернулась лицом
};
/** Камера подаётся к тому, что тянут. Высоту наезда считает lean(): схваченная точка остаётся на экране там же, под пальцем. */
const BASE = { y: .09, zoom: 1.03 };                  // лотка здесь нет — фигура стоит чуть ниже и крупнее, чем «в рост»
const LEAN = { hem: 1.1, side: 1.08, neck: 1.42, sleeve: 1.3 };
/** Поправка хода, чтобы и бок, и рукав шли вровень с пальцем: у платья эти числа с запасом. Вырез нарочно вдвое мягче пальца — весь его ход 6 см. */
const GAIN = { hem: () => 1, side: (len) => clamp(1.25 / len, 1.2, 2.6), neck: () => 1.4, sleeve: () => 1.4 };
/** Куда можно тянуть: вверх 1, вниз 2, влево 4, вправо 8. */
const DIRS = { hem: 3, side: 12, neck: 3, sleeve: 2 | 8 };

/** Готовые силуэты: весь DRESS.shape. */
export const PRESETS = [
  { id: 'sun',     shape: { neck: 'round', neckDepth: .42, sleeve: .15, puff: 0, drop: 0, len: .27, full: .62, flareAt: 0, tiers: 0, over: 0 } },
  { id: 'aline',   shape: { neck: 'boat', neckDepth: .45, sleeve: .3, puff: .3, drop: 0, len: .6, full: .5, flareAt: .05, tiers: 0, over: 0 } },
  { id: 'sheath',  shape: { neck: 'vee', neckDepth: .55, sleeve: .55, puff: 0, drop: 0, len: .7, full: .1, flareAt: .5, tiers: 0, over: 0 } },
  { id: 'mermaid', shape: { neck: 'heart', neckDepth: .5, sleeve: 0, puff: 0, drop: 0, len: 1, full: .45, flareAt: .8, tiers: 0, over: 0 } },
  { id: 'ball',    shape: { neck: 'heart', neckDepth: .4, sleeve: .3, puff: .85, drop: .8, len: .85, full: 1, flareAt: 0, tiers: 0, over: 1 } },
  { id: 'tiers',   shape: { neck: 'round', neckDepth: .35, sleeve: .55, puff: .6, drop: 0, len: .62, full: .68, flareAt: 0, tiers: 3, over: 0 } },
];
const AXIS = new THREE.Vector3(0, 1, 0);
const WHOLE = new Set(['neck', 'tiers', 'over']);      // эти меняются целиком, остальные перетекают

// ───────────────────────────── точки ─────────────────────────────
const VS = `attribute vec3 aP; attribute vec4 aS; uniform vec2 uView; varying vec2 vQ; varying vec4 vS;
void main() { vec4 c = projectionMatrix * viewMatrix * vec4( aP, 1. ); vQ = position.xy * 40.; vS = aS; c.xy += position.xy * 40. * aS.x * 2. / uView * c.w; gl_Position = aS.x < .01 ? vec4( 0., 0., 2., 1. ) : c; }`;
const FS = `uniform float uTime; varying vec2 vQ; varying vec4 vS; // vS: масштаб, пульс 0..1, видимость, стрелки (биты)
float seg( vec2 p, vec2 a, vec2 b ) { vec2 q = p - a, d = b - a; return length( q - d * clamp( dot( q, d ) / dot( d, d ), 0., 1. ) ); }
float chev( vec2 q, float r ) { q.x = abs( q.x ); return seg( q, vec2( 0., r + 4.2 ), vec2( 4.6, r ) ); }  // уголок остриём наружу
void main() {
  float r = length( vQ ), k = vS.y; vec4 col = vec4( 0. );
  float sh = exp( - dot( vQ - vec2( 0., -2.5 ), vQ - vec2( 0., -2.5 ) ) / 170. ) * .42; col = vec4( vec3( .045, .012, .05 ) * sh, sh );      // мягкая тень: точка читается и на белом, и на тёмном
  float beat = fract( uTime * .5 ), ring = 13. + 8. * beat * k, a = smoothstep( 1.25, .35, abs( r - ring ) ) * ( 1. - beat * k ) * .85; col = mix( col, vec4( vec3( 1.5, 1.18, .72 ), 1. ), a );
  int bits = int( vS.w + .5 ); float go = 19. + 2.6 * k * sin( uTime * 3.4 ), d = 99.;
  if ( ( bits & 1 ) > 0 ) d = min( d, chev( vQ, go ) ); if ( ( bits & 2 ) > 0 ) d = min( d, chev( - vQ, go ) );
  if ( ( bits & 4 ) > 0 ) d = min( d, chev( vec2( vQ.y, - vQ.x ), go ) ); if ( ( bits & 8 ) > 0 ) d = min( d, chev( vec2( vQ.y, vQ.x ), go ) );
  float dk = smoothstep( 3.2, 1.2, d ) * .5; col = mix( col, vec4( .05, .015, .06, 1. ), dk ); col = mix( col, vec4( 1.35, 1.2, .98, 1. ), smoothstep( 1.75, .95, d ) );
  float R = 8.2, m = smoothstep( R + .7, R - .7, r ); if ( m > 0. ) {                                                       // латунная головка: свой маленький «зал» в отражении
    vec3 n = vec3( vQ / R, 0. ); n.z = sqrt( max( 0., 1. - dot( n.xy, n.xy ) ) ); vec3 e = vec3( 2. * n.z * n.xy, 2. * n.z * n.z - 1. );
    float up = e.y; vec3 env = mix( vec3( .62, .40, .22 ), vec3( .16, .07, .03 ), smoothstep( -.95, -.12, up ) ); env = mix( env, vec3( .80, .62, .44 ), smoothstep( -.12, .55, up + .25 * e.x ) );
    env += vec3( 4.6, 4., 3.2 ) * smoothstep( .86, .985, dot( e, normalize( vec3( -.55, .62, .56 ) ) ) ); env += vec3( .5, .36, .2 ) * pow( 1. - n.z, 2.5 );
    col = mix( col, vec4( env * vec3( 1., .70, .33 ) * 1.35, 1. ), m );
  }
  gl_FragColor = col * vS.z; if ( gl_FragColor.a < .003 ) discard;
}`;
/** До n латунных точек одним вызовом отрисовки. set(i, …) каждый кадр. */
export function createPoints(ctx, n) {
  const g = new THREE.InstancedBufferGeometry(), aP = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), aS = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), U = { uView: { value: new THREE.Vector2(390, 844) }, uTime: { value: 0 } };
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aP', aP.setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aS', aS.setUsage(THREE.DynamicDrawUsage)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'points', uniforms: U, vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); m.frustumCulled = false; m.renderOrder = 80; m.name = 'points'; ctx.stage.warmers?.push(() => m.clone());
  return {
    mesh: m, show() { (ctx.stage.air || ctx.stage.scene).add(m); }, hide() { m.removeFromParent(); },
    set(i, pos, scale, pulse, alpha, dirs) { aP.array[i * 3] = pos.x; aP.array[i * 3 + 1] = pos.y; aP.array[i * 3 + 2] = pos.z; aS.array[i * 4] = scale; aS.array[i * 4 + 1] = pulse; aS.array[i * 4 + 2] = alpha; aS.array[i * 4 + 3] = dirs; },
    flush(now) { aP.needsUpdate = aS.needsUpdate = true; U.uTime.value = now % 1000; U.uView.value.set(ctx.stage.w, ctx.stage.h); },
    dispose() { m.removeFromParent(); g.dispose(); m.material.dispose(); },
  };
}

// ───────────────────────────── шаг ─────────────────────────────
export function createShape(ctx) {
  const turn = createTurn(ctx), rustle = createRustle(ctx), talk = createTalk(ctx), joy = createJoy(ctx, talk), timers = createTimers(), points = createPoints(ctx, 4), S = { x: 0, y: 0 }, D = new THREE.Vector3(), F = new THREE.Vector3(), R = new THREE.Vector3(), W = new THREE.Vector3(), held = new THREE.Vector3(), O = { pos: new THREE.Vector3(), normal: new THREE.Vector3(), tangent: new THREE.Vector3() }, gaze = new THREE.Vector3(0, 1.2, 1);
  const pts = Array.from({ length: 4 }, () => ({ id: '', pos: new THREE.Vector3(), live: false, k: 0, a: 0 }));   // k — размер, a — видимость
  let run = 0, order = null, done = null, hold = null, gx = 0, gy = 0, gain = 1, flow = null, touched = false, chip = null, t0 = -1, peek = 0, turned = 0, hinted = false;
  const finish = (r) => { const f = done; done = null; f?.(r); };
  const chips = () => ctx.ui.chips(PRESETS.map((p) => ({ id: p.id, icon: { shape: p.shape }, on: p.id === chip })), preset);
  const noHint = () => { if (hinted) { hinted = false; ctx.ui.hint(null); } };

  /** Перетечь в форму b за время dur. */
  function pour(b, dur = SHAPE.flow) { flow = { a: { ...ctx.garment.dress.shape }, b, q: {}, t: 0, dur }; }
  function preset(id) {
    const p = PRESETS.find((x) => x.id === id); if (!p) return; noHint(); touched = true; chip = id; hold = null; pour(p.shape); turn.to(0, 6); chips();
    ctx.audio?.play('whoosh', { gain: .55, rate: 1.1 }); ctx.haptic?.('tick'); ctx.stage.rig.nudge(.25); ctx.heroine.play('look', { fade: .3 }).then(() => ctx.heroine.play('idle')); log('event', 'preset', id);
  }
  /** На сколько поднять кадр «в рост» с крупностью zoom, чтобы точка p осталась на той же высоте экрана. */
  function lean(p, zoom) {
    const s = ctx.stage.SHOTS.full, cam = ctx.stage.camera, dy = s.pos[1] - s.at[1], dz = s.pos[2] - s.at[2], d = Math.hypot(dy, dz) / zoom, sn = dy / Math.hypot(dy, dz), cs = dz / Math.hypot(dy, dz);
    const z = p.z, q = D.copy(p).project(cam).y * Math.tan(cam.fov * Math.PI / 360); return p.y - (q * (d - z * cs) + z * sn) / (cs + q * sn) - s.at[1];
  }
  const high = (id) => ctx.garment.at(id, 0, O).pos.y;
  /** Точка мира под пальцем в плоскости экрана, где лежит то, что держим. */
  function under(x, y, c, out) { const cam = ctx.stage.camera, r = ctx.stage.ray(x, y).ray; cam.getWorldDirection(F); return out.copy(r.origin).addScaledVector(r.direction, D.copy(c).sub(r.origin).dot(F) / r.direction.dot(F)); }
  function near(x, y) { let best = null, d = SHAPE.touch; for (const p of pts) { if (!p.live || p.a < .3) continue; ctx.stage.project(p.pos, S); const q = Math.hypot(S.x - x, S.y - y); if (q < d) { d = q; best = p; } } return best; }

  function pointer(type, x, y, now) {
    if (type === 'down') {
      const p = near(x, y); if (!p) { turn.down(x, now); return; }
      noHint(); hold = p; touched = true; flow = null; turn.reset(); held.copy(p.pos); ctx.stage.project(held, S); gx = x - S.x; gy = y - S.y; gain = (GAIN[p.id] || GAIN.hem)(Math.max(.2, high('waist') - high('hem'))); const zoom = LEAN[p.id] || LEAN.hem; ctx.stage.rig.shot('full', { dur: SHAPE.lean, zoom, y: lean(held, zoom) }); timers.clear(); ctx.heroine.look(gaze); ctx.audio?.play('tap', { gain: .7 }); ctx.haptic?.('tick'); log('input', 'grab', p.id);
    } else if (type === 'move') {
      if (!hold) { turn.move(x, now); turned = now; return; }
      // Ведём точку в мире, а не копим пиксели: камера подаётся, а ткань остаётся ровно под пальцем. Платье ждёт доли высоты экрана у оси фигуры.
      const st = ctx.stage, cam = st.camera, k = 2 * cam.position.distanceTo(AXIS) * Math.tan(cam.fov * Math.PI / 360); under(x - gx, y - gy, held, W).sub(held); held.add(W); R.setFromMatrixColumn(cam.matrixWorld, 0); const dx = W.dot(R) / k * (hold.id === 'side' ? gain : 1), dy = -W.y / k * (hold.id === 'side' ? 1 : gain); if (Math.abs(dx) + Math.abs(dy) < 1e-6) return;
      const r = ctx.garment.drag(hold.id, dx, dy); if (chip) { chip = null; chips(); }
      if (r?.snap) { ctx.audio?.play('pin', { gain: .6 }); ctx.haptic?.('tick'); st.fx.ring(hold.pos, { r: .045 }); log('event', 'snap', hold.id + '=' + r.snap); }
    } else if (hold) { hold = null; ctx.heroine.look(null); joy.check(order); timers.after(SHAPE.linger, () => { if (!hold) ctx.stage.rig.shot('full', { dur: SHAPE.back, ...BASE }); }); } else { turn.up(now); turned = now; }
  }
  function update(dt, now) {
    if (t0 < 0) t0 = now; timers.update(now); talk.update(now); if (!turn.on && turned && now - turned > SHAPE.rest) { turned = 0; turn.to(0, 2.2); } turn.update(dt); rustle.update(dt);
    if (flow) {
      flow.t = Math.min(1, flow.t + dt / flow.dur); const e = ease.inOut3(flow.t), { a, b, q } = flow; for (const k in b) q[k] = WHOLE.has(k) ? (flow.t > .4 ? b[k] : a[k]) : lerp(a[k], b[k], e); ctx.garment.setShape(q); if (flow.t >= 1) { flow = null; joy.check(order); }
    } else if (hold && now - peek > SHAPE.peek) { peek = now; joy.check(order, 'held'); }
    const hs = ctx.garment.handles();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], h = hs[i]; p.live = !!h; if (!h) { points.set(i, p.pos, 0, 0, 0, 0); continue; }
      if (p.id !== h.id) { p.id = h.id; p.pos.copy(h.pos); } p.pos.lerp(h.pos, 1 - Math.exp(-(hold === p ? 40 : 18) * dt));
      const born = clamp((now - t0 - .35 - i * .09) / .34), mine = hold === p, other = hold && !mine, front = turn.facing;                 // спиной точки гаснут
      p.a = damp(p.a, front > .35 ? (other ? .28 : 1) : 0, 9, dt); p.k = damp(p.k, mine ? 1.22 : other ? .8 : 1, 14, dt); const s = born <= 0 ? 0 : ease.back(born);
      points.set(i, p.pos, s * p.k, touched ? .25 : 1, p.a, mine || touched && other ? 0 : DIRS[p.id] || 0);
    }
    points.flush(now); if (hold) gaze.set(hold.pos.x * 1.5, Math.max(hold.pos.y, .74), Math.max(hold.pos.z, .2) + .5);     // взгляд вниз, но лицо не прячет
    if (hinted) { ctx.stage.project(pts[0].pos, S); ctx.ui.hint({ kind: 'drag', from: { x: S.x, y: S.y }, to: { x: S.x, y: Math.min(S.y + 78, ctx.stage.h * .76) } }); }
  }
  /** Форма, которая отвечает пожеланиям: ближайший силуэт и поправки. */
  function wanted() {
    const w = new Set(order.wishes), id = w.has('train') ? (w.has('full') ? 'ball' : 'mermaid') : w.has('full') ? 'ball' : w.has('slim') ? 'sheath' : w.has('short') ? 'sun' : 'aline', s = { ...PRESETS.find((p) => p.id === id).shape };
    if (w.has('short')) s.len = .25; if (w.has('floor')) s.len = .85; if (w.has('train')) s.len = 1; if (w.has('sleeves')) { s.sleeve = .55; s.drop = 0; } if (w.has('open')) { s.sleeve = 0; s.puff = 0; } return [id, s];
  }
  return {
    points,
    enter(p) {
      const r = ++run; order = p.order; hold = flow = null; chip = null; touched = false; t0 = -1; turned = 0; timers.clear(); turn.reset(); joy.begin(order); talk.begin(order); for (const q of pts) { q.id = ''; q.a = 0; q.k = 1; }
      points.show(); ctx.stage.rig.shot('full', { dur: .9, ...BASE }); ctx.heroine.play('idle'); ctx.heroine.face('smile', .4); ctx.heroine.look(null); ctx.ui.tray(null); chips(); ctx.ui.next({ enabled: true, onTap: () => finish({}) });
      if (p.tutorial) timers.after(1, () => { if (r === run && !touched) hinted = true; });
      return new Promise((q) => { done = q; });
    },
    pointer, update,
    /** Бот: силуэт под пожелания, потом тянет подол сам. */
    async auto() { const r = run, [id, s] = wanted(); preset(id); await timers.wait(SHAPE.flow + .5); if (r !== run) return; pour(s, .7); await timers.wait(1.3); if (r !== run) return; joy.check(order); await timers.wait(.9); if (r === run) finish({}); },
    leave() { run++; done = null; hold = flow = null; hinted = false; timers.clear(); talk.hush(); points.hide(); turn.stop(); rustle.stop(); ctx.heroine?.look(null); ctx.ui.chips(null); ctx.ui.next(null); ctx.ui.hint(null); },
  };
}
