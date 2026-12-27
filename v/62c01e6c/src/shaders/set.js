// set.js — место действия одним проходом: задник, спроецированный на настоящую стену и пол, плюс живая тень, контакт и отражение.
// Задник нарисован под камеру «в рост», поэтому проекция тем же объективом кладёт рисованный пол ровно на y = 0:
// при движении камеры появляется честный параллакс, а тень и отражение ложатся поверх рисунка.
import * as THREE from 'three';
import { PLATE_CAM, WALL_Z, TABLE_SIZE } from './places.js';

const FLOOR_PX = 256;        // буфер пола: R — свет ключа, G — контактное затенение
const CONTACT_PX = 128; export const CONTACT_H = .42;   // съёмка снизу: всё, что ниже 42 см над полом, темнит пол
export const BLOBS = 8;      // пятен тени в безопасном режиме
export const DEEP = 2.5;     // во сколько раз темнее настоящего лежит размытый задник в безопасном режиме: в восемь бит яркие окна иначе не помещаются
const BOKEH_W = 270, BOKEH_R = 30;         // размытый двойник задника: ширина и радиус кружка в пикселях задника
const ZOOM_MAX = 2.6;        // насколько рисунок может вырасти, чтобы закрыть широкий кадр: пику твирла нужно до 2,1
/** Подиум, метры. Сняты с рисунка (scale 1,42): полуширина у середины и её рост к залу; дальше края рисунка всё это рисует шейдер. */
const RUN = { half: .800, grow: .0487, end: 2.20, lamp: .0375, side: [1.03, 1.61], row: 8 };
/** Прожекторы: два луча с фермы сходятся на ней, цвета — как у контрового. at — где ферма, r — радиус луча у пола, pool — радиус пятна: шире юбки. */
export const GANTRY = { at: [-1.60, 4.7, -3.0], r: .46, pool: 1.22, cool: [.62, .56, 1], warm: [1, .43, .40] };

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
uniform float uFar; uniform vec3 uShTint, uFig; uniform vec4 uSh; uniform vec2 uGlow; uniform vec2 uReflPx; uniform vec4 uBack, uShaft; uniform vec3 uTone; uniform float uAsp, uTime, uDeep; // uDeep: за краем пола земля продолжается (сад) — тень идёт по ней дальше
const float JOIN = .10;   // на какой доле высоты рисунка пол отпускает рост стены
vec2 mirror( vec2 u ) { return 1. - abs( 1. - mod( u, 2. ) ); }
// Фон — сцена для платья: тише, темнее и глубже рисунка (uBack: яркость, насыщенность, глубина полутонов, тень за фигурой).
// Яркими остаются только нарисованные окна и лампы: они чуть выше единицы и дают настоящее сияние.
vec3 hdr( vec3 c, float g ) { float l = dot( c, vec3( .3, .55, .15 ) ), hi = smoothstep( .46, .92, l ); c = mix( vec3( l ), c, mix( uBack.y, 1.05, hi * hi ) ) * mix( uTone, vec3( 1. ), hi ); return c * ( mix( uBack.x * mix( 1., min( l * 1.9, 1.15 ), uBack.z ), 1., hi * .72 ) + g * smoothstep( .74, 1., l ) ); }
vec3 plate( vec2 u, float blur ) {
  vec3 a = hdr( texture2D( tA, u ).rgb, uGlow.x ), b = hdr( texture2D( tB, u ).rgb, uGlow.y );
  vec3 s = mix( a, b, uPlateMix ), k = mix( texture2D( tBokA, u ).rgb, texture2D( tBokB, u ).rgb, uPlateMix );
#ifdef SAFE
  k *= ${DEEP}; s += k * smoothstep( .75, 1.7, dot( k, vec3( .3, .55, .15 ) ) ) * .16;   // сияние вокруг окон и ламп: послеобработки нет, а размытый рисунок уже есть
#endif
  k = hdr( k, 0. );
  return mix( s, k, blur );
}
// мягкая выборка отражения из мип-уровней: четыре соседних пробы убирают квадраты
vec4 refl( vec2 u, float lod ) { vec2 d = uReflPx * exp2( lod ) * .5; return .25 * ( textureLod( tRefl, u + d * vec2( .5, 1. ), lod ) + textureLod( tRefl, u + d * vec2( -1., .5 ), lod ) + textureLod( tRefl, u + d * vec2( -.5, -1. ), lod ) + textureLod( tRefl, u + d * vec2( 1., -.5 ), lod ) ); }
// луч из верхнего левого окна: три мягкие полосы за спиной героини, чуть дышат
uniform vec2 uPx; const float WALLN = -2.4;
#ifdef SAFE
uniform vec4 uBlob[ 8 ]; uniform vec2 uBlobK[ 8 ];   // пятно: центр и полуоси, м; тень и контакт
#endif
float beams( vec2 u ) {
  vec2 p = ( u - vec2( -.08, 1.06 ) ) * vec2( uAsp, 1. ); float r = length( p ), a = atan( - p.y, p.x );
  float b = exp( -pow( ( a - .98 ) / .055, 2. ) ) * .9 + exp( -pow( ( a - 1.13 ) / .035, 2. ) ) * .6 + exp( -pow( ( a - .80 ) / .045, 2. ) ) * .5;
  return b * ( .85 + .15 * sin( uTime * .35 + a * 9. ) ) * smoothstep( 1.25, .15, r ) * smoothstep( .0, .22, r );
}
// ── сад: кромка террасы утоплена — из-за камня поднимается трава, под кустами тень, по плитам лепестки
vec3 h3( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * vec3( .1031, .1030, .0973 ) ); q += dot( q, q.yxz + 33.33 ); return fract( ( q.xxy + q.yzz ) * q.zyx ); }
float edge( float x ) { return smoothstep( .52, 1.02, abs( x ) / uZoom ); }              // дорожка посередине открыта, трава по бокам — там же, где кусты на рисунке
/** Пучки травы на отвесной плоскости: p — метры, y от камня. Возвращает плотность и место на травинке 0..1. */
vec2 tuft( vec2 p, float seed, float px ) {
  vec2 o = vec2( 0. ); const float W = .0085, CLUMP = 17.;
  for ( int k = -3; k < 4; k ++ ) { // травинки расходятся веером из пучка; пучки разной высоты и местами пропущены
    float i = floor( p.x / W ) + float( k ), j = floor( i / CLUMP ); vec3 r = h3( vec2( i, seed ) ), g = h3( vec2( j, seed + 9. ) ); float x0 = ( i + r.x ) * W, u = ( i + .5 ) / CLUMP - j, H = ( .050 + .085 * r.y ) * ( .55 + .75 * g.x ) * sqrt( 4. * u * ( 1. - u ) ) * edge( x0 ) * step( g.z, .30 + .55 * edge( x0 ) ), t = p.y / max( H, 1e-3 );
    if ( H > .030 && t < 1. ) { float w = mix( .0030, .0004, t ), m = ( 1. - smoothstep( w, w + px * 1.6, abs( p.x - x0 - ( ( u - .5 ) * 1.1 + ( r.z - .5 ) * .5 ) * .075 * t * t ) ) ) * smoothstep( 0., .016, p.y ) * ( 1. - .45 * t ); if ( m > o.x ) o = vec2( m, t ); }
  }
  return o;
}
/** Лепестки на полу: rgb — цвет, a — плотность. Издали лепесток видно с ребра, поэтому вглубь он длиннее. */
vec4 petals( vec2 p, float s, float seed, vec2 px ) { // px — сколько метров в пикселе поперёк и вглубь
  vec2 g = p / vec2( s, s * 1.6 ), c = floor( g ); vec3 r = h3( c + seed ), q = h3( c + seed + 17. ); vec2 m = ( c + .5 ) * vec2( s, s * 1.6 );
  float many = mix( .10, .86, edge( m.x ) * smoothstep( -.7, -2.9, m.y ) ) * smoothstep( .6, -1.2, m.y ); if ( q.z > many ) return vec4( 0. );
  vec2 o = ( g - c - .5 - ( r.xy - .5 ) * .5 ) * vec2( s, s * 1.6 ); float a = q.x * 6.2832, L = mix( .016, .026, q.y ); o.y *= .42; vec2 n = abs( normalize( o + 1e-5 ) ); o = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * o / L; o.y *= 1.45; o.x += o.y * o.y * .35;
  float d = length( o ), w = min( ( n.x * px.x + n.y * px.y * .42 ) / L, .9 ); float body = 1. - smoothstep( 1. - w, 1. + w, d ), sh = ( 1. - smoothstep( .7, 1.6, length( o + vec2( -.2, .3 ) ) ) ) * .30;
  vec3 k = mix( vec3( .74, .27, .30 ), vec3( .92, .60, .52 ), r.z ) * ( .66 + .5 * smoothstep( -1., .9, o.y - o.x * .4 ) ); return vec4( k * body, max( body, sh ) );
}
#ifdef RUNWAY
// ── показ: подиум с рампой, тёмный зал, луч
uniform vec4 uSpot; uniform vec3 uSpotC, uGantry; uniform vec2 uPop; uniform vec4 uDark;   // uSpot: где луч (x, z), сила, радиус пятна; uPop: вспышки слева и справа; uDark.w: сколько темноты
const float ZE = ${RUN.end.toFixed(3)}, LAMP = ${RUN.lamp.toFixed(4)}, ZL = ZE - .075, LY = .050;
float wide( float z ) { return ${RUN.half.toFixed(3)} + ${RUN.grow.toFixed(4)} * z; }
/** Лампа рампы поверх col: латунный патрон, матовый шар, сияние вокруг. ember — нить, тлеет и в темноте. */
vec3 bulb( vec3 col, vec3 c, vec3 d, vec3 L, float soft, inout float ember ) {
  vec3 q = L - c; float t = dot( q, d ); vec3 m = ( d * t - q ) / LAMP; float r = length( m ), w = .10 + soft; ember = max( ember, exp( - r * r * 2.6 ) );
  float y = - m.y, cup = smoothstep( .60 - w, .60 + w, y ) * ( 1. - smoothstep( 1.36 - w, 1.36 + w, y ) ) * ( 1. - smoothstep( 0., 2. * w, abs( m.x ) - .46 - .16 * smoothstep( 1., 1.3, y ) + w ) );
  col = mix( col, vec3( .42, .17, .075 ) * ( .35 + .95 * exp( - pow( ( m.x + .16 ) * 3., 2. ) ) + .5 * smoothstep( 1.0, .7, y ) ), cup );
  col = mix( col, mix( vec3( 1.12, .46, .13 ), vec3( 2.7, 2.1, 1.25 ), smoothstep( 1., .15, r ) ), 1. - smoothstep( 1. - w, 1. + w, r ) );
  return col + vec3( 1., .46, .19 ) * ( .26 * exp( - r * .62 ) );
}
/** Луч прожектора: сколько света набралось вдоль взгляда. A — софит, T — пятно, R — его радиус. */
float cone( vec3 c, vec3 d, vec3 A, vec3 T, float R ) {
  vec3 ax = T - A; float L = length( ax ); ax /= L; vec3 w = c - A; float b = dot( d, ax ), p = dot( d, w ), e = dot( ax, w ), q = max( 1. - b * b, 1e-3 ), s = ( e - b * p ) / q, t = ( b * e - p ) / q, k = s / L;
  float m = length( w + d * t - ax * s ) / ( R * ( .12 + .88 * max( k, 0. ) ) ), x = max( 1. - m * m, 0. );
  return x * x * smoothstep( .02, .20, k ) * smoothstep( 1.01, .45, k ) * .30 / ( .10 + k * k );
}
#endif
void main() {
  vec3 d = normalize( vDir ), c = uCamSet; vec3 col; float pa = length( fwidth( d ) ) * .6;   // pa — угол одного пикселя
  float tf = d.y < -1e-4 ? - c.y / d.y : 1e6; vec3 F = c + d * tf;
  float tw = ( uWallZ - c.z ) / min( d.z, -1e-4 ); vec3 W = c + d * tw;
  float table = mix( uTableA, uTableB, uPlateMix );
  bool onFloor = F.z > uWallZ && tf < 60.;
  vec3 P = onFloor ? F : W;
  // камера смотрит шире рисунка (твирл) — он растёт от линии пола и закрывает кадр, см. cover(). Пол растёт только вширь: отблески на нём остаются прямыми, а плиты не едут под ногами
  vec4 q = uPlateVP * vec4( P, 1. ); vec2 qn = q.xy / q.w; float dj = uJoin - qn.y, kz = 1. - 1. / uZoom; qn.x /= uZoom; qn.y = onFloor ? uJoin - dj + kz * JOIN * ( 1. - exp( - dj / JOIN ) ) : uJoin - dj / uZoom;   // у стыка пол растёт вместе со стеной и плавно отстаёт: иначе на линии пола виден перелом
  vec2 u = mirror( qn * .5 + .5 ), out2 = max( abs( qn ) - 1., 0. );
  float far = onFloor ? smoothstep( .2, 2.6, - P.z ) : 1.;
  col = plate( u, max( uFocus * far, .9 * smoothstep( 0., .22, max( out2.x, out2.y ) ) ) );  // за краем рисунка он отражается зеркально — там размыт, как передний план
  if ( uDeep > .01 && table < .5 ) {
    float sharp = uDeep * ( 1. - smoothstep( .25, .75, uFocus ) );
    col *= 1. - uDeep * .50 * edge( P.x ) * ( onFloor ? smoothstep( -2.5, -3.53, F.z ) : smoothstep( .34, 0., W.y ) );   // тень от кустов: по обе стороны стыка одинаковая, поэтому сам стык не виден
    if ( onFloor && F.z < .6 ) {
      vec2 px = pa * tf * vec2( 1., 1. / max( - d.y, .06 ) ); vec4 a = petals( F.xz, .125, 3., px ), b = petals( F.xz + .37, .185, 41., px ); if ( b.a > a.a ) a = b; float lit = .52 + .28 * smoothstep( -3.4, -1.2, F.z ); col = mix( col, a.rgb * lit, a.a * sharp * .85 );
    }
    for ( int k = 0; k < 2; k ++ ) { // два ряда травы: у самой кромки и чуть ближе
      float t = ( uWallZ + .03 + .20 * float( k ) - c.z ) / min( d.z, -1e-4 ); vec2 p = c.xy + d.xy * t; if ( p.y < 0. || p.y > .20 ) continue;
      vec2 g = tuft( p, 5. + float( k ) * 31., pa * t ); col = mix( col, mix( col * .30, mix( vec3( .060, .064, .030 ), vec3( .17, .120, .050 ), step( p.x, 0. ) ), g.y ), g.x * sharp * .85 );   // у корня темно, кончики ловят закат слева
    }
  }
  if ( table > .001 ) { // столешница: своя картинка в метрах, за дальним краем — размытая мастерская
    vec3 t = texture2D( tTable, mirror( F.xz / vec2( ${TABLE_SIZE[0].toFixed(2)}, ${TABLE_SIZE[1].toFixed(2)} ) + .5 ) ).rgb;
    vec4 qb = uPlateVP * vec4( W.x * 1.4, W.y * 1.1 + .75, uWallZ, 1. ); vec3 bk = plate( mirror( qb.xy / qb.w * .5 + .5 ), 1. ) * .9;
    float edge = tf < 40. ? smoothstep( -.70, -.66, F.z ) : 0.; col = mix( col, mix( bk, t, edge ), table );
  }
#ifdef RUNWAY
  float X = P.x / uZoom, night = smoothstep( .8, 1., uDark.w ), sk = uSpot.z * ( 1. - night ), past = 0., ember = 0., soft = .08 + uFocus * .55; vec3 ramp = vec3( 0. );   // ramp — свет ламп: он не гаснет вместе с залом
  if ( onFloor ) {
    float W = wide( P.z ), pz = pa * tf / max( - d.y, .03 ), off = smoothstep( .90, 1.0, max( abs( qn.x ), - qn.y ) );   // off — рисунок кончился: та же доска посередине, тёмный зал по бокам
    if ( off > 0. ) { vec3 deck = plate( vec2( .5 + clamp( qn.x, -.62, .62 ) * .5, max( qn.y * .5 + .5, .035 ) ), .5 ); col = mix( col, mix( vec3( .014, .005, .010 ), deck, 1. - smoothstep( W - pz * .5, W + pz * .5, abs( X ) ) ), off ); }
    past = smoothstep( -.5, .5, ( P.z - ZE ) / pz );
    float e = ( P.z - ZL ) / .26, g = 2. * wide( ZL ) / ${(RUN.row - 1).toFixed(1)}, near = .62 + .38 * cos( ( X / g - .5 ) * 6.2832 ); ramp = vec3( .30, .130, .058 ) * exp( - e * e ) * near * step( abs( X ), W ) * ( 1. - past );   // рампа подсвечивает край доски
    if ( past > 0. ) { // лицевая доска под краем: латунный кант, под каждой лампой тёплый язык, ниже темнота зала
      vec2 Q = c.xy + d.xy * ( ZE - c.z ) / min( d.z, -1e-4 ); float gl = .5 + .5 * cos( ( Q.x / uZoom / g - .5 ) * 6.2832 ), py = pa * ( c.z - ZE );
      float on = past * ( 1. - smoothstep( W - .01, W + .01, abs( Q.x / uZoom ) ) ), rim = smoothstep( -.016 - py, -.016 + py, Q.y ), up = clamp( 1. + Q.y / .016, 0., 1. ); gl *= gl;
      col = mix( col, mix( vec3( .010, .004, .008 ), vec3( .046, .012, .024 ) * ( .30 + .70 * exp( Q.y * 4. ) ), on ), past );
      ramp += on * mix( vec3( .30, .095, .034 ) * gl * exp( Q.y * 11. ), vec3( .62, .27, .145 ) * ( .16 + .9 * gl ) * ( .45 + .9 * up * up ), rim );
    }
  }
  if ( ! onFloor ) col *= ( 1. - .96 * smoothstep( 0., .13, max( qn.y - 1., 0. ) ) ) * ( 1. - .7 * smoothstep( 0., .35, out2.x ) );   // выше и шире рисунка зал уходит в темноту
  float lit = dot( col, vec3( .3, .55, .15 ) ), glim = onFloor ? smoothstep( .80, 1.5, lit ) : smoothstep( .40, .95, lit ); ember = onFloor ? smoothstep( 1.7, 2.6, lit ) : smoothstep( .70, 1.6, lit ) * .8;
  { // зал гаснет, вокруг неё — пятно; у занавеса тот же луч ложится и на складки
    vec2 q2 = P.xz - uSpot.xy; float R = uSpot.w, on = onFloor ? 1. - smoothstep( .62, 1.18, length( q2 * vec2( 1., .92 ) ) / R ) : 0.;
    if ( ! onFloor ) { float dz = uSpot.y - uWallZ; q2 = ( P.xy - vec2( uSpot.x, 1.30 - .95 * dz ) ) / vec2( 1., 1.15 ); on = ( 1. - smoothstep( .80, 1.12, length( q2 ) / ( R * 1.25 ) ) ) * smoothstep( 2.2, .5, dz ); }
    vec3 hall = mix( onFloor ? vec3( .150, .105, .165 ) : vec3( .23, .17, .25 ), vec3( .92 ), glim ); col *= mix( vec3( 1. ), mix( hall, uSpotC * ( onFloor ? 1.25 : 1.7 ), on * ( 1. - past ) ), sk );
    col += ramp * ( 1. - .15 * sk ); float side = smoothstep( .45, 1.35, abs( X ) ); col += col * side * ( P.x < 0. ? uPop.x : uPop.y ) * mix( 3., 9., sk );   // вспышка на миг показывает ряды
  }
#endif
  float ground = onFloor || table > .5 ? 1. : uDeep;
  if ( tf < 60. && ground > .01 ) {
    vec3 Fw = uSetInv * F; vec2 fu = ( Fw.xz - uRect.xy ) / uRect.z + .5; vec2 e = abs( fu - .5 ); float in1 = ( 1. - smoothstep( .40, .5, max( e.x, e.y ) ) ) * ground;
    if ( in1 > 0. ) {
#ifdef SAFE
      float sh = 1., ct = 1.; for ( int i = 0; i < 8; i ++ ) { vec2 q = ( Fw.xz - uBlob[ i ].xy ) / uBlob[ i ].zw; float m = 1. - smoothstep( .50, 1.35, length( q ) ); sh *= 1. - uBlobK[ i ].x * m; ct *= 1. - uBlobK[ i ].y * m; } sh = ( 1. - sh ) * in1; ct = ( 1. - ct ) * in1;
#else
      vec4 f = texture2D( tFloor, fu ); float sh = ( 1. - f.r ) * in1, ct = f.g * in1;
#endif
      col *= mix( vec3( 1. ), uShTint, uSh.x * sh );
      col *= 1. - uSh.y * ct; col *= mix( vec3( 1. ), uShTint * 1.25, uSh.z * ct );
    }
#ifdef RUNWAY
    float inR = 1. - past;      // подиум зеркалит её до самого края: издали отражение длиннее теневого буфера
#else
    float inR = in1;
#endif
    if ( uRefl.z > .5 && table < .5 && onFloor ) {
      vec4 r = uReflVP * vec4( Fw, 1. ); vec2 ru = r.xy / r.w * .5 + .5;
      // на какой высоте отражённый луч проходит сквозь фигуру: у ног отражение чёткое, выше расплывается и гаснет
      float hz = max( 0., dot( F.xz - uFig.xz, normalize( - d.xz ) ) ) * ( - d.y ) / max( length( d.xz ), 1e-3 );
      float lod = uRefl.y + 2.9 * uFar * smoothstep( 0., 1.2, hz ); vec4 rc = refl( ru, lod );
      float fr = .35 + .65 * pow( 1. - saturate( - d.y ), 3. ), rw = saturate( rc.a ) * uRefl.x * fr * exp( - hz * uFar ) * inR; vec3 rr = rc.rgb / max( rc.a, 1e-3 );
#ifdef RUNWAY
      col *= mix( vec3( 1. ), rr / max( max( rr.r, max( rr.g, rr.b ) ), .03 ), .8 * rw );   // тёмный бархат на светлой доске отражается цветом, а не бежевой дырой
#endif
      col = mix( col, rr, rw );
    }
  }
  // за фигурой фон ещё чуть темнее: силуэт отделяется сам, без обводки
  vec2 pq = ( ( onFloor ? vec2( P.x, 0. ) : P.xy ) - vec2( uFig.x * .6, 1.15 ) ) / vec2( 1.05, 1.5 ); col *= 1. - uBack.w * exp( - dot( pq, pq ) * 1.3 ) * ( onFloor ? 1. - smoothstep( WALLN, 0., P.z ) : 1. );
#ifdef RUNWAY
  if ( d.y < .08 ) { // лампы: ряд по краю и две по бокам там, где рисунок уже кончился
    float g = 2. * wide( ZL ) / ${(RUN.row - 1).toFixed(1)} * uZoom, i = clamp( floor( ( c.x + d.x * ( ZL - c.z ) / min( d.z, -1e-4 ) ) / g + ${(RUN.row / 2).toFixed(1)} ), 0., ${(RUN.row - 1).toFixed(1)} );
    if ( abs( X ) > .5 ) { col = bulb( col, c, d, vec3( sign( P.x ) * wide( ${RUN.side[0].toFixed(2)} ) * uZoom, LY, ${RUN.side[0].toFixed(2)} ), soft, ember ); col = bulb( col, c, d, vec3( sign( P.x ) * wide( ${RUN.side[1].toFixed(2)} ) * uZoom, LY, ${RUN.side[1].toFixed(2)} ), soft, ember ); }
    for ( int k = -1; k < 2; k ++ ) { float j = i + float( k ); if ( j < 0. || j > ${(RUN.row - 1).toFixed(1)} ) continue; col = bulb( col, c, d, vec3( ( j - ${((RUN.row - 1) / 2).toFixed(1)} ) * g, LY, ZL ), soft, ember ); }
  }
  { vec3 T = vec3( uSpot.x, .0, uSpot.y ), A = uGantry; A.z += uSpot.y * .5; col += ( vec3( ${GANTRY.cool.join(', ').replace(/\b1\b(?!\.)/g, '1.')} ) * cone( c, d, A, T, ${GANTRY.r.toFixed(2)} ) + vec3( ${GANTRY.warm.join(', ').replace(/\b1\b(?!\.)/g, '1.')} ) * cone( c, d, vec3( - A.x, A.yz ), T, ${GANTRY.r.toFixed(2)} ) ) * uShaft.a * ( .90 + .10 * sin( uTime * .4 + d.x * 9. ) ) * ( 1. - past ) * ( 1. - night ); }
  gl_FragColor = vec4( col * uFade, 1. + ember * uFade );   // альфа выше единицы — лампа: в темноте показа нить ещё тлеет (post.js, dusk)
#else
  col += uShaft.rgb * beams( gl_FragCoord.xy * uPx ) * uShaft.a;
  gl_FragColor = vec4( col * uFade, 1. );
#endif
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
  r = max( r, uPen.z * .62 * ( 1. - smoothstep( .01, .12, textureLod( tCt, vUv, 3. ).r ) ) );   // низко над полом ничего нет — тень бросил взлетевший подол, край у неё мягкий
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
#ifdef SAFE
  w *= ${DEEP};
#endif
  gl_FragColor = vec4( s / w, 1. );
}`;

const gray = (() => { const t = new THREE.DataTexture(new Uint8Array([214, 196, 178, 255]), 1, 1); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; })();
const white = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();

/** safe — безопасный режим: пол без буферов, тень-пятно считает сам рисунок, сияние окон — из размытого двойника. */
export function createSet(renderer, { safe = false } = {}) {
  const mode = safe ? { SAFE: 1 } : {}, cam = new THREE.PerspectiveCamera(PLATE_CAM.fov, PLATE_CAM.aspect, .1, 100); cam.position.set(...PLATE_CAM.pos); cam.lookAt(...PLATE_CAM.at); cam.updateMatrixWorld();
  const plateVP = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, ...o });
  const floorRT = rt(FLOOR_PX, FLOOR_PX, { type: THREE.UnsignedByteType }); floorRT.texture.name = 'floor.light';
  const ctRT = rt(CONTACT_PX, CONTACT_PX, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); ctRT.texture.name = 'floor.contact';
  const U = {
    uInvVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uCamSet: { value: new THREE.Vector3() }, uSetRot: { value: new THREE.Matrix3() }, uSetInv: { value: new THREE.Matrix3() },
    uPlateVP: { value: plateVP }, uWallZ: { value: WALL_Z }, uZoom: { value: 1 }, uJoin: { value: new THREE.Vector3(0, 0, WALL_Z).applyMatrix4(plateVP).y }, tA: { value: gray }, tB: { value: gray }, tBokA: { value: gray }, tBokB: { value: gray }, tTable: { value: gray }, tFloor: { value: white }, tRefl: { value: white },
    uPlateMix: { value: 1 }, uFocus: { value: 0 }, uTableA: { value: 0 }, uTableB: { value: 0 }, uFade: { value: 1 }, uRect: { value: new THREE.Vector4(0, 0, 4.4, 0) }, uReflVP: { value: new THREE.Matrix4() },
    uRefl: { value: new THREE.Vector4(0, 2, 0, .4) }, uShTint: { value: new THREE.Color(.4, .3, .35) }, uBack: { value: new THREE.Vector4(.6, .8, .4, .2) }, uTone: { value: new THREE.Color(1, 1, 1) }, uShaft: { value: new THREE.Vector4(1, .85, .6, 0) }, uAsp: { value: .46 }, uTime: { value: 0 }, uDeep: { value: 0 }, uPx: { value: new THREE.Vector2(.001, .001) }, uFig: { value: new THREE.Vector3() }, uSh: { value: new THREE.Vector4(.6, .5, .5, 0) }, uGlow: { value: new THREE.Vector2(1.5, 1.5) }, uReflPx: { value: new THREE.Vector2(.004, .002) }, uFar: { value: 1.1 },
    uBlob: { value: Array.from({ length: BLOBS }, () => new THREE.Vector4(0, 0, 1, 1)) }, uBlobK: { value: Array.from({ length: BLOBS }, () => new THREE.Vector2()) }, uSpot: { value: new THREE.Vector4(0, 0, 0, GANTRY.pool) }, uSpotC: { value: new THREE.Color(1, 1, 1) }, uGantry: { value: new THREE.Vector3(...GANTRY.at) }, uPop: { value: new THREE.Vector2() }, uDark: { value: new THREE.Vector4() },
  };
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  // рисуется последним из непрозрачного, на самой дальней глубине: под героиней пол и стена не считаются
  const mesh = new THREE.Mesh(tri, new THREE.ShaderMaterial({ name: 'set', defines: { ...mode }, uniforms: U, vertexShader: setVS, fragmentShader: setFS, depthWrite: false, toneMapped: false })); mesh.frustumCulled = false; mesh.renderOrder = 900; mesh.name = 'set';
  // у показа своя программа того же места: остальным комнатам и титулу за рампу и лучи платить незачем. Числа общие
  // «крышка»: пол за краем подиума и лампы. Невидима, пишет только глубину — лепестки, конфетти и отсветы, что упали мимо доски, не висят в воздухе
  const lid = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, toneMapped: false })); lid.name = 'set.lid'; lid.material.name = 'set.lid'; lid.frustumCulled = false; lid.renderOrder = 901; lid.visible = false; mesh.add(lid);
  { const w = (z) => RUN.half + RUN.grow * z + .06, a = RUN.end + .06, b = -5, y = .024, q = [[-6, b, -w(b), b, -w(a), a, -6, a], [w(b), b, 6, b, 6, a, w(a), a], [-6, a, 6, a, 6, 9, -6, 9]], v = [], ix = []; q.forEach((p, k) => { for (let i = 0; i < 8; i += 2) v.push(p[i], y, p[i + 1]); ix.push(k * 4, k * 4 + 2, k * 4 + 1, k * 4, k * 4 + 3, k * 4 + 2); });
    // и лампы: в рисунке они есть, а глубины у них нет — лепесток, что лежит позади, рисовался бы поверх
    const bulb = (x, z) => { const o = v.length / 3; v.push(x, .050, z); for (let i = 0; i < 12; i++) { const f = i * Math.PI / 6; v.push(x + RUN.lamp * .96 * Math.cos(f), .050 + RUN.lamp * .96 * Math.sin(f), z); ix.push(o, o + 1 + i, o + 1 + (i + 1) % 12); } };
    const zl = RUN.end - .075, g = 2 * (RUN.half + RUN.grow * zl) / (RUN.row - 1); for (let j = 0; j < RUN.row; j++) bulb((j - (RUN.row - 1) / 2) * g, zl); for (const z of RUN.side) for (const k of [-1, 1]) bulb(k * (RUN.half + RUN.grow * z), z);
    lid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); lid.geometry.setIndex(ix); }
  const plain = mesh.material, show = new THREE.ShaderMaterial({ name: 'set.runway', defines: { ...mode, RUNWAY: 1 }, uniforms: U, vertexShader: setVS, fragmentShader: setFS, depthWrite: false, toneMapped: false }); let scale = 1, most = ZOOM_MAX;

  const FU = { tSh: { value: null }, tCt: { value: ctRT.texture }, uShM: { value: new THREE.Matrix4() }, uRect: U.uRect, uL: { value: new THREE.Vector3(0, 1, 0) }, uFig: U.uFig, uPen: { value: new THREE.Vector4(.002, .02, .03, .002) }, uHas: { value: 0 } };
  const floorMat = new THREE.ShaderMaterial({ name: 'floor.light', uniforms: FU, vertexShader: quadVS, fragmentShader: floorFS, depthTest: false, depthWrite: false, toneMapped: false });
  const bokMat = new THREE.ShaderMaterial({ name: 'bokeh', defines: { ...mode }, uniforms: { t: { value: null }, uR: { value: new THREE.Vector2() }, uG: { value: 1.5 } }, vertexShader: quadVS, fragmentShader: bokFS, depthTest: false, depthWrite: false, toneMapped: false });
  const quad = new THREE.Mesh(tri, floorMat), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qs.add(quad);
  const pass = (mat, target) => { const o = renderer.getRenderTarget(); quad.material = mat; renderer.setRenderTarget(target); renderer.render(qs, qc); renderer.setRenderTarget(o); };

  // съёмка снизу: глубина = высота над полом; скелет и инстансы MeshDepthMaterial понимает сам
  const ctCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, CONTACT_H); ctCam.up.set(0, 0, 1);
  const ctMat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); ctMat.name = 'contact'; ctMat.blending = THREE.NoBlending;
  ctMat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace(/gl_FragColor = vec4\( vec3\( 1\.0 - fragCoordZ \), opacity \);/, 'gl_FragColor = vec4( pow( 1. - gl_FragCoord.z, 1.6 ), 0., 0., 1. );'); };
  const black = new THREE.Color(0), oldC = new THREE.Color(), ray = new THREE.Vector3();

  return {
    mesh, U, FU, floorRT, ctRT, tri, foot: ctMat,
    /** Программы пола и размытия задника — драйверу заранее, пока едут файлы. */
    kicks: () => (safe ? [bokMat] : [bokMat, floorMat]).map((m) => () => { quad.material = m; renderer.compile(qs, qc); }),
    rect: U.uRect.value,
    /** Во сколько раз вырастить рисунок, чтобы он закрыл стену в этом кадре: проверяем верхние углы и бока. Звать после uInvVP, uCam, uCamSet. */
    cover() {
      let s = 1; const c = U.uCamSet.value, j = U.uJoin.value, wz = U.uWallZ.value;
      for (let i = 0; i < 4; i++) {
        ray.set(i & 1 ? 1 : -1, i & 2 ? 1 : 0, 1).applyMatrix4(U.uInvVP.value).sub(U.uCam.value).applyMatrix3(U.uSetRot.value); if (ray.z > -1e-3) continue;
        ray.multiplyScalar((wz - c.z) / ray.z).add(c).applyMatrix4(plateVP); s = Math.max(s, Math.abs(ray.x), (ray.y - j) / (1 - j));
      }
      U.uZoom.value = lid.scale.x = Math.min(s, most);
    },
    /** Чей сейчас мир: растянуть проекцию задника под место и взять его программу. */
    wear(place) {
      mesh.material = place.beam ? show : plain; lid.visible = !!place.beam; most = place.zoom || ZOOM_MAX; const k = place.scale || 1; if (k === scale) return; scale = k;
      plateVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).scale(ray.setScalar(1 / k)); U.uWallZ.value = WALL_Z * k;
    },
    /** Программы показа — для пробы (prove.js). */
    show: (() => { const m = new THREE.Mesh(tri, show); m.frustumCulled = false; m.name = 'set.runway'; return [m, lid]; })(),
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
      const b = rt(BOKEH_W, Math.round(BOKEH_W * 2340 / 1080), safe ? { colorSpace: THREE.SRGBColorSpace } : { type: THREE.HalfFloatType }); b.texture.name = 'plate.bokeh'; bokMat.uniforms.t.value = tex; bokMat.uniforms.uR.value.set(BOKEH_R / 1080, BOKEH_R / 2340); bokMat.uniforms.uG.value = glow; pass(bokMat, b); return b;
    },
    pass,
  };
}
