// steps/cut.js — раскрой: палец ведёт ножницы по меловой линии, разрез раскрывается, обрезок закручивается и соскальзывает, деталь улетает в стопку.
// Правила (куда едут лезвия, точность) — craft.js. Здесь стол, ткань с настоящим краем, мел, ножницы и порядок событий.
// Оценка видна по ходу: за ровным ходом мел становится золотом, где промахнулись — остаётся ярким, а край идёт зубцами и лохматится. Детали готовы — итог (ui.verdict), на столе худшая из них, кривые места подсвечены;
// просят переделать — смахиваем и кроим заново только её.
// enter() → Promise<{ acc: 0..1, line: [32] }>. Координаты стола: x вправо, y вверх по экрану (мир: x, −z).
import * as THREE from 'three';
import { FEEL, contour, cutNew, cutStep, cutWorst, gripDown, gripMove, gripUp, handsBot, handTrace, segAt, stray, grip, TEMPO } from '../craft.js';
import { FAMILIES, FABRICS, byId } from '../data.js';
import { createOffcut, offcutSample, reach } from './offcut.js';
import { ClothMesh, fillRegion, inPoly, relief, makeScissors, SCISSORS, chalkMaterial, inkFor, haloFor, lum, ribbon, tex, spot, plate, roundRect, propsReady, makeTape, makeChalk, makePincushion, makeSpool, PIN, pinShaft, pinHead, verdict, TOUCH } from './handkit.js';
import { clamp, lerp, smooth, damp, ease, log, mulberry32, TAU } from '../util.js';

/** Числа вида. Метры, секунды, радианы; px — экранные. */
const LOOK = {
  hand: 2,                 // деталей режем руками, остальные — монтаж
  lift: 56,                // px: светлый круг ниже лезвий: за это место удобно взяться, палец их не закрывает
  view: { w: .60, h: 1.28, tilt: .16, fov: 30 }, // видимая ширина и высота стола, наклон камеры от отвеса
  lay: { w: .43, h: .60, max: 1.1, cy: .085 },   // куда ложится деталь: предел ширины и высоты, предел увеличения, центр
  sheet: { x: .277, top: .78, bottom: .175 },    // полотно: полуширина, верх, запас ниже детали
  cloth: { y: .0026, thick: .0016, wave: .0098, calm: .22 }, // высота над столом, толщина, волна, доля волны внутри детали
  band: [0, .0012, .0034, .0072, .0125, .0190, .0270, .0360], // ряды кромки детали внутрь от разреза
  ridge: { flat: .0070, soft: .0118, from: .017, h0: .0061, h1: .0026 }, // гребень ткани над нижним лезвием: плоская вершина, спад, высота у винта и у кончика
  tooth: { step: .0125, amp: .0042 },            // зубчики неровного реза: от вершины до впадины, размах
  chalk: { w: .0023, side: .0062 },              // полуширина черты и поле, где она может раздуться
  blade: { max: .52, min: .06, idle: .34, hop: .0125 }, // раствор ножниц, рад; hop — на раскрытии прыгают вперёд, на смыкании стоят, м
  pop: .058,               // м: готовая деталь приподнимается, обрезок уходит под ней
  intro: .55, slide: .70, fly: .56, gap: .20,    // край полотна, волна и его уход — EDGE в offcut.js
  nest: { max: 9, scale: .52, h: .90, cy: .10, step: .034, time: 1.5, in: .30, cut: [.24, .80], go: .84, fly: .32, off: .92 }, // монтаж: остальные детали одним листом
  fine: { grow: .085, drop: .010, chime: 5 },    // ровный край золотится: за сколько м ровного хода полностью и за сколько гаснет на кривом; нота и искра — на каждом пятом ровном щелчке
  fray: { max: 150, step: .0052, from: .30, len: [.0055, .0135], r: .050 }, // нитки на кривом крае: сколько, через сколько м, с какой кривизны, длина, толщина в долях длины
  judge: .50, sweep: .40, fresh: .14, swap: .12, // с: от последнего щелчка до итога; прежняя деталь съезжает; новый отрез — следом; худшая деталь поднимается из стопки навстречу последней
  hot: { show: 1.1, cut: -.62, part: .34, from: .16, wide: .012 }, // подсветка кривых мест: яркость на итоге и на новом отрезе; самая кривая доля контура; но не ровнее from; на сколько шире самого места, м
  auto: 5.0,                                     // с: бот укладывается в это время вместе с переходами
};
export function createCut(ctx) {
  const G = new THREE.Group(); G.name = 'cut'; const own = makeActors(ctx.M), inp = { down: false }, hit = new THREE.Vector3(), v = new THREE.Vector3(), scr = { x: 0, y: 0 };
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LOOK.cloth.y), rnd = mulberry32(5), ringAt = { x: 0, y: 0 };
  let S = null;                                   // состояние одного захода: детали, фаза, время, счёт
  ctx.stage?.warmers?.push(() => own.sample()); void propsReady(PROPS);

  /** Точка экрана → стол. */
  const table = (x, y, out) => { const r = ctx.stage.ray(x, y).ray.intersectPlane(plane, hit); if (r) { out.x = hit.x; out.y = -hit.z; } return !!r; };
  const later = (t, fn) => S.queue.push({ t: S.t + t, fn });

  /** Раскладка i-й ручной детали на новом листе; у каждой попытки свой отрез. */
  function make(i, n = S.tries) { const h = S.hand[i], P = buildPanel(h.p, h.id, ctx.M, i + 1 + n * 10, own.under); P.group.visible = false; return P; }
  function place(P, k) { S.k = k; S.P = P; S.st = P.st; S.snips = S.run = 0; own.ringInk(P.ink); G.add(P.group); P.group.visible = true; }

  async function enter({ dress, tutorial } = {}) {
    const { stage, M, garment } = ctx; leave(true); const my = S = { t: 0, phase: 'load', k: 0, P: null, old: null, st: null, nest: null, queue: [], panels: [], bot: false, warp: 1, tutorial: !!tutorial, resolve: null, snips: 0, idle: 0, touched: false, finger: null, pile: 0, heat: 0, load: 0, loop: null, hand: [], order: [], turn: 0, worst: 0, spare: null, swap: false, after: null, run: 0, tries: 0, skip: null, tc: 0, silk: null, sl: { x: 0, y: 0, vx: 0, vy: 0 } };
    inp.down = false; stage.root.visible = false; await Promise.all([stage.setScene('table', { dur: 0 }), propsReady(PROPS)]); if (S !== my) return { acc: 0 };
    stage.root.visible = false; frame(0); stage.scene.add(G); G.add(own.group); own.reset(); document.addEventListener('visibilitychange', drop); addEventListener('blur', drop);
    const all = garment.patterns(), hand = all.slice(0, LOOK.hand), id = (p) => dress?.fabric?.[p.part] || dress?.fabric?.[{ front: 'bodice', back: 'bodice', sleeve: 'sleeve', over: 'over' }[p.id] || 'skirt'] || dress?.fabric?.skirt || 'satin_rose';
    const rest = all.flatMap((p, i) => Array.from({ length: Math.max(0, (p.copies || 1) - (i < LOOK.hand ? 1 : 0)) }, () => ({ p, id: id(p) })));
    const t0 = performance.now(); S.hand = hand.map((p) => ({ p, id: id(p) })); S.panels = hand.map((_, i) => make(i)); S.order = hand.map((_, i) => i); S.nest = rest.length ? buildNest(rest, M, own) : null; S.load = performance.now() - t0;
    place(S.panels[0], 0); S.phase = 'in'; S.t0 = S.t; S.panels[0].draw = 0; ctx.audio?.play('whoosh', { gain: .5 }); S.loop = ctx.audio?.loop?.('scissors') || null; S.loop?.set?.({ gain: 0 }); if (S.panels.some((P) => P.touch.silk)) { S.silk = ctx.audio?.loop?.('rustle') || null; S.silk?.set?.({ gain: 0 }); }
    return new Promise((r) => { S.resolve = r; });
  }
  /** Вкладку свернули или окно потеряло фокус: отпускания может не быть — отпускаем сами. */
  function drop() { inp.down = false; if (S) { S.finger = null; gripUp(S.st); } }
  /** Кадр над столом: одинаково крупно на любом экране. */
  function frame(dur) { const { stage } = ctx, V = LOOK.view, h = Math.max(V.h, V.w / (stage.w / stage.h)), d = h / 2 / Math.tan(V.fov * Math.PI / 360); S.px = stage.h / h; stage.rig.free(new THREE.Vector3(0, Math.cos(V.tilt) * d, Math.sin(V.tilt) * d), new THREE.Vector3(0, 0, 0), V.fov, dur); }

  function pointer(type, x, y) {
    if (!S || S.bot) return; if (type === 'up') { drop(); return; } S.finger = S.finger || { x, y }; S.finger.x = x; S.finger.y = y;
    // взяться можно где угодно: за ножницы, за кружок, за линию впереди — что имел в виду палец, решает gripMove
    const q = scr, st = S.st; if (S.phase === 'in' && type === 'down') start(); if (S.phase !== 'cut' || !table(x, y, q)) return;
    if (inp.down) { gripMove(st, q.x, q.y); return; } if (!S.touched) { S.touched = true; ctx.ui?.hint?.(null); } ctx.haptic?.('tick'); S.heat = 1; gripDown(st, q.x, q.y, 1 / S.px); inp.down = true;
  }
  function start() { S.phase = 'cut'; S.P.draw = 1; S.idle = S.t; }

  function update(dt) {
    if (!S || S.phase === 'load') return; const t0 = performance.now(); if (S.bot && !S.paced) pace(); let left = Math.min(dt, .05) * S.warp; while (left > 1e-5 && S) { const h = Math.min(left, 1 / 40); left -= h; tick(h); }
    if (!S) return; S.P?.sync(); S.old?.sync(); api.perf = { рез: +(performance.now() - t0).toFixed(2), сборка: +S.load.toFixed(0) };
  }
  function tick(h) {
    S.t += h; for (let i = 0; i < S.queue.length; i++) if (S.t >= S.queue[i].t) { const q = S.queue.splice(i--, 1)[0]; q.fn(); if (!S) return; }
    const { P, st, bot } = S; let heat = 0;
    if (S.phase === 'in') { const e = clamp((S.t - S.t0) / LOOK.intro); P.draw = Math.max(P.draw, smooth(.1, 1, e)); own.arrive(st, e); if (e >= 1 || bot) { start(); if (S.finger) pointer('down', S.finger.x, S.finger.y); } }
    if (S.phase === 'cut') {
      const a0 = st.a; cutStep(st, bot ? handsBot('good', st, h) : inp.down ? st.hand : inp, h); heat = S.heat = damp(S.heat, st.v > .01 ? 1 : 0, 9, h); if (st.a > a0) S.idle = S.t;
      if (st.snips > S.snips) { S.snips = st.snips; snip(st); } own.follow(st, h, S.t, inp.down || bot || st.v > .02);
    } else if (S.phase !== 'in') own.away(h);
    glide(P, st, h);
    P?.update(h, st, S.t, heat); S.old?.update(h, S.old.st, S.t, 0); if (S.phase === 'nest') S.nest.update(S.t - S.tn, h, nestOn); own.step(h, S.t); if (!S) return;
    if (S.phase === 'cut' || S.phase === 'in') finger(); else own.ring(0, 0, 0, 0); const live = S.phase === 'cut', q = st ? st.v / FEEL.cut.vmax : 0, tc = P?.touch; S.loop?.set?.({ gain: live ? .5 * heat * clamp(q * 1.6) * (st.F.bite ? .5 + 1.1 * grip(st.ph) : 1) * tc.gain : 0, rate: (.85 + .4 * q) * (live ? tc.rate : 1) }); S.silk?.set?.({ gain: live && tc.silk ? tc.silk * clamp(q * .5 + Math.abs(st.own) * 110 + st.amp * .3) * heat : 0, rate: .9 + .35 * q });
    if (S.phase === 'cut' && st.done) closed();
    if (S.tutorial && S.phase === 'cut' && !S.touched && !S.hinted) { S.hinted = true; ctx.stage.project(v.set(st.x, LOOK.cloth.y, -st.y), scr); ctx.ui?.hint?.({ kind: 'drag', from: { x: scr.x, y: scr.y + LOOK.lift }, to: { x: scr.x + 8, y: scr.y + LOOK.lift - 140 } }); }
  }
  /** Полотно едет по столу: атлас проскальзывает за лезвиями и качается, бархат тянется к убежавшему пальцу. Только вид: линия, палец и точность остаются в координатах ткани. */
  function glide(P, st, h) {
    const o = S.sl, g = P?.touch.glide, u = P?.touch.haul, on = S.phase === 'cut'; let tx = 0, ty = 0, k = 70, c = 15;
    if (on && g) { const s = st.v * g.s, w = st.own * g.out; tx = Math.cos(st.ang) * s + st.nx * w; ty = Math.sin(st.ang) * s + st.ny * w; k = g.k; c = g.c; }
    else if (on && u) { if (inp.down || S.bot) { const i = segAt(st.C, st.aim), dx = st.C.x[i] - st.x, dy = st.C.y[i] - st.y, l = Math.hypot(dx, dy) || 1, m = Math.min(u.max, l * u.k) / l; tx = dx * m; ty = dy * m; } k = u.s; c = u.c; }
    o.vx += ((tx - o.x) * k - o.vx * c) * h; o.vy += ((ty - o.y) * k - o.vy * c) * h; o.x += o.vx * h; o.y += o.vy * h; own.float(o.x, o.y); P?.shift(o.x, o.y);
  }
  /** Меловой кружок там, где ждём палец: дышит, пока не коснулись. */
  function finger() { const { st } = S; ctx.stage.project(v.set(st.x, LOOK.cloth.y, -st.y), scr); if (table(scr.x, scr.y + LOOK.lift, ringAt)) own.ring(ringAt.x, ringAt.y, S.t, S.phase === 'cut' && !inp.down && !S.bot && st.v < .02 ? smooth(.0, .35, S.t - S.idle) : 0); }
  /** Одно смыкание лезвий: щелчок, вибрация, крошечный толчок, ниточки. Ровная серия звенит и искрит, кривой щелчок глуше и сыплет пухом. */
  function snip(st) {
    const T = S.P.touch, q = st.v / FEEL.cut.vmax, bad = smooth(0, 1, stray(FEEL.cut, st.off)), N = LOOK.fine.chime; ctx.audio?.play('snip', { gain: lerp(.55, 1, q) * (1 - .15 * bad) * T.gain, rate: lerp(.92, 1.08, q) * (S.snips & 1 ? 1.03 : .97) * (1 - .15 * bad) * T.rate }); if (!S.bot) ctx.haptic?.(T.buzz); ctx.stage.rig.nudge(T.crack ? .22 : .10); S.P.kick(st, S.t); own.lint(st, S.P.color, rnd, T.dust ? T.dust + (bad > .3 ? 3 : 0) : 0);
    if (T.crack) ctx.audio?.play('pop', { gain: .5, rate: .62 }); if (T.spray) { own.spray(st, S.P.fab, rnd, Math.round(T.spray * lerp(.5, 1.2, q))); if (!S.bot) ctx.stage.fx?.sparkle?.(v.set(st.x, LOOK.cloth.y + .012, -st.y), { n: 5, color: '#fff6df', size: .85, spread: .030, speed: .55, life: .38 }); ctx.audio?.play('pin', { gain: lerp(.35, .8, q), rate: lerp(1.25, 1.7, rnd()) }); }
    S.run = bad < .06 ? S.run + 1 : 0; if (S.run && S.run % N === 0) { ctx.audio?.play('perfect', { n: S.run / N - 1, gain: .40 }); if (!S.bot) ctx.stage.fx?.sparkle?.(v.set(st.x, LOOK.cloth.y + .008, -st.y), { n: 6, color: '#ffc85a', size: .75, spread: .030, speed: .26, life: .6 }); }
  }
  /** Контур замкнулся: щелчок, вспышка кромки, обрезок соскальзывает, деталь — в стопку, следом новый лист. */
  function closed() {
    const P = S.P, st = S.st, k = S.k, t1 = LOOK.slide + .16, more = S.turn + 1 < S.order.length; S.phase = 'out'; S.tc = S.t; inp.down = false; ctx.audio?.play('snip', { rate: .8 }); ctx.audio?.play(st.acc > .9 ? 'perfect' : 'pop', { n: k * 2 }); ctx.haptic?.('big'); ctx.stage.rig.nudge(.35);
    log('event', 'cut.piece', P.id + ' acc=' + st.acc.toFixed(2)); own.leave(); P.free(S.t, st.acc);
    later(.10, () => { ctx.audio?.play('fall'); P.slide(S.t); }); if (more) { later(t1, () => stow(P)); later(t1 + LOOK.gap - .10, () => { S.old = P; bring(S.order[++S.turn]); }); } else if (S.bot) pack(); else later(LOOK.judge, judge);
  }
  /** Деталь улетает в стопку. */
  function stow(P) { ctx.audio?.play('whoosh', { gain: .8 }); P.fly(S.t, S.pile); later(LOOK.fly, () => { P.layer = land(P.fabric, P.k, 0); P.group.visible = false; if (S.old === P) S.old = null; if (S.P === P) S.P = null; }); }
  /** Новый лист въезжает на стол, следом — ножницы. */
  function bring(k) { const N = S.panels[k]; place(N, k); S.phase = 'swap'; N.enter(S.t); ctx.audio?.play('whoosh', { gain: .45, rate: .8 }); later(.5, () => { S.phase = 'in'; S.t0 = S.t; own.reset(); }); }
  /** Руки закончили: последняя деталь — в стопку, остальные — монтажом. */
  function pack() { const P = S.P, t = Math.max(0, S.tc + LOOK.slide + .16 - S.t); S.phase = 'out'; later(t, () => stow(P)); if (S.nest) later(t + LOOK.gap - .10, () => { S.old = P; S.P = null; S.phase = 'nest'; S.tn = S.t; G.add(S.nest.group); S.nest.group.visible = true; ctx.audio?.play('whoosh', { gain: .5, rate: .8 }); }); else later(t + LOOK.fly + .25, finish); }
  const grade = (s) => { let q = 0, l = 0; for (const { st } of s.panels) if (st.done) { q += st.acc * st.L; l += st.L; } return { acc: l ? clamp(q / l) : 0, line: handTrace(s.panels.map((P) => P.st)) }; };
  /** Место детали w на общем следе: доли 0..1 — окну итога. */
  const span = (w) => { let at = 0, all = 0; S.panels.forEach((P, i) => { if (i < w) at += P.st.L; all += P.st.L; }); return [at / all, (at + S.panels[w].st.L) / all]; };
  /** Итог: на столе лежит худшая деталь, её кривые места подсвечены; под ней — слово и след. Она уже в стопке — поднимается обратно, последняя занимает её место. Пока итог читают, раскладываем запасной отрез: переделка начнётся без задержки. */
  async function judge() {
    const my = S, g = grade(S), P = S.P, low = (ctx.core?.handsGrade?.('cut', g.acc)?.word ?? 2) < 2, w = S.worst = low ? cutWorst(S.panels.map((q) => q.st)) : S.k; S.phase = 'verdict'; S.after = null; S.swap = false;
    if (low) { later(.95, () => { S.spare = make(w, S.tries + 1); }); if (w === S.k) P.hot(); else { S.swap = true; const Q = S.panels[w]; own.lift(Q.layer); S.pile--; stow(P); S.old = P; later(LOOK.swap, () => { S.k = w; S.P = Q; S.st = Q.st; Q.back(S.t); Q.hot(); ctx.audio?.play('whoosh', { gain: .5, rate: 1.15 }); }); later(LOOK.swap + LOOK.fly + .02, () => { S.swap = false; S.after?.(); }); } }
    const a = await verdict(ctx, 'cut', g.acc, g.line, (f) => { my.skip = f; }, P.fabric, undefined, low ? span(w) : null); if (S !== my) return; S.skip = null; const act = () => { if (a === 'redo') again(); else { S.P.cool(); pack(); } }; if (S.swap) S.after = act; else act();
  }
  /** Новый отрез: худшую деталь смахнули, на стол ложится свежая ткань. Где в прошлый раз вышло криво, мел светится. */
  function again() {
    const P = S.P, w = S.worst; log('event', 'cut.redo', P.id + ' ' + (S.tries + 1)); S.queue.length = 0; S.tries++; S.order = [w]; S.turn = 0; S.phase = 'swap'; S.old = P; S.P = null; P.sweep(S.t); ctx.audio?.play('whoosh', { gain: .8, rate: 1.1 }); ctx.audio?.play('fall', { gain: .7, rate: 1.15 }); ctx.haptic?.('tick');
    later(LOOK.sweep, () => { P.dispose(); if (S.old === P) S.old = null; }); const N = S.panels[w] = S.spare || make(w); S.spare = null; N.remind(P.st); later(LOOK.fresh, () => bring(w));
  }
  function land(fabric, k, i) { const l = own.stack(fabric, k, S.pile++); ctx.haptic?.('tick'); ctx.audio?.play('tap', { gain: .6, rate: 1 + i * .06 }); return l; }
  const nestOn = { snip(i) { ctx.audio?.play('snip', { gain: .6, rate: 1 + i * .04 }); if (!S.bot && i % 2 === 0) ctx.haptic?.('snip'); }, cut() { ctx.audio?.play('perfect', { n: 4 }); }, land(p, i) { land(p.fabric, p.k, i); }, slot: () => S.pile, end: () => finish() };
  function finish() { if (S.phase === 'done') return; const r = S.resolve; S.phase = 'done'; S.resolve = null; r?.(grade(S)); }

  function auto() { if (!S) return; S.bot = true; drop(); if (S.phase === 'verdict') { ctx.ui?.verdict?.(null); S.skip?.(); } S.touched = true; ctx.ui?.hint?.(null); }
  /** Темп бота: весь остаток шага, вместе с переходами и монтажом, — за LOOK.auto секунд. */
  function pace() { S.paced = true; const todo = S.order.slice(S.turn); let len = 0; for (const i of todo) { const { st } = S.panels[i]; len += (st.L - st.a) / (TEMPO[st.family] || 1); } S.warp = Math.max(1, (len / .37 + todo.length * 1.15 + (S.nest ? LOOK.nest.time : .4)) / LOOK.auto); }
  function leave(quiet) { if (!S) return; const s = S; S = null; inp.down = false; document.removeEventListener('visibilitychange', drop); removeEventListener('blur', drop); s.loop?.stop?.(); s.silk?.stop?.(); ctx.ui?.hint?.(null); if (s.phase === 'verdict') ctx.ui?.verdict?.(null); for (const P of [...s.panels, s.spare]) P?.dispose(); s.nest?.dispose(); own.clear(); G.clear(); G.removeFromParent(); if (!quiet) ctx.stage.root.visible = true; s.resolve?.(grade(s)); }
  const api = { enter, pointer, update, auto, leave, perf: {}, state: () => (S ? { phase: S.phase, piece: S.k, s: S.st && +S.st.s.toFixed(3), acc: S.st && +S.st.acc.toFixed(3), off: S.st && +(S.st.off * 1000).toFixed(1), v: S.st && +S.st.v.toFixed(3), snips: S.snips, down: inp.down, px: S.px } : null), get _S() { return S; } };
  return api;
}

// ───────────────────────────── деталь на полотне ─────────────────────────────

/** Начало реза — перед правым нижним углом: ножницы под большим пальцем правой руки и сразу смотрят вверх. */
function fromCorner(pts) {
  let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; } const P = area < 0 ? pts.slice().reverse() : pts, n = P.length;
  let c = 0, best = -1e9; for (let i = 0; i < n; i++) { const s = P[i][0] * .8 - P[i][1]; if (s > best) { best = s; c = i; } }
  let left = .013, i = c; for (;;) { const a = P[i], b = P[(i + n - 1) % n], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (l >= left) { const t = left / l, q = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]; return [q, ...P.slice(i), ...P.slice(0, i)]; } left -= l; i = (i + n - 1) % n; }
}

function buildPanel(p, id, M, seed, un) {
  const L = LOOK, fab = byId(FABRICS, id) || FABRICS[0], fam = FAMILIES[fab.family], group = new THREE.Group();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of p.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = Math.min(L.lay.w / (x1 - x0), L.lay.h / (y1 - y0), L.lay.max), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, map = ([x, y]) => [(x - mx) * k, (y - my) * k + L.lay.cy], C = contour(fromCorner(p.pts.map(map)), { step: .0032 }), n = C.n, st = cutNew(C, { seed, family: fab.family }), touch = (TOUCH[fab.family] || TOUCH.cotton).cut;
  const X = L.sheet.x, yb = L.lay.cy - (y1 - y0) * k / 2 - L.sheet.bottom, yt = L.sheet.top, wave = relief(seed * 3 + fab.id.length, L.cloth.wave * lerp(1.15, .7, fam.bend)), poly = { x: C.x, y: C.y, n: n - 1 };
  // волна: под выкройкой ткань разгладили рукой, к краям полотна она живее
  const h0 = (x, y) => { const cx = x / (L.lay.w * .62), cy = (y - L.lay.cy) / (L.lay.h * .66), q = smooth(.45, 1.25, Math.hypot(cx, cy)); return wave(x, y) * lerp(L.cloth.calm, 1, q); };
  const slope = (x, y) => { const e = .004; return [(h0(x + e, y) - h0(x - e, y)) / (2 * e), (h0(x, y + e) - h0(x, y - e)) / (2 * e)]; };
  const mat = M.fabric(id), U = mat.userData.u; if (U) U.raw = 0;

  /** Ткань приподнята нижним лезвием: гребень вдоль него. Высота и наклон в точке стола; у шифона ещё рябь и ход вбок (u, v). */
  const RG = L.ridge, S2 = RG.soft * RG.soft, FW = touch.flutter, fw = { x: 0, y: 0, tx: 0, ty: 1, nx: 1, ny: 0, w: 0, a: 0, h: 0, p: 0 }, lifted = (x, y, o) => { hump(x, y, o); o.u = o.v = 0; o.s = 1; if (!FW || fw.h < 1e-5) return; // рябь бежит от лезвий вперёд и в стороны и гаснет к краю пятна
    const dx = x - fw.x, dy = y - fw.y, q = 1 - (dx * dx + dy * dy) / (FW.r * FW.r); if (q <= 0) return; const f = q * q * (3 - 2 * q), s = dx * fw.tx + dy * fw.ty, z = dx * fw.nx + dy * fw.ny, p = s * FW.k - fw.p + z * 24, b = Math.sin(p), hh = fw.h * f, g = hh * FW.lit * Math.cos(p), w = (fw.w + fw.a * smooth(-.004, .055, s) * Math.sin(s * 46 - fw.p * .62)) * f;
    o.h += hh * (.5 + .5 * b); o.x += g * (FW.k * fw.tx + 24 * fw.nx); o.y += g * (FW.k * fw.ty + 24 * fw.ny); o.u = fw.nx * w; o.v = fw.ny * w; o.s = 1 - FW.shade * f * clamp(fw.h / FW.h) * (.5 - .5 * b);
  }, hump = (x, y, o) => {
    const ex = un.bx - un.ax, ey = un.by - un.ay, t = clamp(((x - un.ax) * ex + (y - un.ay) * ey) / un.l2), dx = x - un.ax - ex * t, dy = y - un.ay - ey * t, d = Math.sqrt(dx * dx + dy * dy), q = d - RG.flat; if (un.k < .01 || q > .037) { o.h = o.x = o.y = 0; return; }
    const h = un.k * touch.ridge * lerp(RG.h0, RG.h1, t) * (q > 0 ? Math.exp(-q * q / (2 * S2)) : 1), g = q > 0 ? -h * q / S2 / d : 0; o.h = h; o.x = g * dx; o.y = g * dy;
  }, B = { h: 0, x: 0, y: 0, u: 0, v: 0, s: 1 }, near2 = FW ? (FW.r + .018) ** 2 : .0128, close = (x, y) => { const dx = x - (un.ax + un.bx) / 2, dy = y - (un.ay + un.by) / 2; return dx * dx + dy * dy < near2; };
  const uvAt = (q, x, y, cm, only) => { cm.U.array[q * 2] = x / k; cm.U.array[q * 2 + 1] = -y / k; if (only) return; cm.V.array[q * 2] = clamp((x / k + (x1 - x0) / 2) / (x1 - x0)); cm.V.array[q * 2 + 1] = clamp(((L.lay.cy - y) / k + (y1 - y0) / 2) / (y1 - y0)); };
  const flat = (cm, H, Sl, q, x, y, d) => { const P = cm.P.array, m = cm.N.array, s = slope(x, y), h = h0(x, y); H[q] = h; Sl[q * 2] = s[0]; Sl[q * 2 + 1] = s[1]; P[q * 3] = x; P[q * 3 + 1] = L.cloth.y + h; P[q * 3 + 2] = -y; const l = 1 / Math.hypot(s[0], 1, s[1]); m[q * 3] = -s[0] * l; m[q * 3 + 1] = l; m[q * 3 + 2] = s[1] * l; uvAt(q, x, y, cm); cm.A.array[q * 4 + 1] = d; };
  const off = createOffcut({ C, mat, fab, seed, X, yb, yt, y0: L.cloth.y, box: { x: 0, y: L.lay.cy, rx: (x1 - x0) * k / 2, ry: (y1 - y0) * k / 2 }, h0, uvAt, lifted, near: close, ripple: !!FW }), waste = off.cm, { W, tj, sv } = off;

  // ── деталь: кромка точными рядами + середина ──
  const K = L.band.length, bw = K + 1, m = n - 1, D = reach(C, -1, L.band[K - 1] * 1.25), bv = (i, j) => (i % m) * bw + j; for (let i = 0; i < n; i++) D[i] = Math.min(1, D[i] * .8 / L.band[K - 1]);
  const inner = { x: new Float32Array(m), y: new Float32Array(m), n: m }; for (let i = 0; i < m; i++) { const d = L.band[K - 1] * D[i]; inner.x[i] = C.x[i] - C.nx[i] * d; inner.y[i] = C.y[i] - C.ny[i] * d; }
  const I = fillRegion([inner], (x, y) => inPoly(inner, x, y), .0135, seed + 9), pn = m * bw + I.n - m, pi = [], iv = (q) => (q < m ? bv(q, K) : m * bw + q - m);
  for (let i = 0; i < m; i++) for (let j = 0; j < K; j++) { const a = bv(i, j), b = bv(i + 1, j); pi.push(a, b, a + 1, b, b + 1, a + 1); } for (const q of I.idx) pi.push(iv(q));
  const piece = new ClothMesh(pn, pi, mat), pB = new Float32Array(pn), pS = new Float32Array(pn * 2), px = new Float32Array(pn), py = new Float32Array(pn);
  for (let i = 0; i < m; i++) for (let j = 0; j <= K; j++) { const d = j ? L.band[j - 1] * D[i] : 0, q = bv(i, j); px[q] = C.x[i] - C.nx[i] * d; py[q] = C.y[i] - C.ny[i] * d; flat(piece, pB, pS, q, px[q], py[q], .05); if (!j) piece.P.array[q * 3 + 1] = .0004; }
  for (let q = m; q < I.n; q++) { const o = m * bw + q - m; px[o] = I.x[q]; py[o] = I.y[q]; flat(piece, pB, pS, o, I.x[q], I.y[q], .05); }
  group.add(waste.mesh, piece.mesh, off.shade); const under = softFrame(-X, yb, X, yt); group.add(under);

  // ── мел: две половины черты, каждая живёт на своей стороне разреза ──
  const ink = inkFor(fab), IR = 5, OR = 5, chalkIn = ribbon(n, IR, C.a, chalkMaterial(ink, LOOK.chalk.w, 1, 0, .5, haloFor(fab))), chalkOut = ribbon(n, OR, C.a, chalkMaterial(ink, LOOK.chalk.w, 1, 0, .10, haloFor(fab), .035)), rim = ribbon(n, 2, C.a, rimMaterial()); rim.visible = false; rim.material.uniforms.uLen.value = C.L; piece.mesh.add(chalkIn, rim); group.add(chalkOut); const CU = chalkIn.material.uniforms; for (const k of ['uDraw', 'uHead', 'uTime', 'uIdle', 'uHot']) chalkOut.material.uniforms[k] = CU[k];
  const kIn = new THREE.BufferAttribute(new Float32Array(n * IR), 1).setUsage(THREE.DynamicDrawUsage), kOut = new THREE.BufferAttribute(new Float32Array(n * OR), 1).setUsage(THREE.DynamicDrawUsage); chalkIn.geometry.setAttribute('aK', kIn); chalkOut.geometry.setAttribute('aK', kOut); const hIn = new THREE.BufferAttribute(new Float32Array(n * IR), 1), hOut = new THREE.BufferAttribute(new Float32Array(n * OR), 1); chalkIn.geometry.setAttribute('aH', hIn); chalkOut.geometry.setAttribute('aH', hOut); let glow = 0, fine = 0, hairA = 0; // fine — сколько золота накопил ровный ход
  // ── нитки: кривой край лохматится. Каждая помнит свою точку контура и идёт за кромкой
  const FR = L.fray, hairs = [], hm = new THREE.InstancedMesh(hairShape(FR.r), new THREE.MeshStandardMaterial({ roughness: .9 }), FR.max), hc = new THREE.Color(fab.color); hc.lerp(new THREE.Color(lum(fab.color) > .42 ? '#fff6e6' : '#ffe9d2'), .45); for (let i = 0; i < FR.max; i++) hm.setColorAt(i, hc); hm.count = 0; hm.visible = false; hm.frustumCulled = false; piece.mesh.add(hm);
  const hx = new THREE.Vector3(), hy = new THREE.Vector3(), hz = new THREE.Vector3(), h4 = new THREE.Matrix4();
  function comb() { // поставить все нитки по текущей кромке
    const P = piece.P.array; for (let q = 0; q < hairs.length; q++) { const o = hairs[q], b = bv(o.i, 1) * 3, nx = C.nx[o.i], ny = C.ny[o.i], ca = Math.cos(o.a), sa = Math.sin(o.a); hy.set(nx * ca - ny * sa, -o.d, -(ny * ca + nx * sa)).normalize(); hx.set(-hy.z, 0, hy.x).normalize().multiplyScalar(o.s); hz.crossVectors(hx, hy); h4.makeBasis(hx.multiplyScalar(o.l), hy.multiplyScalar(o.l), hz.multiplyScalar(o.l)); h4.setPosition(P[b] - nx * .0008, P[b + 1] - .0004, P[b + 2] + ny * .0008); hm.setMatrixAt(q, h4); } hm.count = hairs.length; hm.visible = hairs.length > 0; hm.instanceMatrix.needsUpdate = true;
  }
  const marks = markMesh((p.marks || []).map((l) => l.map(map)), (x, y) => L.cloth.y + h0(x, y) + .0006, chalkIn.material); if (marks) piece.mesh.add(marks);
  const e = off.e, ep = new Float32Array(n), lift = new Float32Array(n), noise = mulberry32(seed + 90), ply = new Float32Array(n); { let b = 0; for (let i = 0; i < n; i++) { b = b * .95 + (noise() - .5) * .14; ply[i] = lerp(.0012, .0034, clamp(.5 + b * 1.6)); } for (let i = 0; i < 30; i++) { ply[i] = lerp(ply[n - 30 + i], ply[i], i / 30); } }
  // зубчики: вершины и впадины стоят ровно в точках контура, между ними — прямые; на углах мельче, чтобы кромка не налезала на себя
  const saw = new Float32Array(n); { const m2 = Math.round(C.L / L.tooth.step / 2) * 2, at = []; for (let q = 0, i = 0; q <= m2; q++) { const a = q / m2 * C.L; while (i < n - 1 && C.a[i + 1] - a < a - C.a[i]) i++; if (!at.length || at.at(-1).i < i) at.push({ i, v: (q & 1 ? -1 : 1) * lerp(.65, 1.15, noise()) * (1 - .8 * smooth(14, 40, Math.abs(C.k[i]))) }); } for (let q = 1; q < at.length; q++) { const a = at[q - 1], b = at[q]; for (let i = a.i; i <= b.i; i++) saw[i] = lerp(a.v, b.v, (i - a.i) / (b.i - a.i)); } saw[n - 1] = saw[0]; }
  let done = 0, dirty = true, mode = 'lie', tm = 0, rimT = -9, freeT = 0, dead = false;

  function edge(i) { // деталь: кромка ложится по настоящему резу, чуть приподнята и скруглена
    const P = piece.P.array, N = piece.N.array, c = i % m, nx = C.nx[c], ny = C.ny[c], cut = c < done ? 1 : 0, Lf = lift[c], w0 = L.band[K - 1] * D[c];
    for (let j = 1; j <= K; j++) { const q = bv(c, j), d0 = L.band[j - 1] * D[c], f = 1 - d0 / w0, d = ep[c] * f * f - d0, x = C.x[c] + nx * d, y = C.y[c] + ny * d; lifted(x, y, B); const up = Lf * f * f, g = 2 * Lf * f / w0; P[q * 3] = x + B.u; P[q * 3 + 1] = L.cloth.y + pB[q] + B.h + up; P[q * 3 + 2] = -(y + B.v); if (FW) piece.A.array[q * 4 + 2] = B.s; let gx = pS[q * 2] + B.x + nx * g, gy = pS[q * 2 + 1] + B.y + ny * g; if (j === 1 && cut) { gx -= nx * 1.25; gy -= ny * 1.25; } const l = 1 / Math.hypot(gx, 1, gy); N[q * 3] = -gx * l; N[q * 3 + 1] = l; N[q * 3 + 2] = gy * l;}
    const a = bv(c, 0), b = bv(c, 1); P[a * 3] = P[b * 3]; P[a * 3 + 1] = cut ? Math.max(.0003, P[b * 3 + 1] - L.cloth.thick) : .0004; P[a * 3 + 2] = P[b * 3 + 2]; N[a * 3] = nx; N[a * 3 + 1] = 0; N[a * 3 + 2] = -ny;
  }
  function uvs(i) { const a = i % m, w0 = L.band[K - 1] * D[a]; for (let j = 0; j <= K; j++) { const d0 = j ? L.band[j - 1] * D[a] : 0, f = 1 - d0 / w0, d = ep[a] * f * f - d0, q = bv(a, j) * 2; piece.U.array[q] = (C.x[a] + C.nx[a] * d) / k; piece.U.array[q + 1] = -(C.y[a] + C.ny[a] * d) / k; } }
  function chalk(i) { // мел лежит прямо на вершинах ткани, шейдер красит по расстоянию от линии
    const a = i % m, P = piece.P.array, N = piece.N.array, Q = waste.P.array, R = waste.N.array, I = chalkIn.geometry.attributes, O = chalkOut.geometry.attributes, w0 = L.band[K - 1] * D[a], up = .0005;
    for (let j = 0; j < IR; j++) { const q = bv(a, j + 1) * 3, o = (i * IR + j) * 3, d0 = L.band[j] * D[a], f = 1 - d0 / w0; I.position.array[o] = P[q] + N[q] * up; I.position.array[o + 1] = P[q + 1] + N[q + 1] * up; I.position.array[o + 2] = P[q + 2] + N[q + 2] * up; I.aV.array[i * IR + j] = ep[a] * f * f - d0; }
    for (let j = 0; j < OR; j++) { const q = sv(i, j + 1) * 3, o = (i * OR + j) * 3; O.position.array[o] = Q[q] + R[q] * up; O.position.array[o + 1] = Q[q + 1] + R[q + 1] * up; O.position.array[o + 2] = Q[q + 2] + R[q + 2] * up; O.aV.array[i * OR + j] = lerp(e[i], W[i], tj[j]); }
  }
  for (let i = 0; i < n; i++) chalk(i);

  const self = {
    id: p.id, group, C, st, ink, color: fab.color, fab, touch, fabric: id, mat, draw: 1, piece, waste, k,
    /** Полотно сдвинулось по столу. */
    shift(x, y) { if (mode !== 'enter') { group.position.x = x; group.position.z = -y; } },
    /** Кадр детали. heat — насколько лезвия в работе. */
    update(h, st, t, heat) {
      CU.uDraw.value = self.draw * (C.L + .02); CU.uHead.value = st.done ? C.L + 1 : st.a; CU.uTime.value = t; CU.uIdle.value = damp(CU.uIdle.value, st.v > .02 || st.done ? 0 : 1, 6, h); CU.uHot.value = damp(CU.uHot.value, glow, 7, h); if (rimT > 0) { const u = (t - rimT) / .62; rim.visible = u < 1.25; rim.material.uniforms.uT.value = u; }
      if (mode === 'lie' || mode === 'free') {
        const was = done; done = st.cutTo; void heat; if (FW) { fw.w = st.wave; fw.a = FW.a * st.amp; fw.h = FW.h * st.amp; fw.p = t * FW.w; fw.nx = st.nx ?? 1; fw.ny = st.ny ?? 0; fw.tx = -fw.ny; fw.ty = fw.nx; fw.x = st.x - fw.nx * st.wave; fw.y = st.y - fw.ny * st.wave; }
        for (let i = was; i < done; i++) { const o = st.edge[i], rough = smooth(.0020, .0060, Math.abs(o)); mark(i, smooth(0, 1, stray(FEEL.cut, o))); off.trim(i, o + rough * saw[i] * L.tooth.amp); ep[i] = Math.max(e[i], -.7 * L.band[K - 1] * D[i % m]); lift[i] = 0; uvs(i); piece.U.needsUpdate = true; } if (done === n && was < n) { off.trim(n - 1, e[0]); ep[n - 1] = ep[0]; uvs(0); }
        const moved = off.update(st.a, h, t, done); let busy = false; for (let i = 0; i < n; i++) {
          const to = i < done ? ply[i] * smooth(.004, .06, st.a - C.a[i]) : 0, hot = close(C.x[i], C.y[i]) || Math.abs(to - lift[i]) > .0001; if (hot) { busy = true; lift[i] = damp(lift[i], to, 12, h); if (i < m) edge(i); } if (hot || off.ch[i]) chalk(i);
        }
        if (busy) { zone(piece, m * bw, pn, px, py, pB, pS); if (hairs.length) comb(); } if (busy || moved) dirty = true;
      } if (mode === 'free' || mode === 'slide') { const u = clamp((t - freeT) / .20); piece.mesh.position.y = L.pop * ease.back(u); }
      if (mode === 'slide' || mode === 'fly' || mode === 'back' || mode === 'sweep') motion(h, t);
      else if (mode === 'enter') { const u = clamp((t - tm) / .5), s = ease.out3(u); group.position.z = -1.35 * (1 - s); group.position.y = .05 * (1 - s) * (1 - s); if (u >= 1) { mode = 'lie'; group.position.set(0, 0, 0); } }
    },
    /** Кривые места светятся: hot — у готовой детали, remind — на новом отрезе, где промахнулась прошлая рука. */
    hot() { spots(st); glow = L.hot.show; }, cool() { glow = 0; }, remind(old) { spots(old); glow = L.hot.cut; },
    /** Обратно из стопки на стол — тем же путём. */
    back(t) { self.flyT = t; mode = 'back'; group.visible = piece.mesh.visible = true; if (marks) marks.visible = true; },
    /** Не вышло: деталь смахивают со стола. */
    sweep(t) { mode = 'sweep'; tm = t; },
    /** Смыкание: по кромке полотна от лезвий бежит волна. */
    kick(st, t) { off.kick(st.a, t, lerp(.75, 1.15, noise()) * touch.kick); },
    enter(t) { mode = 'enter'; tm = t; self.draw = 0; group.position.z = -1.35; },
    free(t, acc) { mode = 'free'; freeT = rimT = t; done = n; off.free(t); rim.material.uniforms.uK.value = lerp(1.2, 3.4, smooth(.6, .95, acc)); rim.material.uniforms.uCol.value.set(acc > .9 ? '#ffcf74' : '#fff0d8'); const A = rim.geometry.attributes, P = piece.P.array; for (let i = 0; i < n; i++) { const a = i % m, q = bv(a, 1) * 3, z = i * 2; A.position.setXYZ(z, P[q] - C.nx[a] * .0055, P[q + 1] + .0014, P[q + 2] + C.ny[a] * .0055); A.position.setXYZ(z + 1, P[q] + C.nx[a] * .013, P[q + 1] - .0004, P[q + 2] - C.ny[a] * .013); A.aV.setX(z, 0); A.aV.setX(z + 1, 1); } A.position.needsUpdate = A.aV.needsUpdate = true; },
    slide(t) { under.visible = chalkOut.visible = false; mode = 'slide'; off.slide(t); },
    fly(t, slot) { under.visible = false; self.flyT = t; self.slot = slot; self.snap = piece.P.array.slice(); if (marks) marks.visible = false; mode = 'fly'; },
    /** Отправить изменённые вершины на видеокарту — один раз за кадр. */
    sync() { if (!dirty) return; dirty = false; waste.touch(); piece.touch(); if (FW) waste.A.needsUpdate = piece.A.needsUpdate = true; for (const r of [chalkIn, chalkOut]) { r.geometry.attributes.position.needsUpdate = true; r.geometry.attributes.aV.needsUpdate = true; } },
    dispose() { if (dead) return; dead = true; group.removeFromParent(); off.dispose(); piece.dispose(); mat.dispose(); mat.userData.depth?.dispose?.(); for (const r of [chalkIn, chalkOut, rim, hm]) { r.geometry.dispose(); r.material.dispose(); } hm.dispose(); marks?.geometry.dispose(); under.geometry.dispose(); under.material.dispose(); },
  };
  /** Точку i разрезали: bad — насколько мимо. Ровный ход копит золото, кривой гасит его, оставляет мел ярким и треплет край. */
  function mark(i, bad) {
    const d = i ? C.a[i] - C.a[i - 1] : 0, ok = bad < .06; fine = clamp(fine + (ok ? d / L.fine.grow : -d / L.fine.drop)); const k = ok ? -fine : bad; kIn.array.fill(k, i * IR, i * IR + IR); kOut.array.fill(Math.max(0, k), i * OR, i * OR + OR); kIn.needsUpdate = kOut.needsUpdate = true;
    if (bad > FR.from && i < m) for (; hairA < C.a[i] && hairs.length < FR.max; hairA += FR.step * lerp(.5, 1.5, noise())) hairs.push({ i, a: (noise() - .5) * 2.1, d: lerp(.10, .42, noise()), l: lerp(...FR.len, noise() ** 1.4) * lerp(.6, 1, bad), s: noise() < .5 ? -1 : 1 }); else hairA = Math.max(hairA, C.a[i]);
  }
  /** Где у реза o кривые места: ложатся в aH с запасом по краям. */
  function spots(o) {
    const w = Math.round(L.hot.wide / (C.L / m)), bad = Float32Array.from({ length: m }, (_, i) => { let v = 0, c = 0; for (let j = -w; j <= w; j++) { v += stray(FEEL.cut, o.edge[(i + j + m * 2) % m]); c++; } return v / c; }), f0 = Math.max(L.hot.from, bad.slice().sort()[Math.floor(m * (1 - L.hot.part))]); for (let i = 0; i < n; i++) { let v = 0; for (let j = -w; j <= w; j++) v = Math.max(v, smooth(f0 - .02, f0 + .06, bad[(i + j + m) % m]) * (1 - smooth(w * .5, w + 1, Math.abs(j)))); hIn.array.fill(v, i * IR, i * IR + IR); hOut.array.fill(v, i * OR, i * OR + OR); } hIn.needsUpdate = hOut.needsUpdate = true;
  }
  /** Вершины вне полос рядом с лезвиями: приподнять и наклонить. */
  function zone(cm, from, to, xs, ys, B0, Sl) { const P = cm.P.array, N = cm.N.array; for (let q = from; q < to; q++) { if (!close(xs[q], ys[q])) continue; lifted(xs[q], ys[q], B); const gx = Sl[q * 2] + B.x, gy = Sl[q * 2 + 1] + B.y, l = 1 / Math.sqrt(gx * gx + 1 + gy * gy); P[q * 3] = xs[q] + B.u; P[q * 3 + 2] = -(ys[q] + B.v); P[q * 3 + 1] = L.cloth.y + B0[q] + B.h; if (FW) cm.A.array[q * 4 + 2] = B.s; N[q * 3] = -gx * l; N[q * 3 + 1] = l; N[q * 3 + 2] = gy * l; } }
  /** Полотно соскальзывает волной (offcut.js); деталь поднимается, выгибается и летит в стопку. */
  function motion(h, t) {
    if (off.motion(t, L.slide)) dirty = true; if (mode === 'sweep') { const u = clamp((t - tm) / L.sweep), s = u * u, g = piece.mesh; g.position.set(1.25 * s, L.pop + .05 * Math.sin(Math.PI * u), .22 * s); g.rotation.y = -.7 * s; if (u >= 1) g.visible = false; }
    if (mode === 'fly' || mode === 'back') {
      const rev = mode === 'back', u = rev ? 1 - clamp((t - self.flyT) / L.fly) : clamp((t - self.flyT) / L.fly), s = ease.inOut3(u), g = piece.mesh, T = PILE.at(self.slot), kq = lerp(1, PILE.scale / Math.max(y1 - y0, x1 - x0) / k, smooth(.15, 1, s)), arc = Math.sin(Math.PI * smooth(0, 1, u)); const cy = -L.lay.cy;
      g.scale.setScalar(kq); g.rotation.y = -.9 * s; g.rotation.x = -.5 * arc; v3.set(0, 0, cy).multiplyScalar(kq).applyEuler(g.rotation); g.position.set(lerp(0, T[0], s) - v3.x, lerp(L.pop, T[1], s) + arc * .22 - v3.y, lerp(cy, T[2], s) - v3.z); g.updateMatrix();
      const P = piece.P.array, S0 = self.snap, bend = arc * .10; for (let q = 0; q < pn; q++) { const x = S0[q * 3], z = S0[q * 3 + 2] - cy; P[q * 3 + 1] = S0[q * 3 + 1] + bend * ((x * x) * 9 - .1) + Math.sin(z * 16 + x * 7 - u * 15) * .014 * arc; } piece.normals(); dirty = true; if (hairs.length) comb(); if (off.gone) for (let i = 0; i < n; i++) chalk(i); rim.visible = rim.visible && u < .1; if (u >= 1 && !rev) piece.mesh.visible = false; if (rev && u <= 0) mode = 'rest';
    }
  }
  const v3 = new THREE.Vector3(); return self;
}

// ───────────────────────────── свет по кромке, тень, метки ─────────────────────────────

/** Одна нитка единичной длины: корень в нуле, растёт вверх и загибается. */
const hairShape = (r) => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(0, .55, 0), new THREE.Vector3(.42, .95, 0)), 5, r, 4);
/** Свет, который обегает кромку готовой детали. */
const rimMaterial = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uK: { value: 2 }, uCol: { value: new THREE.Color('#ffcf74') }, uLen: { value: 1 } },
  vertexShader: 'attribute float aS, aV; varying vec2 vQ; void main() { vQ = vec2( aS, aV ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
  fragmentShader: 'uniform float uT, uK, uLen; uniform vec3 uCol; varying vec2 vQ; void main() { float s = vQ.x / uLen, h = uT * 1.5 - s, tail = smoothstep( 0., .02, h ) * exp( - max( h, 0. ) * 5. ), all = exp( - pow( ( uT - .12 ) * 6., 2. ) ) * .8; float w = exp( - pow( ( vQ.y - .24 ) * 6.5, 2. ) ) + .28 * exp( - pow( ( vQ.y - .35 ) * 2.6, 2. ) ); gl_FragColor = vec4( uCol * ( tail + all ) * w * uK, 1. ); }' });
/** Мягкая тень вокруг полотна: ткань лежит на столе, а не нарисована на нём. */
function softFrame(x0, y0, x1, y1, r = .022, dx = .004, dy = -.005) {
  const P = [], V = [], I = [], X = [x0 - r, x0, x1, x1 + r], Y = [y0 - r, y0, y1, y1 + r]; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { P.push(X[i] + dx, .0006, -(Y[j] + dy)); V.push(i % 3 ? 0 : 1, j % 3 ? 0 : 1); } for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { if (i === 1 && j === 1) continue; const q = j * 4 + i; I.push(q, q + 1, q + 4, q + 1, q + 5, q + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(V, 2)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'varying vec2 vQ; void main() { vQ = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: 'varying vec2 vQ; void main() { float a = max( 0., 1. - length( vQ ) ); gl_FragColor = vec4( .10, .045, .04, .50 * a * a ); }' })); m.renderOrder = -1; return m;
}
/** Вытачки и метки мелом внутри детали — тонко, чтобы не спорили с линией реза. */
function markMesh(lines, height, mat) {
  const P = [], S = [], Vv = [], ix = [], hw = .0017; for (const l of lines) for (let i = 1; i < l.length; i++) { const [ax, ay] = l[i - 1], [bx, by] = l[i], len = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / len * hw, ny = (bx - ax) / len * hw, m = Math.max(1, Math.round(len / .02)); for (let j = 0; j <= m; j++) { const t = j / m, x = lerp(ax, bx, t), y = lerp(ay, by, t), q = P.length / 3; P.push(x - nx, height(x, y), -(y - ny), x + nx, height(x, y), -(y + ny)); S.push(-9 - len * t, -9 - len * t); Vv.push(-.0042, .0042); if (j) ix.push(q - 2, q - 1, q, q, q - 1, q + 1); } }
  if (!P.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1)); g.setAttribute('aV', new THREE.Float32BufferAttribute(Vv, 1)); g.setIndex(ix); const m = new THREE.Mesh(g, mat); m.renderOrder = 3; m.frustumCulled = false; return m;
}

// ───────────────────────────── монтаж ─────────────────────────────

/** Остальные детали одним листом: по контурам пробегает свет, детали одна за другой улетают в стопку. На каждую ткань — свой лист. */
function buildNest(rest, M, own) {
  const L = LOOK, Q = L.nest, X = L.sheet.x, group = new THREE.Group(), by = new Map(), items = [], sheets = [], chalks = [], paths = []; group.visible = false;
  for (const r of rest.slice(0, Q.max)) by.set(r.id, [...(by.get(r.id) || []), r.p]);
  const sets = [...by].map(([id, ps]) => { let w = 0, h = 0; for (const p of ps) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of p.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } w = Math.max(w, x1 - x0); h = Math.max(h, y1 - y0); } const cols = Math.min(3, ps.length); return { id, ps, w, h, cols, rows: Math.ceil(ps.length / cols) }; });
  let k = Q.scale, tall = 0, seed = 70; for (const s of sets) { k = Math.min(k, 2 * X / s.cols * .90 / s.w); tall += s.rows * s.h * 1.10; } k = Math.min(k, (Q.h - sets.length * .045) / tall); let top = Q.cy + (tall * k + sets.length * .045) / 2;
  for (const s of sets) {
    const rowH = s.h * k * 1.10, H = rowH * s.rows + .028, yb = top - H, yt = top, mat = M.fabric(s.id), wave = relief(seed++, .0075), holes = [], mine = []; top = yb - .017;
    const fill = (F, ox, oy) => { const cm = new ClothMesh(F.n, F.idx, mat), P = cm.P.array, N = cm.N.array; for (let q = 0; q < F.n; q++) { const x = F.x[q], y = F.y[q], e = .004, gx = (wave(x + e, y) - wave(x - e, y)) / (2 * e), gy = (wave(x, y + e) - wave(x, y - e)) / (2 * e), l = 1 / Math.hypot(gx, 1, gy); P[q * 3] = x - ox; P[q * 3 + 1] = L.cloth.y + wave(x, y); P[q * 3 + 2] = -(y - oy); N[q * 3] = -gx * l; N[q * 3 + 1] = l; N[q * 3 + 2] = gy * l; cm.U.array[q * 2] = x / k; cm.U.array[q * 2 + 1] = -y / k; cm.V.array[q * 2] = (x + X) / (2 * X); cm.V.array[q * 2 + 1] = (yt - y) / H; cm.A.array[q * 4 + 1] = .05; } return cm; };
    s.ps.forEach((p, i) => {
      const r = Math.floor(i / s.cols), c = Math.min(s.cols, s.ps.length - r * s.cols), cx = (i % s.cols - (c - 1) / 2) * 2 * X / s.cols, cy = yt - .014 - (r + .5) * rowH, f = i & 1 ? -1 : 1, C = contour(p.pts.map(([x, y]) => [f * x * k + cx, f * y * k + cy]), { round: .003, step: .010 }), loop = { x: C.x, y: C.y, n: C.n - 1 };
      holes.push(loop); mine.push(C); paths.push(C); const cm = fill(fillRegion([loop], (x, y) => inPoly(loop, x, y), Q.step, seed + i * 3), cx, cy); cm.mesh.position.set(cx, 0, -cy); group.add(cm.mesh); items.push({ cm, mesh: cm.mesh, x: cx, z: -cy, fabric: s.id, k, size: Math.max(s.w, s.h) * k, spin: (i & 1 ? 1 : -1) * .7, got: false });
    });
    const rect = { x: [], y: [], n: 0 }, side = (ax, ay, bx, by) => { const m = Math.round(Math.hypot(bx - ax, by - ay) / Q.step); for (let i = 0; i < m; i++) { rect.x.push(lerp(ax, bx, i / m)); rect.y.push(lerp(ay, by, i / m)); rect.n++; } }; side(-X, yb, X, yb); side(X, yb, X, yt); side(X, yt, -X, yt); side(-X, yt, -X, yb);
    const sheet = fill(fillRegion([rect, ...holes], (x, y) => x > -X && x < X && y > yb && y < yt && !holes.some((h) => inPoly(h, x, y)), Q.step, seed), 0, 0); sheets.push({ cm: sheet, mat }); group.add(sheet.mesh);
    const line = new THREE.Mesh(outline(mine, .0040, (x, y) => L.cloth.y + wave(x, y) + .0010), chalkMaterial(inkFor(byId(FABRICS, s.id) || FABRICS[0]), .0019)); line.material.uniforms.uDraw.value = 2; line.material.uniforms.uIdle.value = 0; line.renderOrder = 3; line.frustumCulled = false; chalks.push(line); group.add(line);
  }
  items.sort((a, b) => Math.hypot(a.x - PILE.x, a.z - PILE.z) - Math.hypot(b.x - PILE.x, b.z - PILE.z)); const rim = new THREE.Mesh(outline(paths, .013, () => L.cloth.y + .009), rimMaterial()); rim.visible = false; rim.renderOrder = 4; rim.frustumCulled = false; rim.material.uniforms.uK.value = 2.2; group.add(rim);
  const C0 = paths[paths.length >> 1], stag = (Q.time - Q.fly - Q.go) / Math.max(1, items.length - 1); let snips = 0, cut = false, over = false, base = -1, dead = false;
  return {
    group,
    update(t, h, on) {
      if (dead) return; group.position.z = -1.35 * (1 - ease.out3(clamp(t / Q.in))); const c = clamp((t - Q.cut[0]) / (Q.cut[1] - Q.cut[0])); for (const l of chalks) l.material.uniforms.uHead.value = c * 1.05; rim.visible = c > 0 && t < Q.go + .10; rim.material.uniforms.uT.value = c * .80;
      if (c > 0 && c < 1) { const a = ease.inOut3(c) * C0.L, i = segAt(C0, a); own.pose(C0.x[i], C0.y[i], Math.atan2(C0.ty[i], C0.tx[i]), .5 + .5 * Math.sin(c * 60)); const n = Math.floor(c * 8); if (n > snips) { snips = n; on.snip(n); } }
      if (c >= 1 && !cut) { cut = true; base = on.slot(); own.leave(); on.cut(); }
      items.forEach((it, i) => {
        if (it.got) return; const t0 = Q.go + i * stag, u = clamp((t - t0) / Q.fly), s = ease.inOut3(u), arc = Math.sin(Math.PI * u), pop = cut ? ease.back(clamp((t - Q.cut[1]) / .16)) : 0, T = PILE.at(Math.max(0, base) + i), m = it.mesh;
        m.position.set(lerp(it.x, T[0], s), .011 * pop * (1 - s) + T[1] * s + arc * .17, lerp(it.z, T[2], s)); m.scale.setScalar(lerp(1 - .018 * pop, PILE.w * 1.05 / it.size, smooth(.15, 1, s))); m.rotation.set(-.45 * arc, it.spin * s, .25 * arc * Math.sign(it.x || 1)); if (u >= 1) { it.got = true; m.visible = false; on.land(it, i); }
      });
      if (cut) for (const l of chalks) l.visible = false; const a = clamp((t - Q.off) / .52); for (const w of sheets) { w.cm.mesh.position.set(1.05 * a * a, .001, .24 * a * a); w.cm.mesh.rotation.y = -.18 * a * a; if (a >= 1) w.cm.mesh.visible = false; }
      if (t > Q.time + .10 && !over) { over = true; on.end(); }
    },
    dispose() { if (dead) return; dead = true; group.removeFromParent(); for (const it of items) it.cm.dispose(); for (const w of sheets) { w.cm.dispose(); w.mat.dispose(); w.mat.userData.depth?.dispose?.(); } for (const l of [...chalks, rim]) { l.geometry.dispose(); l.material.dispose(); } },
  };
}
/** Ленты вдоль нескольких контуров одной сеткой: путь у каждого — от 0 до 1. */
function outline(list, hw, height) {
  const P = [], S = [], V = [], I = []; for (const C of list) for (let i = 0; i < C.n; i++) { const q = P.length / 3; for (const k of [-1, 1]) { const x = C.x[i] + C.nx[i] * hw * k, y = C.y[i] + C.ny[i] * hw * k; P.push(x, height(x, y), -y); S.push(C.a[i] / C.L); V.push(hw === .013 ? (k + 1) / 2 : hw * k); } if (i) I.push(q - 2, q - 1, q, q, q - 1, q + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1)); g.setAttribute('aV', new THREE.Float32BufferAttribute(V, 1)); g.setIndex(I); return g;
}

// ───────────────────────────── ножницы, стопка, мелочь на столе ─────────────────────────────

/** Стопка готовых деталей в левом нижнем углу стола. */
const PILE = { x: -.182, z: .505, w: .128, d: .094, h: .0052, scale: .17, at: (i) => [PILE.x, .003 + i * PILE.h, PILE.z] };

const PROPS = ['scissor_half', 'pincushion', 'spool'];   // модели «Арта», которые ждём перед первым кадром

function makeActors(M) {
  const group = new THREE.Group(), drift = new THREE.Group(), sc = makeScissors(M), S = SCISSORS, K = LOOK.blade, lintN = 48, layers = [], mats = new Map(), under = { ax: 9, ay: 9, bx: 9, by: 9.1, l2: .01, k: 0 }; let mode = 'hide', shut = 0, px = 0, py = 0, ang = Math.PI / 2, out = 0, li = 0, sway = 0, cur = 0, jx = 0, jy = 0;
  const ring = spot(tex.ring, { color: '#fff7ea', opacity: 0, size: [.1, .1] }); ring.renderOrder = 5; ring.material.depthTest = false; const rig = new THREE.Group(); rig.rotation.order = 'YXZ'; rig.add(sc.group); drift.add(rig); group.add(drift, ring);
  const flakeN = 72, flake = new THREE.InstancedMesh(new THREE.CircleGeometry(.0056, 14), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), flakeN), Fp = Array.from({ length: flakeN }, () => ({ c: new THREE.Color(), t: 9, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, w: 0 })); let fi = 0; flake.frustumCulled = false; flake.castShadow = true; flake.visible = false;
  const lint = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.00045, .0062, 2, 5), new THREE.MeshStandardMaterial({ roughness: .9 }), lintN), Lp = Array.from({ length: lintN }, () => ({ t: 9, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, w: 0 })), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e3 = new THREE.Euler(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color(); lint.frustumCulled = false; group.add(lint, flake);
  const hideLint = () => { m4.makeScale(0, 0, 0); for (let i = 0; i < lintN; i++) { lint.setMatrixAt(i, m4); Lp[i].t = 9; } lint.instanceMatrix.needsUpdate = true; for (const p of Fp) p.t = 9; flake.visible = false; }; hideLint(); for (let i = 0; i < lintN; i++) lint.setColorAt(i, col.set('#fff'));
  group.add(stillLife(M));
  /** Поставить ножницы: точка реза (x, y), курс, раствор 0..1. На раскрытии корпус уходит вперёд, на смыкании стоит — как в руке. */
  function pose(x, y, a, f, lift = 0, hop = K.hop) {
    const k = S.front - lerp(-hop, hop, f), dx = Math.cos(a), dy = Math.sin(a), ox = x - dx * k, oy = y - dy * k; rig.position.set(ox, S.y + lift, -oy); rig.rotation.set(-S.pitch - lift * .8, a - Math.PI / 2, S.roll); sc.open(lerp(K.min, K.max, f)); rig.visible = true; px = x; py = y; ang = a;
    const lx = Math.cos(a + S.low), ly = Math.sin(a + S.low); under.ax = ox + dx * LOOK.ridge.from - dy * S.mid; under.ay = oy + dy * LOOK.ridge.from + dx * S.mid; under.bx = ox + lx * S.blade - dy * S.mid * .3; under.by = oy + ly * S.blade + dx * S.mid * .3; under.l2 = (under.bx - under.ax) ** 2 + (under.by - under.ay) ** 2;
  }
  const turn = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return a + d * k; };
  return {
    group, under, pose, ringInk(ink) { ring.material.color.set(ink); },
    /** Ножницы едут вместе с полотном. */
    float(x, y) { drift.position.set(x, 0, -y); },
    reset() { mode = 'in'; rig.visible = false; under.k = 0; under.ax = under.bx = 9; },
    /** Ножницы въезжают снизу по прорези от края полотна до контура. */
    arrive(st, e) { mode = 'in'; const s = ease.out3(e); pose(st.x, lerp(st.y - .34, st.y, s), Math.PI / 2, .45 + .4 * Math.sin(e * 19), .02 * (1 - s)); under.k = smooth(.2, .8, s); },
    /** Ведём лезвия по линии. Пайетка толкнула — вздрогнули; парчу жмут с дрожью. */
    follow(st, h, t, down) {
      if (mode !== 'cut') { mode = 'cut'; jx = rig.visible ? px - st.x : 0; jy = rig.visible ? py - st.y : 0; cur = ang; shut = 1; } const f = st.ph, q = clamp(st.v / FEEL.cut.vmax), open = smooth(0, .36, f) * (1 - smooth(.40, .985, f)), idle = K.idle / K.max + .08 * Math.sin(t * 2.1), j = Math.exp(-14 * h);
      shut = damp(shut, st.a < .001 && !down ? 1 : 0, 10, h); const a = st.a < .02 ? turn(Math.PI / 2, st.ang, smooth(0, .02, st.a)) : st.ang; sway = damp(sway, down ? clamp(-st.lat * 5, -.16, .16) : 0, 9, h); cur = turn(cur, a + sway - st.jolt * 16 + (st.F.bite ? grip(f) * q * .022 * Math.sin(t * 95) : 0), 1 - Math.exp(-26 * h)); jx *= j; jy *= j; under.k = damp(under.k, 1, 14, h); pose(st.x + jx, st.y + jy, cur, lerp(open, idle, shut), 0, K.hop * (1 - .45 * q));
    },
    /** Кружок для пальца. k — видимость 0..1. */
    ring(x, y, t, k) { ring.visible = k > .01; if (!ring.visible) return; const p = .5 + .5 * Math.sin(t * 3.4); ring.position.set(x, .014, -y); ring.scale.set(.112 + .016 * p, 1, .112 + .016 * p); ring.material.opacity = k * (.70 + .3 * p); },
    leave() { mode = 'out'; out = 0; },
    away(h) { under.k = damp(under.k, 0, 34, h); if (mode !== 'out') return; out += h; const u = clamp(out / .42), s = u * u; pose(px + 5.4 * s * h, py - 5.4 * s * h, ang - h * 2.4, .1 + .5 * Math.sin(u * 9) ** 2 * (1 - u), .10 * s); if (u >= 1) { rig.visible = false; mode = 'hide'; } },
    lint(st, color, rnd, many = 2) { if (!many) return; for (let k = 0; k < many; k++) { const p = Lp[li]; lint.setColorAt(li, col.set(color).multiplyScalar(lerp(.7, 1.1, rnd()))); li = (li + 1) % lintN; const a = st.ang - Math.PI / 2 + (rnd() - .5) * 2.4, s = lerp(.10, .26, rnd()); p.t = 0; p.x = st.x + drift.position.x; p.y = .010; p.z = -st.y + drift.position.z; p.vx = Math.cos(a) * s; p.vz = -Math.sin(a) * s; p.vy = lerp(.18, .42, rnd()); p.r = rnd() * TAU; p.w = (rnd() - .5) * 20; } lint.instanceColor.needsUpdate = true; },
    /** Блёстки летят из-под лезвий, скачут по ткани и вспыхивают на поворотах. */
    spray(st, fab, rnd, many) { for (let k = 0; k < many; k++) { const p = Fp[fi], q = rnd(); p.c.set(lum(fab.color) > .42 ? (q < .6 ? '#c07f16' : '#fff3cf') : q < .6 ? fab.color2 : '#ffffff'); fi = (fi + 1) % flakeN; const a = st.ang + (rnd() < .5 ? -1 : 1) * lerp(.5, 2.0, rnd()), s = lerp(.16, .48, rnd()); p.t = 0; p.x = st.x + drift.position.x; p.y = .012; p.z = -st.y + drift.position.z; p.vx = Math.cos(a) * s; p.vz = -Math.sin(a) * s; p.vy = lerp(.35, .85, rnd()); p.r = rnd() * TAU; p.w = (rnd() - .5) * 34; } flake.visible = true; },
    step(h) {
      if (flake.visible) { let on = false; for (let i = 0; i < flakeN; i++) { const p = Fp[i]; if (p.t < .95) { on = true; p.t += h; p.vy -= 3.4 * h; p.x += p.vx * h; p.z += p.vz * h; p.y += p.vy * h; p.r += p.w * h; if (p.y < .0052) { p.y = .0052; p.vy = Math.abs(p.vy) * .38; p.vx *= .55; p.vz *= .55; p.w *= .6; } } m4.compose(p3.set(p.x, p.y, p.z), q4.setFromEuler(e3.set(-Math.PI / 2 + .9 * Math.sin(p.r), p.r * .6, .7 * Math.cos(p.r * 1.3))), s3.setScalar(p.t < .95 ? 1 - smooth(.70, .95, p.t) : 0)); flake.setMatrixAt(i, m4); flake.setColorAt(i, col.copy(p.c).multiplyScalar(.62 + 2.6 * Math.max(0, Math.sin(p.r * 1.6)) ** 7)); } flake.instanceMatrix.needsUpdate = flake.instanceColor.needsUpdate = true; flake.visible = on; } // повернулась к свету — вспыхнула
      let any = false; for (let i = 0; i < lintN; i++) { const p = Lp[i]; if (p.t > 1.1) continue; p.t += h; any = true; if (p.y > .0045) { p.vy -= 2.6 * h; const d = Math.exp(-2.6 * h); p.vx *= d; p.vz *= d; p.x += p.vx * h; p.z += p.vz * h; p.y = Math.max(.0045, p.y + p.vy * h); p.r += p.w * h; } const k = 1 - smooth(.75, 1.1, p.t); m4.compose(p3.set(p.x, p.y, p.z), q4.setFromEuler(e3.set(Math.PI / 2, p.r, p.r * .7)), s3.setScalar(k)); lint.setMatrixAt(i, m4); }
      if (any) lint.instanceMatrix.needsUpdate = true; 
      for (const l of layers) if (l.u < 1) { l.u = Math.min(1, l.u + h / .22); const b = Math.sin(l.u * Math.PI) * .16; l.mesh.scale.set(1 + b * .5, 1 - b * 1.6, 1 + b * .5); }
    },
    /** Деталь легла в стопку сложенной: fabric — ткань, k — масштаб рисунка, i — которая по счёту. */
    stack(fabric, k, i) { if (!mats.has(fabric)) mats.set(fabric, M.fabric(fabric)); const m = new THREE.Mesh(folded(k), mats.get(fabric)), [x, y, z] = PILE.at(i); m.castShadow = m.receiveShadow = true; m.position.set(x + .003 * Math.sin(i * 5), y, z + .003 * Math.cos(i * 3)); m.rotation.y = .05 * Math.sin(i * 7 + 1); group.add(m); const l = { mesh: m, u: 0 }; layers.push(l); return l; },
    /** Деталь подняли из стопки: слоя больше нет, верхние опустились. */
    lift(l) { const i = layers.indexOf(l); if (i < 0) return; layers.splice(i, 1); l.mesh.geometry.dispose(); l.mesh.removeFromParent(); for (let j = i; j < layers.length; j++) layers[j].mesh.position.y -= PILE.h; },
    clear() { for (const l of layers) { l.mesh.geometry.dispose(); l.mesh.removeFromParent(); } layers.length = 0; for (const m of mats.values()) { m.dispose(); m.userData.depth?.dispose?.(); } mats.clear(); hideLint(); rig.visible = false; ring.visible = false; mode = 'hide'; under.k = 0; drift.position.set(0, 0, 0); group.removeFromParent(); },
    /** Образцы для прогрева программ. */
    sample() { const g = new THREE.Group(), a = Float32Array.from([0, .1, .2]); g.add(ribbon(3, 2, a, chalkMaterial('#ffffff', LOOK.chalk.w)), ribbon(3, 2, a, rimMaterial()), ...offcutSample(), group.clone()); g.traverse((o) => { o.visible = true; }); return g; },
  };
  function folded(k) { const g = plate(roundRect(PILE.w, PILE.d, .010), PILE.h, .0022, 3, 8), n = g.attributes.position.count, p = g.attributes.position.array, u = new Float32Array(n * 2), t = new Float32Array(n * 4), a = new Float32Array(n * 4), w = new Float32Array(n * 2).fill(.5); for (let i = 0; i < n; i++) { u[i * 2] = p[i * 3] / k; u[i * 2 + 1] = p[i * 3 + 2] / k; t[i * 4 + 2] = 1; t[i * 4 + 3] = 1; a[i * 4 + 1] = .05; a[i * 4 + 2] = 1; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(w, 2)); g.setAttribute('tangent', new THREE.BufferAttribute(t, 4)); g.setAttribute('aux', new THREE.BufferAttribute(a, 4)); return g; }
}
/** Натюрморт у нижнего края стола: сантиметр, игольница, катушка, мелок. Модели «Арта» подменяют свои, когда готовы. */
function stillLife(M) {
  const g = new THREE.Group(), at = (o, x, z, r = 0) => { o.position.set(x, 0, z); o.rotation.y = r; g.add(o); return o; }, cushion = at(makePincushion(M), .222, .478, .4), spool = at(makeSpool(M, '#e58aa0', { r: .0145, h: .038 }), .150, .470, .9); spool.rotation.set(0, .9, Math.PI / 2, 'YXZ'); spool.position.y = .0145; at(makeChalk(M, '#e6ecff'), -.052, .478, .5); at(makeTape([[.330, .606], [.262, .566], [.188, .550], [.110, .572], [.040, .604], [-.030, .600], [-.078, .566]]), 0, 0);
  const n = 7, sh = new THREE.InstancedMesh(pinShaft(), M.prop('steel'), n), hd = new THREE.InstancedMesh(pinHead(), new THREE.MeshStandardMaterial({ roughness: .22 }), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), hue = ['#fff1da', '#e8506e', '#fff1da', '#f2b63c', '#5f8fd8', '#fff1da', '#e8506e']; for (let i = 0; i < n; i++) { const a = i * 2.4, r = .006 + .0165 * Math.sqrt(i / n), x = Math.cos(a) * r, z = Math.sin(a) * r; m.compose(new THREE.Vector3(x, cushion.userData.top(x, z) - .011, z), q.setFromEuler(e.set(z * 18, 0, -x * 18)), new THREE.Vector3(1, 1, 1)); sh.setMatrixAt(i, m); hd.setMatrixAt(i, m); hd.setColorAt(i, c.set(hue[i])); } sh.castShadow = hd.castShadow = true; cushion.add(sh, hd);
  return g;
}
