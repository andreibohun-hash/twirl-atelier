// decor.js — отделка: выбрал кружево — края платья подсвечены намёткой; повёл вдоль края — лента ложится за пальцем; декор прикалывается тапом.
// Дошёл до бока — героиня сама поворачивается навстречу пальцу, поэтому край обходится кругом одним жестом.
import * as THREE from 'three';
import { TRIMS, DECOR, FABRICS, HOW, byId } from '../data.js';
import { TAU, clamp, damp, lerp, smooth, log } from '../util.js';
import { createTurn, createRustle, createTimers, shake, STRIP, notchOf } from './twirl.js';
import { NEXT_WAIT, bodySpot, createGuard, createJoy, createTalk, lifted, nod, onMedal, onSeal, shelfOf, spotOf } from './fabric.js';
import { createPoints } from './shape.js';
import { sealed } from './turns.js';
import { TRAIL, createTrail, TUTOR, createTutor } from '../coach.js';

/** Числа ощущения. Экран — CSS px, ткань — метры, углы — радианы. */
export const LAY = {
  near: 44,            // начать можно на таком расстоянии от края
  reach: { r: 34, step: 12, stop: .18, turn: .64, along: .6, run: 36 }, // лента из лотка цепляется за край ближе r: палец у него встал (с), свернул с пути (косинус) или уже run px идёт вдоль (косинус); ход меряем шагами, px
  keep: 118,           // рука ушла не дальше — лента не рвётся, идёт по ближайшей точке края
  window: 0.16,        // доля края: дальше за один кадр лента не прыгает
  follow: 30,          // 1/с — конец ленты догоняет палец
  close: 0.955,        // пройдена такая доля замкнутого края — замыкается сама
  edge: 0.72, side: -0.05, // косинус угла края впереди по ходу: с edge героиня начинает поворачиваться навстречу, к side — в полную скорость
  ahead: 0.09,         // насколько вперёд смотреть, доля края
  rim: [0.24, 0.40],   // широкий подол не помещается в экран: лента дошла сюда от середины, в долях ширины, — героиня тоже поворачивается
  turn: 2.3,           // рад/с — предел этого поворота
  pan: 1.3, rise: 124, sink: 52, // лента уходит под лоток или к верху экрана — камера идёт за ней: ходов в секунду; запас от верха экрана и от лотка, px
  snap: 0.16,          // м — ближе к концу незамкнутого края (распах, планка) лента сама дотягивается до него
  beat: 0.016,         // м ленты на один звук
  peek: 0.12, eager: 0.03, glance: 0.35, // с — как часто сверять пожелания, пока лента ложится; «угадайте»: лицо отвечает чаще, а на вещь она глянет мельком
  ride: 1.05, quick: 0.5, bot: 5.3, // с — тап по краю: лента обегает его сама; quick — у бота, bot — на всю отделку: вещей много — кладёт чаще
  tap: 10, hold: 0.22, // сдвиг и время, до которых касание — тап; дольше — приколоть и сразу вести
  pop: 0.32,           // с — декор «защёлкивается»
  axis: 9,             // px — на этом пути решается: крутить или вести камеру вверх-вниз
  come: 1.9,           // с — на входе камера идёт от всей фигуры к лифу
  clear: 26,           // px — край подола держим настолько выше точек цвета
  glow: [0.42, 0.16], hush: 0.3, // открыт ярлык: края светятся (середина и размах пульса), точка «вниз» притихла
  spots: [[0, 0], [-44, -34], [44, -34], [0, -70], [-58, 40], [58, 40], [0, 64], [-24, -104], [24, -104], [-72, 92], [72, 92], [-36, 118], [36, 118]], mid: 0.47, room: 22, // px на экране высотой 844 — куда позвать с бантом: первое свободное место от середины лифа (у подола — от этой доли высоты экрана); room — просвет до соседа
  tip: [96, 30, 34],   // px — латунная точка: «вниз» над лотком, «вверх» под полоской реплики (на подоле она закрыла бы край); радиус касания
};
/** Куда смотрит камера: от лифа до подола. Числа согласованы с кадрами stage.SHOTS. */
const VIEW = { top: { pos: [0, 1.375, 2.75], at: [0, 1.147, 0], fov: 26 }, low: { pos: [0, .80, 3.55], at: [0, .30, 0], fov: 27 } };
/** Показ строчки на входе: вся фигура — камера подходит к талии и ведёт вдоль шва — рабочий кадр. Секунды; метры от шва спереди; say — реплика, секунда и длительность: пока лица нет в кадре, иначе полоска его закроет; skip — так быстро уходит, когда игрок коснулся. */
const SEAM = { say: [.78, 1.8], wait: .35, go: .6, hold: 1.52, back: .9, skip: .35, off: [0, .06, .98], slide: .13, look: -.05, fov: 26, joy: 1.5 };
/** Переделка: сшито — по старому платью сверху вниз идёт свет, и цвета просыпаются. dur — если волну начинаем сами (продолжили с черновика); waist — доля всего хода, пока свет на лифе; low — у подола осталось столько: дошла; max — дольше не ждём, с; hold — реплика; lead — через столько после неё камера идёт к шву; rest — лицо успокоилось; dots — искр по пути. */
const WAKE = { dur: 1.1, waist: .36, low: .06, max: 2.4, hold: 1.6, lead: 1.05, rest: 1.75, dots: 12 };
/** Уроки. Кусок края, по которому рука ведёт ленту: длина и самая короткая, px; front — лицом к нам, косинус; hook — заход на его начало: точка перед ним, отступ вбок и вниз, px; veil — нить показа полупрозрачна; move, carry, stay — с: ведёт ленту, несёт украшение, приколотое стоит; pin — показов «приколи»: просим, но не настаиваем; swatch, lift — образец в руке и насколько он выше пальца, px. */
const HINT = { mute: .08, run: 230, least: 70, front: .3, hook: [20, 36, 84], veil: .84, move: 1.8, carry: 1.2, stay: .6, pin: 2, swatch: 58, lift: 30 };
const SAYS = { edge: { ru: 'Веди по краю', en: 'Follow the edge' }, neck: { ru: 'Веди по вырезу', en: 'Along the neckline' }, waist: { ru: 'Веди по талии', en: 'Along the waist' }, pin: { ru: 'Приколи', en: 'Pin it' } };
/** Каким словом она отзывается о шве: handsGrade().word → ключ LINES. */
const WORDS = ['wobbly', 'sewn', 'even'];
/** Линия волос, м: полоска реплики не должна опускаться ниже неё. */
const HAIR = 1.63;
/** Кадр у лифа. Чем ниже экран, тем большую его долю занимает полоска: камера берёт выше, чтобы она не легла на лицо. */
function topView(ctx) {
  const { pos, at, fov } = VIEW.top, H = ctx.stage.h, notch = notchOf(ctx);
  const m = 2 * Math.tan(fov * Math.PI / 360) * pos[2] / H, up = Math.max(0, STRIP + notch - (H / 2 - (HAIR - at[1]) / m)) * m;   // m — метров в пикселе
  return { pos: [0, pos[1] + up, pos[2]], at: [0, at[1] + up, 0], fov };
}
/** Кадр у подола: платье в пол иначе прячет край за точками цвета — камера встаёт ниже, пока все края спереди не окажутся выше roof (px). */
function lowView(ctx, edges, roof) {
  const { pos, at, fov } = VIEW.low, a = Math.tan(Math.atan2(pos[1] - at[1], pos[2]) + Math.atan((roof * 2 / ctx.stage.h - 1) * Math.tan(fov * Math.PI / 360))); let y = pos[1];
  for (let i = 0; i < edges.count; i++) { const e = edges.list[i]; for (let k = 0; k <= SEG; k++) if (e.F[k] > .3) y = Math.min(y, e.P[k * 3 + 1] + a * (pos[2] - e.P[k * 3 + 2])); }
  return { pos: [0, y, pos[2]], at: [0, at[1] + y - pos[1], 0], fov };
}
/** Какой край кому не к лицу. «Розарий» растёт вверх от подола, талии и распаха; у выреза и на манжете ему тесно. Гирлянде нужен провис: на талии и манжете его негде взять. */
const CUFFS = ['cuffL', 'cuffR'], NOT = { ruffle_self: ['center'], feather_soft: ['center', 'waist'], lace_flora: ['center'], garland_pearl: ['center', 'waist', ...CUFFS], applique_rose: ['center', 'neck', ...CUFFS] };

// ───────────────────────────── намётка ─────────────────────────────
const SEG = 72, EDGES = 12, VSZ = (SEG + 1) * 2 * EDGES;
const NEAR = .012;                                    // м: линия на столько ближе к нам, чем край ткани, — рука, прижатая к груди, её уже закрывает
const EVS = `attribute vec3 aB; attribute vec4 aI; uniform vec2 uView; varying vec4 vI; // aI: сторона, метры вдоль края, видимость, жар
void main() { mat4 m = projectionMatrix * viewMatrix; vec4 a = m * vec4( position, 1. ), b = m * vec4( aB, 1. ); vec2 d = ( b.xy / b.w - a.xy / a.w ) * uView; float l = length( d ); d = l > 1e-5 ? d / l : vec2( 1., 0. ); a.xy += vec2( - d.y, d.x ) * aI.x * 7. * 2. / uView * a.w;
  vec3 v = ( viewMatrix * vec4( position, 1. ) ).xyz; vec4 c = projectionMatrix * vec4( v * ( 1. - ${NEAR.toFixed(3)} / length( v ) ), 1. ); a.z = c.z / c.w * a.w; gl_Position = aI.z < .004 ? vec4( 0., 0., 2., 1. ) : a; vI = aI; }`;
const EFS = `uniform float uTime; varying vec4 vI;
void main() { float y = abs( vI.x ) * 7., s = fract( vI.y / .026 - uTime * .35 ), dash = smoothstep( .0, .07, s ) * smoothstep( .62, .55, s ), k = vI.w;
  float core = smoothstep( 1.9 + k, .8 + k, y ) * dash, dk = smoothstep( 3.6 + k, 1.4, y ) * smoothstep( -.02, .1, s + .02 ) * smoothstep( .70, .56, s ) * ( .34 + .34 * k ), glow = exp( - y * y / 9. ) * ( .10 + .30 * k );
  vec3 c = mix( vec3( 1.25, 1.02, .70 ), vec3( 1.5, .62, .09 ), min( 1., k * 1.8 ) ); vec4 o = vec4( vec3( .06, .02, .06 ) * dk, dk ); o = mix( o, vec4( c, 1. ), core ); o.rgb += c * glow * .5; o *= vI.z; if ( o.a + o.r < .004 ) discard; gl_FragColor = o; }`;

/** Края платья: точки в мире и на экране, поиск ближайшего, подсветка намёткой — всё одним вызовом отрисовки. */
function createEdges(ctx) {
  const list = Array.from({ length: EDGES }, () => ({ id: null, closed: false, length: 1, P: new Float32Array((SEG + 1) * 3), F: new Float32Array(SEG + 1), X: new Float32Array(SEG + 1), Y: new Float32Array(SEG + 1), heat: 0, show: 0, fit: true }));
  const A = new Float32Array(VSZ * 3), Bn = new Float32Array(VSZ * 3), I = new Float32Array(VSZ * 4), ix = []; for (let e = 0; e < EDGES; e++) for (let i = 0; i < SEG; i++) { const a = (e * (SEG + 1) + i) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(), U = { uView: { value: new THREE.Vector2() }, uTime: { value: 0 } }; for (const [k, a, s] of [['position', A, 3], ['aB', Bn, 3], ['aI', I, 4]]) g.setAttribute(k, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'edges', uniforms: U, vertexShader: EVS, fragmentShader: EFS, transparent: true, depthTest: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); mesh.frustumCulled = false; mesh.renderOrder = 78; mesh.name = 'edges'; ctx.stage.warmers?.push(Object.assign(() => mesh.clone(), { step: 'decor' }));
  const o = { pos: new THREE.Vector3(), normal: new THREE.Vector3(), tangent: new THREE.Vector3() }, S = { x: 0, y: 0, z: 0 }, V = new THREE.Vector3(); let count = 0;
  const api = {
    mesh, list, get count() { return count; },
    refresh() { const ps = ctx.garment.paths(); count = Math.min(EDGES, ps.length); for (let i = 0; i < count; i++) { const e = list[i], p = ps[i]; if (e.id !== p.id) { e.id = p.id; e.show = e.heat = 0; } e.closed = p.closed; e.length = 0; } for (let i = count; i < EDGES; i++) { list[i].id = null; list[i].show = 0; } },
    get(id) { for (let i = 0; i < count; i++) if (list[i].id === id) return list[i]; return null; },
    /** Снять края с живой ткани. Лицом или спиной — по углу вокруг оси тела, у манжет — по нормали. twist — на сколько героиня повернётся в этом же кадре: подсветка не отстаёт от платья. */
    sample(twist) {
      const cam = ctx.stage.camera.position, c = Math.cos(twist), s = Math.sin(twist);
      const at0 = ctx.heroine.group.position; for (let k = 0; k < count; k++) { const e = list[k], cuff = e.id[0] === 'c' && e.id[1] === 'u'; for (let i = 0; i <= SEG; i++) { ctx.garment.at(e.id, e.closed ? (i % SEG) / SEG : i / SEG * .9999, o); const p = o.pos, n = o.normal, x = p.x * c + p.z * s, z = p.z * c - p.x * s, nx = n.x * c + n.z * s, nz = n.z * c - n.x * s; e.P[i * 3] = x; e.P[i * 3 + 1] = p.y; e.P[i * 3 + 2] = z; const dx = cam.x - x, dz = cam.z - z, l = Math.hypot(dx, dz) || 1, ox = cuff ? nx : x - at0.x, oz = cuff ? nz : z - at0.z, ol = Math.hypot(ox, oz) || 1; e.F[i] = (ox * dx + oz * dz) / l / ol; V.set(x, p.y, z); ctx.stage.project(V, S); e.X[i] = S.x; e.Y[i] = S.y; }
        const Q = e.P; let len = 0; for (let i = 3; i < Q.length; i += 3) len += Math.hypot(Q[i] - Q[i - 3], Q[i + 1] - Q[i - 2], Q[i + 2] - Q[i - 1]); e.length = e.length > .05 ? e.length + (len - e.length) * .02 : len; }      // длина — по живой ткани: на входе платье ещё не разложено и отдаёт ноль
    },
    /** Ближайшая точка края e к пальцу; around — искать только рядом с этим t. Возвращает { t, d } (один и тот же объект). */
    nearest(e, x, y, around = null, back = false) {
      let bd = 1e9, bt = 0, bf = 0; const n = SEG;
      for (let i = 0; i < n; i++) {
        const t = (i + .5) / n; let off = 0; if (around != null) { off = t - around; if (e.closed) off -= Math.round(off); if (Math.abs(off) > LAY.window) continue; } const f = (e.F[i] + e.F[i + 1]) / 2; if (!back && f < .06) continue;
        const ax = e.X[i], ay = e.Y[i], bx = e.X[i + 1] - ax, by = e.Y[i + 1] - ay, u = clamp(((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)), d = Math.hypot(ax + bx * u - x, ay + by * u - y) + Math.abs(off) * 34 + (f < .06 ? 40 : 0); if (d < bd) { bd = d; bt = (i + u) / n; bf = f; }
      }
      R.t = bt; R.d = bd; R.front = bf; return R;
    },
    /** Косинус угла между точкой края и камерой: 1 — прямо к нам, −1 — на спине. */
    facing(e, t) { return e.F[Math.round((e.closed ? t - Math.floor(t) : clamp(t)) * SEG)]; },
    /** Где точка края на экране, px. */
    screenX(e, t) { return e.X[Math.round((e.closed ? t - Math.floor(t) : clamp(t)) * SEG)]; }, screenY(e, t) { return e.Y[Math.round((e.closed ? t - Math.floor(t) : clamp(t)) * SEG)]; },
    /** Точка края в мире. */
    point(e, t, out) { let x = (e.closed ? t - Math.floor(t) : clamp(t)) * SEG, i = Math.min(SEG - 1, x | 0), f = x - i, a = i * 3; return out.set(lerp(e.P[a], e.P[a + 3], f), lerp(e.P[a + 1], e.P[a + 4], f), lerp(e.P[a + 2], e.P[a + 5], f)); },
    /** hot — край, который сейчас ведут; glow — 0..1, насколько теплее все остальные; sole — урок: ярок один этот край, остальные едва видны. */
    draw(dt, now, on, hot, glow = 0, sole = null) {
      let v = 0; for (let k = 0; k < EDGES; k++) { const e = list[k], live = k < count && e.id; e.show = damp(e.show, live && on && e.fit ? (sole && e.id !== sole && e.id !== hot ? HINT.mute : 1) : 0, 6, dt); e.heat = damp(e.heat, live && hot === e.id ? 1 : live && e.fit ? glow : 0, 9, dt); const a = live && e.show > .01 ? e.show * (.72 + .28 * e.heat) : 0;
        for (let i = 0; i <= SEG; i++) { const q = Math.min(SEG - 1, i) * 3, r = q + 3, p = i * 3, al = a * smooth(-.02, .3, e.F[i]), s = i / SEG * e.length; for (let j = -1; j < 2; j += 2, v++) { A[v * 3] = e.P[p]; A[v * 3 + 1] = e.P[p + 1]; A[v * 3 + 2] = e.P[p + 2]; Bn[v * 3] = e.P[p] + e.P[r] - e.P[q]; Bn[v * 3 + 1] = e.P[p + 1] + e.P[r + 1] - e.P[q + 1]; Bn[v * 3 + 2] = e.P[p + 2] + e.P[r + 2] - e.P[q + 2]; I[v * 4] = j; I[v * 4 + 1] = s; I[v * 4 + 2] = al; I[v * 4 + 3] = e.heat; } } }
      for (const k in g.attributes) g.attributes[k].needsUpdate = true; U.uTime.value = now % 1000; U.uView.value.set(ctx.stage.w, ctx.stage.h);
    },
  };
  const R = { t: 0, d: 0, front: 0 };
  return api;
}

// ───────────────────────────── цвета ─────────────────────────────
const C1 = new THREE.Color(), HSL = { h: 0, s: 0, l: 0 }, SRGB = THREE.SRGBColorSpace, ch = (c, i) => parseInt(c.slice(i, i + 2), 16) / 255;
/** Насколько два цвета разные на глаз: расстояние в sRGB, 0..1,7. */
const apart = (a, b) => Math.hypot(ch(a, 1) - ch(b, 1), ch(a, 3) - ch(b, 3), ch(a, 5) - ch(b, 5)), DIFFER = .17, SEEN = .25;
/** Первый цвет палитры, который виден на этой ткани: белое кружево на айвори ложится невидимым. */
export const visibleOn = (list, fabric) => list.find((c) => apart(c, fabric.color) > SEEN) || list[0] || null;
/** Глубокий тон насыщенного цвета; у светлых и блёклых его нет — выходит муть. */
const deep = (c) => { C1.set(c).getHSL(HSL, SRGB); return HSL.s > .3 && HSL.l < .8 ? '#' + C1.setHSL(HSL.h, clamp(HSL.s * 1.05), Math.min(.3, HSL.l * .62), SRGB).getHexString() : null; };
/** Что к лицу ткани этого тона: первый — главный акцент, он же по умолчанию, если свой цвет предмета на ткани не виден. */
const ACCENT = { light: ['#d4567d', '#a9304f'], pink: ['#fff8ee', '#9c2f55', '#7f9b78'], red: ['#fff8ee', '#f2b3bd'], green: ['#fff8ee', '#e7c594'], blue: ['#fff8ee', '#cfe0ff'], plum: ['#fff8ee', '#c9a6e4'], gold: ['#fff8ee', '#8e1f3f', '#0d7458'] };
/** Пять-шесть цветов к этой ткани: свой цвет предмета, акценты к её тону, второй цвет рисунка, юбка, её глубокий тон, золото, баклажан. */
export function paletteFor(dress, it) {
  const f = byId(FABRICS, dress.fabric.bodice) || FABRICS[0], k = byId(FABRICS, dress.fabric.skirt) || f, out = [];
  for (const c of [it?.color, ACCENT[f.hue]?.[0], f.color2, ACCENT[f.hue]?.[1], k === f ? null : k.color, ACCENT[f.hue]?.[2], '#d9a845', '#fff8ee', deep(k.color), '#3b2140']) if (c && out.length < 6 && out.every((x) => apart(x, c) > DIFFER)) out.push(c.toLowerCase());
  return out;
}

/** Образец в руке: лоскут из лотка идёт за пальцем, пока лента не легла на край. */
function createSwatch(ctx, thumb) {
  let el = null; const off = () => { const e = el; el = null; if (e) e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }).onfinish = () => e.remove(); };
  return {
    off, move(x, y) { if (el) el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-94%) rotate(-7deg)`; },
    /** Сам лоскут; его же несёт рука в показе. */
    make(id) { const c = thumb(id), q = document.createElement('canvas'); q.width = c.width; q.height = c.height; q.getContext('2d').drawImage(c, 0, 0); q.style.cssText = `width:calc(${HINT.swatch}px*var(--k,1));border-radius:12px;box-shadow:0 0 0 2px #fff8ea,0 8px 12px rgba(47,26,53,.45)`; return q; },
    show(id, x, y) { off(); el = this.make(id); el.style.cssText += ';position:absolute;left:0;top:0;z-index:5;pointer-events:none;will-change:transform'; ctx.ui.root.append(el); this.move(x, y); },
  };
}

// ───────────────────────────── шаг ─────────────────────────────
export function createDecor(ctx) {
  const turn = createTurn(ctx), rustle = createRustle(ctx), talk = createTalk(ctx), joy = createJoy(ctx, talk, 'decor'), guard = createGuard(ctx, 'decor', talk, joy), timers = createTimers(), trail = createTrail(), edges = createEdges(ctx), points = createPoints(ctx, 2), P = new THREE.Vector3(), gaze = new THREE.Vector3(), cp = new THREE.Vector3(), ca = new THREE.Vector3(), tip = { pos: new THREE.Vector3(), on: false, a: 0, dim: 1, up: false, top: 0 }, spot = { pos: new THREE.Vector3(), a: 0, at: null }; let top = VIEW.top, low = VIEW.low;
  let run = 0, order = null, waking = null, done = null, sel = null, palette = [], color = null, picked = false, lay = null, ride = null, hold = null, press = null, undo = [], pops = [], pan = 0, panGoal = 0, mode = null, thumbs = new Map(), t0 = -1, pulled = null, busyArms = false, peek = 0, cx = 0, cy = 0, acted = false, show = false, ready = false, tools = null, clock = 0, plan = null, stamp = '', ghost = null, begged = false, waived = false, asked = null, aim = false, bot = false, pace = 1;   // ready — камера доехала, можно учить; ghost — лента или украшение показа; begged, waived — «приколи» уже просили; не захотел; asked — чей ярлык открыт; aim — в руке то, что ему подходит; pace — темп бота
  const item = (id) => byId(TRIMS, id) || byId(DECOR, id), isTrim = (id) => !!byId(TRIMS, id), finish = (r) => { const f = done; done = null; f?.(r); }, open = () => ctx.core.unlocked(ctx.save, order), g = () => ctx.garment;
  const thumb = (id) => { const tone = toneOf(id), key = id + (tone || ''); if (!thumbs.has(key)) thumbs.set(key, ctx.M.thumb(id, 192, tone)); return thumbs.get(key); };      // образец того цвета, каким вещь ляжет на эту ткань
  const swatch = createSwatch(ctx, thumb), goods = () => ctx.core.shelf?.(ctx.save, order, 'decor') || [...TRIMS, ...DECOR].map((t) => t.id);      // что в лотке и в каком порядке — решают правила: в первом заказе с отделкой вещей шесть
  const chipsTop = () => { const e = document.querySelector('.l-chips:not([hidden])'), r = e && e.getBoundingClientRect(), o = ctx.ui.root?.getBoundingClientRect?.(); return r && o && r.height > 20 ? r.top - o.top : trayTop() - 56; };
  const trayTop = () => { const e = document.querySelector('.l-tray:not([hidden])'), r = e && e.getBoundingClientRect(), o = ctx.ui.root?.getBoundingClientRect?.(); return r && o && r.height > 40 ? r.top - o.top : ctx.stage.h * .75; };

  function tray() { const o = open(); ctx.ui.tray({ items: goods().map((id) => ({ id, thumb: thumb(id), locked: !o.has(id), price: item(id).price, on: id === sel })), onPick: choose, onPull, onBuy: buy }); }
  function chips() { const list = tools.chips ? palette.map((c) => ({ id: c, icon: c, on: c === color })) : []; if (undo.length || acted) list.unshift({ id: 'undo', icon: 'undo', on: false }); ctx.ui.chips(list.length ? list : null, (id) => { endShow(); if (id === 'undo') back(); else { color = id; picked = true; recolor(); chips(); } }); }
  /** Пока цвет не выбран рукой — подбирается к ткани места, куда кладём. */
  function suit(part) { if (picked || !palette.length) return; const c = visibleOn(palette, byId(FABRICS, g().dress.fabric[part]) || FABRICS[0]); if (c !== color) { color = c; chips(); } }
  /** Камера у шва: side −1…1 — сколько прошла вдоль талии. */
  function atSeam(side, dur) { g().at('waist', 0, S3); const p = S3.pos, [x, y, z] = SEAM.off; ctx.stage.rig.free(cp.set(p.x + x + side * SEAM.slide, p.y + y, p.z + z), ca.set(p.x + side * SEAM.slide * .45, p.y + SEAM.look, p.z), SEAM.fov, dur); }
  /** В рабочий кадр; доехали — рука может показывать, что делать. */
  function toWork(dur) { ctx.stage.rig.free(cp.set(...top.pos), ca.set(...top.at), top.fov, dur); timers.after(dur + .2, () => { ready = true; }); }
  /** Показ окончен или игрок коснулся. */
  function endShow(dur = SEAM.skip) { if (!show) return; show = false; toWork(dur); }
  const partOf = (path) => (path === 'hem' || path.startsWith('tier') ? 'skirt' : path.startsWith('cuff') ? 'sleeve' : path.startsWith('over') ? 'over' : 'bodice');
  function choose(id) { endShow(); pick(id); }
  function pick(id) {
    sel = id; const it = item(id), colored = isTrim(id) ? it.color : it.tint; palette = colored ? paletteFor(g().dress, isTrim(id) ? it : null) : []; picked = false; color = palette.length ? visibleOn(palette, byId(FABRICS, g().dress.fabric.bodice) || FABRICS[0]) : null; last = null;
    let here = false; for (let i = 0; i < edges.count; i++) { const e = edges.list[i]; e.fit = !(NOT[id] || []).includes(e.id); if (e.fit && !/^(hem|over|tier)/.test(e.id)) here = true; } if (isTrim(id) && !here) panGoal = 1;      // этой ленте место только на подолах — камера сама опускается к ним
    glow(); tray(); chips();
  }
  function buy(id) { endShow(); const r = ctx.core.buy(ctx.save, id); if (!r.ok) { ctx.haptic?.('tick'); shake(id); return; } ctx.save = r.save; ctx.audio?.play('coin'); ctx.haptic?.('pop'); ctx.ui.coins(r.save.coins); choose(id); }
  let last = null;                                     // последнее положенное: ему сразу меняет цвет точка
  /** Что отменить: by — вещь, о которой речь; её же назовёт булавка характера. */
  const keep = (by, fn) => undo.push({ by, fn }), kindOf = (id) => g().dress.decor.find((q) => q.id === id)?.kind;
  function recolor() { if (!last) return; const l = last, before = l.color; if (l.trim) g().setTrim(l.id, { color }); else g().setDecor(l.id, { color }); l.color = color; keep(null, () => { if (l.trim) g().setTrim(l.id, { color: before }); else g().setDecor(l.id, { color: before }); l.color = before; }); ctx.audio?.play('pop', { gain: .6 }); }
  function back() {
    const l = lay || ride; if (l) { unlay(l); ctx.audio?.play('fall', { gain: .6 }); joy.check(order, '', l.kind); chips(); return; }     // лента ещё ложится — снимаем её
    const u = undo.pop(); if (!u) { ctx.haptic?.('tick'); return; } u.fn(); last = null; ctx.audio?.play('fall', { gain: .6 }); joy.check(order, '', u.by); chips(); }

  // ── лента ──
  /** Лента, что ещё ложится, снята; продолжала прежнюю — та какой была. */
  function unlay(l) { lay = ride = null; if (l.old) g().setTrim(l.id, { t0: l.old.t0, t1: l.old.t1 }); else g().removeTrim(l.id); last = null; arms(false); }
  function edgeAt(x, y, r = LAY.near) { let best = null, bd = r, bt = 0; for (let i = 0; i < edges.count; i++) { const e = edges.list[i]; if (!e.fit) continue; const q = edges.nearest(e, x, y); if (q.d < bd) { bd = q.d; best = e; bt = q.t; } } return best && { e: best, t: bt }; }
  function begin(e, t, x, y) {
    swatch.off(); acted = true; suit(partOf(e.id)); const it = item(sel); let old = null, from = e.closed ? t : dock(e, t), at = t;
    for (const q of g().dress.trims) if (q.path === e.id && q.kind === sel && Math.abs(q.t1 - q.t0) < LAY.close) for (const [a, b] of [[q.t1, q.t0], [q.t0, q.t1]]) { let d = t - a; if (e.closed) d -= Math.round(d); if (Math.abs(d) < .05) { old = { id: q.id, t0: q.t0, t1: q.t1 }; from = b; at = t = a; } }   // начал у конца прежней — продолжает её
    if (!old) at = from;                                 // от конца края лента сама догоняет палец
    const id = old ? old.id : g().addTrim({ kind: sel, path: e.id, t0: at, t1: at + .0005, color: it.color ? color : null });
    lay = { id, e, old, floor: trayTop(), t0: from, t, vis: at, x, y, sum: 0, spd: 0, kind: sel, color, moved: false, a: t }; ctx.audio?.play('pin', { gain: .6 }); ctx.haptic?.('tick'); log('event', 'trim.start', sel + '@' + e.id);
  }
  /** Конец незамкнутого края притягивает: t у самого конца → сам конец. */
  function dock(e, t) { const s = Math.min(LAY.snap / e.length, .2); return t < s ? 0 : t > 1 - s ? 1 : t; }
  function put(l) { const a = Math.min(l.t0, l.vis), b = Math.max(l.t0, l.vis, a + .0005); g().setTrim(l.id, { t0: a, t1: b }); }
  /** Лента идёт за пальцем; у бока героиня поворачивается ему навстречу. */
  function follow(l, dt) {
    const e = l.e, q = edges.nearest(e, l.x, l.y, l.t, true); if (q.d < LAY.keep + 40) { let d = q.t - l.t; if (e.closed) d -= Math.round(d); l.t += clamp(d, -LAY.window, LAY.window); if (!e.closed) { const q = dock(e, clamp(l.t)); l.t = q === l.t0 ? clamp(l.t) : q; } }
    const was = l.vis; l.vis = damp(l.vis, l.t, LAY.follow, dt); const run = Math.abs(l.vis - was) * e.length; l.sum += run; l.spd = damp(l.spd, run / Math.max(dt, 1e-3), 12, dt); beat(l); put(l);
    const way = Math.sign(l.t - l.t0), f = Math.min(edges.facing(e, l.t), edges.facing(e, l.t + way * LAY.ahead / 2), edges.facing(e, l.t + way * LAY.ahead)), sx = edges.screenX(e, l.t), off = sx - ctx.stage.w / 2, rim = (edges.screenX(e, l.t + way * .03) - sx) * off > 0 ? smooth(...LAY.rim, Math.abs(off) / ctx.stage.w) : 0, w = way && e.id !== 'center' ? LAY.turn * Math.max(rim, smooth(LAY.edge, LAY.side, f)) : 0; edges.point(e, l.t, P);
    if (w > .02) turn.push((e.id[1] === 'u' ? -Math.sign(P.x - ctx.heroine.group.position.x) : -way) * w * dt);     // край идёт по u — героиня поворачивается ему навстречу
    const sy = edges.screenY(e, l.t + way * .03); if (sy > l.floor - LAY.sink) panGoal = Math.min(1, panGoal + LAY.pan * dt); else if (sy < LAY.rise) panGoal = Math.max(0, panGoal - LAY.pan * dt);
    if (Math.abs(l.t - l.t0) >= LAY.close) shut(l);
  }
  function beat(l) { while (l.sum > LAY.beat) { l.sum -= LAY.beat; l.n = (l.n || 0) + 1; ctx.audio?.play('lace', { gain: clamp(.25 + l.spd * .5, .25, .8), rate: clamp(.9 + l.spd * .25, .9, 1.35), n: l.n }); if (l.n % 3 === 0) ctx.haptic?.('stitch'); } }
  /** Замкнулась (или дошла до конца незамкнутого края): последний кусочек дотягивается сам, по краю пробегает свет. */
  function shut(l) {
    const s = Math.sign(l.t - l.t0) || 1; if (!l.e.closed) l.t0 = s > 0 ? 0 : 1; l.vis = l.t = l.t0 + s; put(l); lay = null; ride = null; commit(l); ctx.audio?.play('perfect'); ctx.haptic?.('big'); edges.point(l.e, l.t0, P); ctx.stage.fx.ring(P, { r: .12 });
    for (let i = 0; i < 10; i++) timers.after(i * .035, () => { edges.point(l.e, l.t0 + s * i / 10, P); ctx.stage.fx.sparkle(P, { n: 4, size: .8, spread: .03 }); }); timers.after(.5, () => turn.to(0, 2.6)); log('event', 'trim.closed', l.kind + '@' + l.e.id);
  }
  function commit(l) {
    const d = g(), a = Math.min(l.t0, l.vis), b = Math.max(l.t0, l.vis), gone = d.dress.trims.filter((q) => q.id !== l.id && q.path === l.e.id && q.kind === l.kind && q.t0 >= a - .02 && q.t1 <= b + .02).map((q) => ({ ...q })); for (const q of gone) d.removeTrim(q.id);
    keep(l.kind, () => { if (l.old) d.setTrim(l.id, { t0: l.old.t0, t1: l.old.t1 }); else d.removeTrim(l.id); for (const q of gone) d.addTrim(q); }); last = { trim: true, id: l.id, color: l.color }; arms(false); joy.check(order, '', l.kind); chips(); tutor.done('edge');
  }
  function arms(on) { if (busyArms === on) return; busyArms = on; ctx.heroine.play(on ? 'arms' : 'idle', { fade: .4 }); }

  // ── декор ──
  function pinAt(x, y) { const q = g().pick(ctx.stage.ray(x, y)); return q; }
  function addAt(q) { acted = true; suit(q.part); const it = item(sel), id = g().addDecor({ kind: sel, part: q.part, u: q.u, v: q.v, scale: .25, rot: 0, color: it.tint ? color : null }); pops.push({ id, t: 0, a: .25, b: 1 }); P.copy(q.pos); ctx.stage.fx.sparkle(P, { n: it.tags.includes('gem') || it.tags.includes('pearls') ? 10 : 5, size: .8, spread: .03 }); ctx.audio?.play(it.tags.includes('gem') || it.tags.includes('pearls') ? 'gem' : 'pop'); ctx.haptic?.('pop'); last = { id, color }; look(q.pos, 1.1); log('event', 'decor', sel + '@' + q.part); return id; }
  function place(q) { const id = addAt(q); keep(sel, () => g().removeDecor(id)); joy.check(order, '', sel); chips(); if (aim) glow(); tutor.done('pin'); return id; }
  const pop = (id, b, a = null) => { const i = pops.findIndex((p) => p.id === id), d = g().dress.decor.find((x) => x.id === id); if (i >= 0) pops.splice(i, 1); pops.push({ id, t: 0, a: a ?? d?.scale ?? 1, b }); };
  function grab(id) { const d = g().dress.decor.find((x) => x.id === id); if (!d) return null; hold = { id, from: { part: d.part, u: d.u, v: d.v }, out: false }; pop(id, 1.14); ctx.audio?.play('tap', { gain: .6 }); ctx.haptic?.('tick'); last = { id, color: d.color }; return hold; }
  /** Декор под пальцем: ближайшая точка платья на пути от пальца к фигуре; над лотком — сжимается, «отколется». */
  function carry(x, y) {
    const out = y > trayTop() - 6; if (out !== hold.out) { hold.out = out; pop(hold.id, out ? .5 : 1.14); ctx.haptic?.('tick'); } if (out && !hold.fresh) return; ctx.stage.project(P.set(0, lerp(1.1, .4, pan), 0), S); for (let i = 0; i < 7; i++) { const k = i / 7, q = pinAt(lerp(x, S.x, k), lerp(Math.min(y, trayTop() - 10), S.y, k)); if (q) { g().setDecor(hold.id, { part: q.part, u: q.u, v: q.v }); return; } }
  }
  function drop(x, y) {
    const h = hold, by = kindOf(h.id); hold = null; if (h.out) { const d = { ...g().dress.decor.find((q) => q.id === h.id), scale: 1 }; g().removeDecor(h.id); if (!h.fresh) { keep(by, () => { g().addDecor({ ...d, ...h.from }); }); acted = true; } ctx.audio?.play('fall'); last = null; } else { pop(h.id, 1); ctx.audio?.play('pin', { gain: .8 }); ctx.haptic?.('pop'); const { from, id } = h; keep(by, h.fresh ? () => g().removeDecor(id) : () => g().setDecor(id, from)); acted = true; if (h.fresh) tutor.done('pin'); } joy.check(order, '', by); chips(); if (aim) glow();
  }
  /** Касание отняла система: что было в руке — как не бывало. Новое украшение исчезает, старое — на прежнем месте, лента снята; пожелание, что успело налиться, обрадует ещё раз. */
  function lose() {
    const h = hold, l = lay; hold = press = pulled = null; mode = null; swatch.off(); if (h) { last = null; if (h.fresh) { g().removeDecor(h.id); pops = pops.filter((p) => p.id !== h.id); } else { g().setDecor(h.id, h.from); pop(h.id, 1); } }
    if (l) { unlay(l); timers.after(.9, () => { if (!lay && !turn.on) turn.to(0, 2.4); }); } if (h || l) { joy.check(order, 'lost'); chips(); if (aim) glow(); }
  }
  const S = { x: 0, y: 0 };
  let lookTill = 0; const look = (p, sec) => { if (joy.guess) { if (lay) return; sec = Math.min(sec, LAY.glance); } gaze.set(p.x * 1.4, Math.max(p.y, 1.18), Math.abs(p.z) + .55); lookTill = sec; ctx.heroine.look(gaze); };

  // ── лоток: вытянул предмет — он сразу на платье под пальцем; ленту — ведёт к краю ──
  function onPull(id, x, y, phase) {
    if (phase === 'move') joy.touch(x, y);
    if (phase === 'start') { endShow(); if (!open().has(id)) return false; if (sel !== id) choose(id); pulled = { trim: isTrim(id), x0: x, y0: y, x, y, at: clock, near: null }; if (pulled.trim) swatch.show(id, x, y - HINT.lift); else { ctx.stage.project(P.set(0, lerp(1.0, .3, pan), 0), S); const q = pinAt(S.x, S.y); if (q) { hold = { id: addAt(q), fresh: true, out: false }; carry(x, y); if (joy.guess) joy.check(order, 'held', id); } } return false; }
    if (!pulled) return; if (phase === 'move') { if (hold) carry(x, y); else if (lay) { lay.x = x; lay.y = y; lay.moved = true; } else if (pulled.trim) { swatch.move(x, y - HINT.lift); seek(x, y); } return; }
    if (phase === 'cancel') return lose(); const { trim } = pulled; pulled = null; swatch.off(); if (hold) return drop(x, y); if (trim && !lay) { const n = edgeAt(x, y - 10); if (n) begin(n.e, n.t, x, y); } if (lay) release();      // донёс до края и отпустил — лента обежит его сама
  }
  /** Лента из лотка ищет край. По дороге к вырезу палец пересекает талию, идёт вдоль распаха и планки, минует манжету — эти не цепляются: нужен край, вдоль которого повели, свернув с пути. */
  function seek(x, y) {
    const p = pulled, R = LAY.reach, dx = x - p.x, dy = y - p.y, l = Math.hypot(dx, dy); if (l < R.step) return; p.x = x; p.y = y; p.at = clock; const n = edgeAt(x, y - 10, R.r); if (!n) { p.near = null; return; }
    const { e, t } = n, tx = edges.screenX(e, t + .02) - edges.screenX(e, t - .02), ty = edges.screenY(e, t + .02) - edges.screenY(e, t - .02), ux = x - p.x0, uy = y - p.y0; if (Math.abs(dx * tx + dy * ty) < R.along * l * Math.hypot(tx, ty)) { p.near = null; return; }
    if (p.near?.e !== e) p.near = { e, t, run: 0 }; else p.near.run += l; if (dx * ux + dy * uy < R.turn * l * Math.hypot(ux, uy) || /^(neck|waist|hem|tier)/.test(e.id) && p.near.run >= R.run) take(e, p.near.t);
  }
  const take = (e, t) => { begin(e, t, pulled.x, pulled.y); lay.moved = true; arms(true); };
  function release() { const l = lay; lay = null; if (!l) return; if ((!l.moved || Math.abs(l.t - l.a) * l.e.length < .03) && !l.old) { ride = Object.assign(l, { k: 0, a: l.t0, b: l.vis }); return; } l.vis = l.t; put(l); commit(l); ctx.audio?.play('pin', { gain: .6 }); timers.after(.9, () => { if (!lay && !turn.on) turn.to(0, 2.4); }); }

  /** Палец лёг на то, что несла рука: лента ложится за ним дальше с того же начала, вещь из лотка — уже у него. */
  function reclaim(x, y) {
    const quiet = tutor.soft, s = trail.take(x, y, quiet); if (!s?.ripe || s.d > (quiet ? TRAIL.tip : TRAIL.wide)) return false; if (sel !== s.id) pick(s.id); log('input', 'reclaim', s.id);
    if (s.k < s.on) { onPull(s.id, x, y, 'start'); if (pulled) Object.assign(pulled, { hand: true, x0: s.way[0][0], y0: s.way[0][1] }); return true; }
    const { e, a } = s, q = edges.nearest(e, x, y, lerp(a, s.t, clamp((s.k - s.on) / Math.max(1e-6, s.way.at(-1)[2] - s.on))), true).t; begin(e, a, x, y); let d = q - a; if (e.closed) d -= Math.round(d); if (d * (s.t - a) > 0) { lay.t = lay.vis = lay.a = e.closed ? lay.t0 + d : q; put(lay); } return true;
  }
  function pointer(type, x, y, now, lost) {
    if (type !== 'up') joy.touch(x, y); else if (lost) { if (mode === 'turn') turn.up(now, true); else turn.reset(); return lose(); }
    if (pulled?.hand && type !== 'down') return onPull(sel, x, y, type === 'move' ? type : 'end');
    if (type === 'down') {
      if (show) return endShow();
      cx = x; cy = y; mode = null; press = null; ride = null; if (reclaim(x, y)) return; const id = g().pickDecor(ctx.stage.ray(x, y)); if (id && grab(id)) return;
      const at = (o, r) => { ctx.stage.project(o.pos, S); return Math.hypot(S.x - x, S.y - y) < r; }; if (tip.on && at(tip, LAY.tip[2]) && !(spot.a > .5 && at(spot, LAY.room))) { mode = 'tip'; panGoal = panGoal > .5 ? 0 : 1; ctx.audio?.play('tap'); ctx.haptic?.('tick'); return; }
      if (isTrim(sel)) { const n = edgeAt(x, y); if (n) { begin(n.e, n.t, x, y); return; } } press = { x, y, at: now }; turn.down(x, now); return;
    }
    if (type === 'move') {
      if (hold) { carry(x, y); return; } if (lay) { lay.x = x; lay.y = y; if (!lay.moved && Math.hypot(x - cx, y - cy) > 5) { lay.moved = true; arms(true); } return; } if (mode === 'tip' || !press) return;
      if (!mode && Math.hypot(x - press.x, y - press.y) > LAY.axis) { mode = Math.abs(y - press.y) > Math.abs(x - press.x) * 1.2 ? 'pan' : 'turn'; }
      if (mode === 'turn') turn.move(x, now); else if (mode === 'pan') { panGoal = clamp(panGoal - (y - cy) / (ctx.stage.h * .5)); } cx = x; cy = y; return;
    }
    if (hold) drop(x, y); else if (lay) release(); else if (press) { if (mode === 'turn') turn.up(now); else { turn.reset(); if (!mode && sel && !isTrim(sel)) { const q = pinAt(x, y); if (q) place(q); } } } press = null; mode = null;
  }
  function update(dt, now) {
    clock = now; trail.clear(); if (t0 < 0) t0 = now; timers.update(now); tutor.update(now); if (pulled?.trim && !lay && now - pulled.at > LAY.reach.stop) { const n = edgeAt(pulled.x, pulled.y - 10, LAY.reach.r); if (n) take(n.e, n.t); } talk.update(now); joy.update(now); guard.update(now); if (waking) dawning(dt); turn.update(dt); rustle.update(dt); const twist = turn.rate * dt; edges.sample(twist);
    if (lay && lay.moved) { const { kind } = lay; follow(lay, dt); if (now - peek > (joy.guess ? LAY.eager : LAY.peek)) { peek = now; joy.check(order, 'held', kind); } if (lay) { edges.point(lay.e, lay.t, P); look(P, .4); } }
    if (ride) { const l = ride; l.k = Math.min(1, l.k + dt / (bot ? LAY.quick * pace : LAY.ride)); const full = l.e.closed ? 1 : 0, back = l.b < l.a; if (full) { const was = l.vis; l.vis = l.t = lerp(l.b, l.t0 + (back ? -1 : 1), smooth(0, 1, l.k)); l.spd = 1; l.sum += Math.abs(l.vis - was) * l.e.length; beat(l); put(l); if (l.k >= 1) shut(l); } else { const s = smooth(0, 1, l.k); l.t0 = lerp(l.a, back ? 1 : 0, s); l.vis = l.t = lerp(l.b, back ? 0 : 1, s); put(l); if (l.k >= 1) { ride = null; commit(l); ctx.audio?.play('perfect', { gain: .7 }); } } }
    if (press && !mode && !isTrim(sel) && now - press.at > LAY.hold) { const q = pinAt(press.x, press.y); press = null; if (q) { turn.reset(); hold = { id: addAt(q), fresh: true, out: false }; pop(hold.id, 1.14, .25); } }
    for (let i = pops.length - 1; i >= 0; i--) { const p = pops[i]; p.t = Math.min(1, p.t + dt / LAY.pop); const u = p.t - 1, k = 1 + 2.7 * u * u * u + 1.7 * u * u; g().setDecor(p.id, { scale: lerp(p.a, p.b, k) }); if (p.t >= 1) pops.splice(i, 1); }
    if (lookTill > 0) { lookTill -= dt; if (lookTill <= 0) ctx.heroine.look(null); }
    // Камера между лифом и подолом: ведётся вертикальным свайпом или латунной точкой внизу.
    if (Math.abs(pan - panGoal) > .0015) { if (pan < .01) low = lowView(ctx, edges, chipsTop() - LAY.clear); pan = damp(pan, panGoal, 7, dt); const k = pan, a = top, b = low; ctx.stage.rig.free(cp.set(0, lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k)), ca.set(0, lerp(a.at[1], b.at[1], k), 0), lerp(a.fov, b.fov, k), .12); }
    const trims = isTrim(sel), hot = lay ? lay.e.id : ride ? ride.e.id : null; edges.draw(dt, now, trims && !hold && !show, hot, aim ? LAY.glow[0] + LAY.glow[1] * Math.sin(now * 5) : 0, !bot && ctx.learn?.need?.('edge') ? soleEdge() : null); if (show) t0 = now;
    // Латунная точка: внизу — «вниз», наверху — «вверх». Меняет место погасшей, пока камера едет.
    const born = clamp((now - t0 - .9) / .4), up = panGoal > .5; if (tip.a < .03) tip.up = up; tip.a = damp(tip.a, born > .5 && (tools.chips || up) && !lay && !hold && tip.up === up && Math.abs(pan - panGoal) < .12 ? 1 : 0, 16, dt); tip.on = tip.a > .5;
    { const r = ctx.stage.ray(ctx.stage.w * .5, tip.up ? tip.top : trayTop() - LAY.tip[0]).ray; tip.pos.copy(r.origin).addScaledVector(r.direction, Math.max(.6, (1.2 - r.origin.z) / r.direction.z)); }
    tip.dim = damp(tip.dim, aim ? LAY.hush : 1, 9, dt); points.set(0, tip.pos, born * .8, aim ? 0 : .5, .95 * tip.a * tip.dim, aim ? 0 : tip.up ? 1 : 2); { const q = aim && !trims && spot.at ? pinAt(...spot.at) : null; if (q) spot.pos.copy(q.pos).addScaledVector(q.normal, .01); spot.a = damp(spot.a, q ? 1 : 0, 12, dt); points.set(1, spot.pos, .4 + .75 * spot.a, 2, spot.a, 0); } points.flush(now);     // место для банта: латунная точка на лифе
  }
  /** Переделка сшита: волна цвета уже идёт или начинаем её сами. then — когда она дошла до подола. */
  function wake(then) {
    const raw = (name) => { /* первый с этим именем — сама деталь, второй — прежняя ткань, что под ней гаснет */ let m = null; g().group.traverse((o) => { if (!m && o.name === 'garment:' + name) m = o; }); return () => m?.material?.userData?.u?.raw ?? 0; }; if (raw('skirt')() < .5) { g().setState('pinned', { dur: 0 }); g().setState('sewn', { dur: WAKE.dur }); }
    ctx.heroine.face('wow', .15); ctx.audio?.play('wake'); g().at('neck', 0, S3); const y0 = S3.pos.y + .1; g().at('hem', 0, S3); waking = { bodice: raw('bodice'), skirt: raw('skirt'), y0, y1: S3.pos.y, t: 0, n: 0, then };
  }
  /** Искры идут вместе со светом; дошёл до подола — «оно проснулось». */
  function dawning(dt) {
    const w = waking, s = w.skirt(), k = s < 1 ? lerp(WAKE.waist, 1, 1 - s) : WAKE.waist * (1 - w.bodice()); w.t += dt;
    for (; w.n < WAKE.dots && w.n < k * WAKE.dots; w.n++) { const q = w.n / (WAKE.dots - 1); P.set((w.n % 2 ? 1 : -1) * lerp(.10, .30, q), lerp(w.y0, w.y1, q), .20); ctx.stage.fx.sparkle(P, { n: 5, size: .9, spread: .06 }); }
    if (s > WAKE.low && w.t < WAKE.max) return; waking = null; ctx.heroine.face('joy', .3); talk.say('fresh', null, 'fresh', WAKE.hold); timers.after(WAKE.rest, () => { if (!joy.lost) joy.rest(.6); }); w.then();
  }
  /** Показ строчки через lead секунд: слово о шве, камера вдоль талии, рабочий кадр. word — 0 | 1 | 2. */
  function seam(lead, word) {
    const D = SEAM, a = lead + D.wait + D.go, b = a + D.hold; timers.after(lead + D.say[0], () => talk.say('sewn', null, WORDS[word], D.say[1])); timers.after(lead + D.wait, () => { if (show) atSeam(-1, D.go); }); timers.after(a, () => { if (show) atSeam(1, D.hold); }); timers.after(b, () => endShow(D.back));
    if (word === 2 || joy.guess) timers.after(b + D.back + D.joy, () => { if (!joy.lost && !lay && !hold) joy.rest(.6); });
  }
  /** Свободное место на платье под палец: следующая вещь не ляжет на прежнюю. Мест не осталось — null: не зовём никуда. */
  function freeSpot() {
    const yOf = (id) => { g().at(id, 0, S3); return ctx.stage.project(S3.pos, S).y; }, W = ctx.stage.w / 2, H = pan < .5 ? (yOf('neck') + yOf('waist')) / 2 : ctx.stage.h * LAY.mid, busy = (x, y) => g().pickDecor(ctx.stage.ray(x, y)), t = ctx.stage.project(tip.pos, {}), floor = chipsTop() - 20, k = ctx.stage.h / 844;
    for (const [dx, dy] of LAY.spots) { const x = W + dx * k, y = H + dy * k, r = LAY.room * k; if (y > floor || Math.hypot(t.x - x, t.y - y) < LAY.tip[2] + 6 || !pinAt(x, y) || !pinAt(x - r * .7, y) || !pinAt(x + r * .7, y) || busy(x, y) || busy(x - r, y) || busy(x + r, y) || busy(x, y - r) || busy(x, y + r)) continue; return [x, y]; } return null;
  }
  /** Открыт ярлык, и в руке то, что ему подходит, — светятся края под эту ленту или место на платье. Подходящее советует ядро; полку к нему подводит сам лоток. */
  function glow() { aim = !!asked && !joy.done(order, asked) && ctx.core.advice(g().dress, order, asked, 'decor', open()).now.includes(sel); if (aim) spot.at = isTrim(sel) ? null : freeSpot(); }
  /** Что в руке на входе: первая открытая вещь, которая сама ни одного пожелания не исполняет. Решает игрок; подсказка — тап по медали. */
  function first() { const o = open(); return (goods().map(item).find((x) => o.has(x.id) && !order.wishes.some((w) => x.tags.includes(w))) || TRIMS[0]).id; }

  // ── уроки ──
  const cell = (id, grow) => spotOf(ctx, `.cell[data-id="${id}"]`, grow), from = (id) => { const b = cell(id); return b && [b.x + b.w / 2, b.y + b.h * .45]; }, seen = (id) => { const b = cell(id); return !!b && b.x > 0 && b.x + b.w < ctx.stage.w; };
  /** Цвет, который вещь получит на этом платье. */
  const toneOf = (id) => { const it = item(id), trim = isTrim(id); return (trim ? it.color : it.tint) ? visibleOn(paletteFor(g().dress, trim ? it : null), byId(FABRICS, g().dress.fabric.bodice) || FABRICS[0]) : null; };
  /** Полупрозрачность — смешиванием готового цвета: программа материала прежняя, собирать нечего. */
  const veil = (m, on) => { const q = m?.material; if (!q || q.transparent) return; q.blending = on ? THREE.CustomBlending : THREE.NormalBlending; if (on) { q.blendSrc = THREE.ConstantAlphaFactor; q.blendDst = THREE.OneMinusConstantAlphaFactor; q.blendAlpha = HINT.veil; } m.renderOrder = on ? 1 : 0; };
  /** Показанное — прочь с платья. */
  function vanish() { const q = ghost; ghost = null; if (!q) return; if (q.e) { veil(q.mesh, false); g().removeTrim(q.id); } else { pops = pops.filter((p) => p.id !== q.id); g().removeDecor(q.id); } }
  /** Кусок края лицом к нам, слева направо: номера точек. null — показать на нём нечего. */
  function front(e) {
    const at = (i) => (e.closed ? (i % SEG + SEG) % SEG : i), floor = chipsTop() - 14, gap = (i, j) => Math.hypot(e.X[at(i)] - e.X[at(j)], e.Y[at(i)] - e.Y[at(j)]), ok = (i) => { if (!e.closed && (i < 0 || i > SEG)) return false; const k = at(i); return e.F[k] > HINT.front && e.Y[k] > LAY.rise && e.Y[k] < floor && e.X[k] > 16 && e.X[k] < ctx.stage.w - 16; };
    let a = 0, len = 0; for (let i = 1; i < SEG; i++) if (e.F[i] > e.F[a]) a = i; if (!ok(a)) return null; let b = a; for (let go = true; go && len < HINT.run && b - a < SEG - 2;) { go = false; if (ok(a - 1)) { len += gap(a, a - 1); a--; go = true; } if (ok(b + 1)) { len += gap(b, b + 1); b++; go = true; } }
    if (len < HINT.least) return null; const n = Math.max(2, Math.round(len / 26)), q = Array.from({ length: n + 1 }, (_, i) => a + Math.round((b - a) * i / n)); return edges.screenX(e, a / SEG) <= edges.screenX(e, b / SEG) ? q : q.reverse();
  }
  /** Край под эту ленту: ещё пустой и видный целиком спереди; сперва вырез. */
  function shore(id) {
    const full = (e) => g().dress.trims.some((q) => q.path === e.id && Math.abs((q.t1 ?? 1) - (q.t0 || 0)) > .5), all = [...['neck', 'waist', 'hem'].map((k) => edges.get(k)), ...edges.list.slice(0, edges.count)].filter((e) => e?.id && !(NOT[id] || []).includes(e.id));
    for (const e of [...all.filter((e) => !full(e)), ...all]) { const run = front(e); if (run) return { e, run }; } return null;
  }
  /** Ленту — из лотка к краю и вдоль него: нить ложится за рукой, постоит и сматывается. */
  function ribbon(id, wish, lesson = false) {
    const to = shore(id); if (!to) return null; const { e, run } = to, a = run[0] / SEG, way = Math.sign(run.at(-1) - run[0]), line = () => run.map((i) => [edges.screenX(e, i / SEG), edges.screenY(e, i / SEG)]), put = (t) => g().setTrim(ghost.id, { t0: Math.min(a, t), t1: Math.max(a, t, Math.min(a, t) + .0005) });
    let share = 1, on = 9; return {                    // on — доля пути, с которой ложится лента
      id: lesson ? 'edge' : 'lay', key: id + '@' + e.id, soft: !lesson, hand: 'drag', text: SAYS[e.id] || SAYS.edge, sole: e.id, avoid: () => shelfOf(ctx), time: { move: HINT.move }, carry: swatch.make(id), till: () => share, light: () => [cell(id, 2), { path: line(), r: 34 }].filter((q) => q),
      path() {
        const c = from(id), q = line(), [[ax, ay], [bx, by]] = q, l = Math.hypot(bx - ax, by - ay) || 1, [back, side, up] = HINT.hook; if (!c) return null; const all = [c, [ax - side, ay + up], [ax - (bx - ax) / l * back, ay - (by - ay) / l * back], ...q], way = all.map(([x, y], i) => (i ? Math.hypot(x - all[i - 1][0], y - all[i - 1][1]) : 0));
        share = way.slice(0, 4).reduce((s, v) => s + v, 0) / way.reduce((s, v) => s + v, 0); return all;      // золотая нить — до края; дальше за рукой ложится сама лента
      },
      live(k, phase, x, y) {
        if (phase === 'grab') on = 9; trail.note(k, phase, x, y, { ripe: true, id, e, a, on, t: ghost?.t }); if (phase === 'stop' || phase === 'out' && !k) return vanish(); if (lesson && phase === 'in' && sel !== id) pick(id);      // лента урока в руке сразу: палец может лечь на край раньше, чем рука дойдёт
        if (phase === 'move' && !ghost) { if (k < .4 || edges.nearest(e, x, y, a, true).d > 10) return; on = k; ghost = { e, t: a, id: g().addTrim({ kind: id, path: e.id, t0: a, t1: a + .0005, color: toneOf(id) }), mesh: null }; return; } if (!ghost) return;
        if (!ghost.mesh) { ghost.mesh = g().group.children.findLast((m) => m.name === 'trim:' + id); if (!g().dress.trims.some((q) => q.kind === id && q.id !== ghost.id)) veil(ghost.mesh, true); }      // такая уже лежит — материал у них общий, её не трогаем
        if (phase === 'move') { let d = edges.nearest(e, x, y, ghost.t, true).t - ghost.t; if (e.closed) d -= Math.round(d); if (d * way > 0) ghost.t += d; put(ghost.t); edges.point(e, ghost.t, P); look(P, .4); if (k === 1 && wish) nod(ctx, wish); } else if (phase === 'out') put(lerp(a, ghost.t, k));
      },
    };
  }
  /** Украшение — на свободное место. Урок: оно уже в руке, тронуть лиф. Подсказка: вынести из лотка. */
  function brooch(id, wish, lesson = false) {
    const at = freeSpot(); if (!at) return null; return {
      id: lesson ? 'pin' : 'put', key: id, soft: !lesson, hand: lesson ? 'tap' : 'drag', text: SAYS.pin, time: { let: HINT.stay, ...(!lesson && { move: HINT.carry }) }, ...(lesson && { times: HINT.pin, end() { waived = true; } }),
      carry: lesson ? null : swatch.make(id), path: () => { if (lesson) return [at]; const c = from(id); return c && lifted(c, at); }, light: () => [cell(id, 2), bodySpot(ctx, 1.0, 1.4, .19)].filter((q) => q),
      live(k, phase, x, y) {
        trail.note(k, phase, x, y, { ripe: !lesson || !!ghost, id, on: 9 }); if (phase === 'stop' || phase === 'out' && !k) return vanish(); if (lesson && phase === 'in') { begged = true; if (sel !== id) pick(id); }
        if (phase === 'move' && !ghost && (lesson || k > .97)) { const q = pinAt(...at); if (!q) return; ghost = { id: g().addDecor({ kind: id, part: q.part, u: q.u, v: q.v, scale: .25, rot: 0, color: toneOf(id) }) }; pops.push({ id: ghost.id, t: 0, a: .25, b: 1 }); if (wish) nod(ctx, wish); }
        if (phase === 'out' && ghost) { pops = pops.filter((p) => p.id !== ghost.id); g().setDecor(ghost.id, { scale: Math.max(.05, k) }); }
      },
    };
  }
  /** Пока ленте учат, ярок только край, по которому поведут; камера ещё едет — ни один. Игрок взял ленту, которой там не место, — видны все. */
  const soleEdge = () => { if (!ready || !plan) return '-'; const e = plan.id === 'edge' && edges.get(plan.sole); return e && e.fit ? e.id : null; };
  /** Чему учить или что подсказать — в порядке пользы: лента, неисполненное пожелание, «приколи». null — всё сделано. */
  function compose(need) {
    const d = g().dress, o = open(), has = (id) => o.has(id) && seen(id), left = order.wishes.filter((w) => HOW[w]?.steps.includes('decor') && !joy.done(order, w)), asks = left.filter((w) => !sealed(d, w)).map((w) => [w, ctx.core.advice(d, order, w, 'decor', o).now.filter(seen)]);
    if (need('edge')) { const [w, l] = asks.find(([, l]) => l.some(isTrim)) || [null, goods().filter(has)], id = l.find(isTrim), q = id && ribbon(id, w, true); if (q) return q; }
    for (const [w, l] of asks) for (const id of l) { const q = isTrim(id) ? ribbon(id, w) : brooch(id, w); if (q) return q; } if (left.length) return onMedal(ctx, left[0]);
    if (need('pin') && !waived && d.trims.length) { const id = goods().find((x) => !isTrim(x) && has(x)); return id ? brooch(id, null, true) : null; } return null;
  }
  /** Что показать сейчас. undefined — игрок занят делом или камера едет. План меняется вместе с платьем, медалями, лотком и камерой — но не посреди показа: он сам меняет платье. */
  function lesson(still) {
    if (!done || !ready || show || waking) return null; if (lay || ride || hold || press || pulled || turn.on || turn.facing < .95 || Math.abs(pan - panGoal) > .02) return undefined; if (asked) return null; const need = (id) => ctx.learn?.need?.(id), d = g().dress;
    const key = ghost ? stamp : [need('edge'), need('pin'), waived, pan > .5, goods().find(seen), d.decor.length, ...d.trims.map((q) => q.kind + q.path), ...order.wishes.map((w) => +joy.done(order, w) + 2 * sealed(d, w))].join(); if (stamp !== key) { stamp = key; plan = compose(need); }
    if (plan) return plan.id === 'pin' && !begged && still < TUTOR.still ? null : plan; return need('next') && still < NEXT_WAIT ? null : onSeal(ctx);
  }
  const tutor = createTutor(ctx, lesson);
  return {
    edges, points, get laying() { return !!lay; },
    enter(p) {
      const r = ++run; order = p.order; undo = []; pops = []; lay = ride = hold = press = pulled = last = waking = null; mode = null; asked = null; aim = bot = false; guard.reset(); pan = panGoal = 0; t0 = -1; acted = busyArms = ready = begged = waived = false; plan = ghost = null; stamp = ''; tools = ctx.core.tools?.(ctx.save, order) || { chips: true }; lookTill = 0; timers.clear(); tutor.begin(); turn.reset(); joy.begin(order); talk.begin(order);
      // Сшито: сперва вся она в новом платье и реплика, камера тем временем подъезжает к лифу. Работать можно с первого кадра.
      const { stage: st, heroine: h } = ctx, word = ctx.core.handsGrade?.('seam', p.dress.craft?.seam ?? 0)?.word ?? 1, old = !!g().dress.old; st.setScene('atelier', { dur: 0 }); top = topView(ctx); tip.a = 0; tip.up = false; tip.top = STRIP + notchOf(ctx) + LAY.tip[1]; st.rig.shot('full', { dur: 0 }); h.play('look', { fade: 0 }); h.face(word === 2 ? 'joy' : 'smile', 0); h.look(null); show = old || !talk.said('sewn');
      if (old) wake(() => seam(WAKE.lead, word)); else if (show) seam(0, word); else toWork(LAY.come);
      edges.refresh(); edges.sample(0); (st.air || st.scene).add(edges.mesh); points.show();
      ctx.ui.coins(ctx.save.coins); pick(first()); ctx.ui.next({ enabled: true, icon: 'check', onTap: () => { tutor.done('next'); if (!guard.stop(order)) finish({}); } });
      return new Promise((q) => { done = q; });
    },
    pointer, update,
    /** Открыт ярлык пожелания. В руку ничего не кладём — выбирает игрок; взял подходящее — светится, куда его. null — свечение гаснет. */
    wish(id) { asked = id && order ? id : null; if (asked) endShow(); if (!lay && !hold) glow(); else if (!asked) aim = false; },
    /** Бот: отделка и декор образца, каждый край обегается сам; камера идёт к тому, что кладёт. */
    async auto() {
      tutor.stop(true); const r = run, ok = () => r === run, want = ctx.core.sampleDress(order), lead = show ? 1.6 : .3, end = .7; bot = true; pace = Math.min(1, (LAY.bot - lead - end) / Math.max(.1, want.trims.length * (LAY.quick + .1) + want.decor.length * .3)); await timers.wait(lead); if (!ok()) return; endShow();
      for (const t of want.trims) { const e = edges.get(t.path); if (!ok()) return; if (!e) continue; choose(t.kind); if (t.color) { color = t.color; picked = true; } panGoal = /^(hem|over|tier)/.test(t.path) ? 1 : 0; begin(e, 0, 0, 0); release(); await timers.wait((LAY.quick + .1) * pace); }
      for (const d of want.decor) { if (!ok()) return; choose(d.kind); if (d.color) { color = d.color; picked = true; } panGoal = 0; g().at('waist', 0, S3); place({ part: d.part, u: d.u, v: d.v, pos: S3.pos }); await timers.wait(.3 * pace); }
      await timers.wait(end); if (ok()) finish({});
    },
    leave() { run++; done = null; show = false; tutor.stop(); trail.clear(); swatch.off(); ctx.ui.tag?.(null); asked = null; aim = false; joy.end(); guard.reset(); if (lay) unlay(lay); lay = ride = hold = press = pulled = waking = null; undo = []; for (const p of pops) g().setDecor(p.id, { scale: p.b > .6 ? 1 : p.b }); pops = []; timers.clear(); talk.hush(); edges.mesh.removeFromParent(); points.hide(); turn.stop(); rustle.stop(); ctx.heroine?.look(null); ctx.ui.tray(null); ctx.ui.chips(null); ctx.ui.next(null); ctx.ui.coins(null); },
  };
}
const S3 = { pos: new THREE.Vector3(), normal: new THREE.Vector3(), tangent: new THREE.Vector3() };
