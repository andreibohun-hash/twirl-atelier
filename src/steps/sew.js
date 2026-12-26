// steps/sew.js — шов: держишь палец — машинка шьёт, ведёшь влево-вправо — ткань поворачивается вокруг иглы. Отпустил — встала с иглой внизу.
// Правила (ход, увод, точность) — craft.js. Здесь кадр, ткань вокруг иглы, стежки, булавки, нить и порядок событий.
// enter() → Promise<{ acc: 0..1 }>. Мир: игла в (0, 0, 0), платформа y = 0, ткань едет вдоль −Z.
import * as THREE from 'three';
import { FEEL, sewNew, sewStep, curvAt, feed, handsBot } from '../craft.js';
import { FABRICS, byId } from '../data.js';
import { ClothMesh, fillRegion, inPoly, relief, chalkMaterial, inkFor, haloFor, ribbon, lum, PIN, pinShaft, pinHead, Thread, picture, makeTape, makePaper, spot, tex, propsReady } from './handkit.js';
import { createMachine, MACHINE } from './machine.js';
import { clamp, lerp, smooth, damp, ease, log, mulberry32, TAU } from '../util.js';

/** Числа вида. Метры, секунды, радианы; px — экранные. */
const LOOK = {
  seams: 2,                // швов за шаг
  view: { w: .236, h: .500, az: -.28, el: .82, fov: 30, at: [.375, .462] }, // видимая ширина и высота у иглы, откуда смотрим, где на экране игла
  cloth: { y: .0026, right: .021, left: .105, wave: .0082, lap: .0042, uv: 1.7, cell: .0084, step: .0050, head: .045, tail: .060 }, // высота, припуск справа, запас слева, волна, выпуск нижнего слоя, масштаб рисунка (машинка вдвое меньше настоящей), ячейка, шаг вдоль шва, концы
  rows: [-.0190, -.0130, -.0080, -.0040, 0, .0040, .0080, .0130], // ряды вершин вдоль шва: здесь ткань гнётся мельче
  fold: { z: .0360, w: .0100, amp: .0078, x: .030 },              // складка, которую лапка гонит перед собой
  finger: { r: .026, rim: .050, amp: .0010 },                     // палец прижимает ткань, вокруг — валик
  pin: { from: .052, every: .054, pop: .034, fly: .44, arc: .060 },
  stitch: { r: .00105, gap: .00055 },
  mark: { at: [.38, .755], w: .128 },                             // меловая метка для пальца: где на экране, ширина
  tape: [[.230, -.250], [.176, -.176], [.112, -.140], [.050, -.172], [-.020, -.168], [-.088, -.112], [-.150, -.050]],
  paper: [{ i: 1, k: .52, x: .092, z: .262, r: -.42 }, { i: 0, k: .46, x: -.104, z: -.246, r: .5 }], // бумажные выкройки: деталь, масштаб, место
  in: .62, snip: .16, out: .60, next: .30, far: .46,
  auto: 5.2,
};
const GOLD = new THREE.Color('#ffc53d');
/** Цвет нити: на светлой ткани — глубокий розовый, на тёмной и яркой — айвори. */
const threadFor = (f) => (lum(f.color) > .42 ? '#b0355c' : '#fff2dc');

const PROPS = ['pincushion', 'spool', ...(MACHINE.model ? ['machine'] : [])];

export function createSew(ctx) {
  void propsReady(PROPS);
  const G = new THREE.Group(); G.name = 'sew'; let mach = null, live = null, mark = null, pins = null, tape = null; const inp = { hold: false, steer: 0 }, eff = { hold: false, steer: 0 }, hit = new THREE.Vector3(), v = new THREE.Vector3(), scr = { x: 0, y: 0 }, plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LOOK.cloth.y);
  const W = { a: 0, off: 0, yaw: 0, v: 0, tw: 0, ts: 1, foot: 0, gather: .4, push: 0, fx: 0, fz: .17, fk: 0, sew: 0, t: 0 }; // всё, от чего зависит форма ткани в кадре
  let S = null; ctx.stage?.warmers?.push(() => { build(); const g = new THREE.Group(); g.add(mach.group.clone(), live.mesh.clone(), mark.clone()); return g; });

  function build() { if (mach) return; mach = createMachine(ctx.M); live = new Thread(44, .00066, new THREE.MeshStandardMaterial({ roughness: .5 })); pins = createPins(ctx.M, 18); mark = fingerMark(); G.add(mach.group, live.mesh, pins.group, mark, tape = makeTape(LOOK.tape, { y0: .0006, wave: 0 })); mach.pose(.5, 0, 0, 0, 0); }
  /** Выкройки этого платья — бумагой на столе. */
  function papers(garment) { const list = garment.patterns?.() || [], out = new THREE.Group(); LOOK.paper.forEach((o, i) => { const p = list[Math.min(list.length - 1, o.i)]; if (!p) return; const m = makePaper(p.pts, o.k); m.position.set(o.x, .0003 + i * .0002, o.z); m.rotation.y = o.r; const s = spot(tex.soft, { color: '#2a1016', opacity: .34, size: [.40 * o.k * 1.35, .40 * o.k * 1.35] }); s.position.set(o.x + .004, .0002, o.z + .006); out.add(s, m); }); return out; }
  /** Живая нить золотится вместе со стежками. */
  const gild = (g) => { const m = live.mesh.material; m.color.set(S.cur.thread).lerp(GOLD, g); m.metalness = .75 * g; m.roughness = lerp(.5, .28, g); };
  const later = (t, fn) => S.queue.push({ t: S.t + t, fn });

  async function enter({ dress, tutorial } = {}) {
    const { stage, M, garment } = ctx; leave(true); const my = S = { t: 0, phase: 'load', k: 0, cur: null, old: null, st: null, seams: [], queue: [], sum: 0, len: 0, bot: false, warp: 1, n: 0, turns: 0, ph: .5, foot: 0, footTo: 0, idle: 0, tail: true, touched: false, tutorial: !!tutorial, finger: null, resolve: null, loop: null, load: 0, rho: 0, sew: 0, cutAt: 9e9, note: 0 };
    inp.hold = false; inp.steer = 0; stage.root.visible = false; await Promise.all([stage.setScene('machine', { dur: 0 }), propsReady(PROPS)]); if (S !== my) return { acc: 0 };
    build(); stage.root.visible = false; frame(0); stage.scene.add(G); document.addEventListener('visibilitychange', drop); addEventListener('blur', drop);
    const t0 = performance.now(), list = garment.seams().slice(0, LOOK.seams), part = { princess: 'bodice', side: 'bodice', skirt: 'skirt', hem: 'skirt', armhole: 'sleeve' }; pins.reset(); Object.assign(W, { a: -LOOK.far, off: 0, yaw: 0, v: 0, tw: 0, foot: 0, gather: .4, fk: 0, sew: 0 });
    S.seams = list.map((s, i) => { const id = dress?.fabric?.[part[s.id]] || dress?.fabric?.skirt || 'satin_rose', m = buildSeam(s, id, M, i + 1); m.group.visible = false; G.add(m.group); return m; }); S.papers = papers(garment); G.add(S.papers); S.load = performance.now() - t0; S.loop = ctx.audio?.loop?.('machine') || null; S.loop?.set?.({ gain: 0, rate: .7 });
    begin(0); return new Promise((r) => { S.resolve = r; });
  }
  /** Новый шов въезжает под поднятую лапку. */
  function begin(k) { const m = S.seams[k]; S.k = k; S.cur = m; S.st = m.st; S.n = 0; S.phase = 'in'; S.t0 = S.t; S.footTo = 0; S.note = 0; S.tail = true; inp.steer = 0; m.group.visible = true; pins.lay(m, mach.cushion.userData.top); mach.thread(m.thread); mark.material.color.set(m.ink); gild(0); ctx.audio?.play('whoosh', { gain: .5, rate: .9 }); }

  /** Кадр: игла чуть левее центра и чуть выше середины, строчка за ней уходит влево-вверх мимо головы машинки. */
  function frame(dur) {
    const V = LOOK.view, { stage } = ctx, as = stage.w / stage.h, h = Math.max(V.h, V.w / as), w = h * as, d = h / 2 / Math.tan(V.fov * Math.PI / 360), ca = Math.cos(V.az), sa = Math.sin(V.az), ce = Math.cos(V.el), se = Math.sin(V.el), kx = (.5 - V.at[0]) * w, ky = (.5 - V.at[1]) * h;
    const tx = ca * kx + sa * se * ky, ty = -ce * ky, tz = -sa * kx + ca * se * ky; stage.rig.free(new THREE.Vector3(tx + sa * ce * d, ty + se * d, tz + ca * ce * d), new THREE.Vector3(tx, ty, tz), V.fov, dur); S.px = stage.h / h;
  }
  const table = (x, y) => ctx.stage.ray(x, y).ray.intersectPlane(plane, hit);

  function drop() { inp.hold = false; if (S) S.finger = null; }
  function pointer(type, x, y) {
    if (!S || S.bot) return; if (type === 'up') { drop(); return; } S.finger = S.finger || { x, y, x0: x }; S.finger.x = x; S.finger.y = y; if (S.phase !== 'sew' && S.phase !== 'in') return; const P = FEEL.sew.steerPx, f = S.finger;
    if (!inp.hold) { f.x0 = x - inp.steer * P; inp.hold = true; S.footTo = 1; if (!S.touched) { S.touched = true; ctx.ui?.hint?.(null); } ctx.haptic?.('tick'); ctx.audio?.play('sew_on'); }
    const d = x - f.x0; if (d > P) f.x0 = x - P; else if (d < -P) f.x0 = x + P; inp.steer = clamp((x - f.x0) / P, -1, 1); if (table(x, y)) { S.tx = hit.x; S.tz = hit.z; } // руль «плавает»: за упором точка отсчёта идёт следом, обратный поворот мгновенный
  }

  function update(dt) {
    if (!S || S.phase === 'load') return; const t0 = performance.now(); if (S.bot && !S.paced) pace(); let left = Math.min(dt, .05) * S.warp; while (left > 1e-5 && S) { const h = Math.min(left, 1 / 40); left -= h; tick(h); }
    if (!S) return; draw(Math.min(dt, .05)); api.perf = { шов: +(performance.now() - t0).toFixed(2), сборка: +S.load.toFixed(0) };
  }
  function tick(h) {
    S.t += h; for (let i = 0; i < S.queue.length; i++) if (S.t >= S.queue[i].t) { const q = S.queue.splice(i--, 1)[0]; q.fn(); if (!S) return; }
    const st = S.st, F = FEEL.sew; S.foot = damp(S.foot, S.footTo, 26, h); let a = st.a;
    if (S.phase === 'in') { const e = clamp((S.t - S.t0) / LOOK.in); a = -LOOK.far * (1 - ease.out3(e)); if (e >= 1 || (e > .8 && (inp.hold || S.bot))) { S.phase = 'sew'; S.tail = false; S.idle = S.t; if (S.bot) S.footTo = 1; } }
    if (S.phase === 'sew') {
      const src = S.bot ? handsBot('good', st, h) : inp; eff.hold = src.hold && S.foot > .7; eff.steer = src.steer; const was = st.auto; sewStep(st, eff, h); a = st.a; if (st.v > .01) S.idle = S.t; if (st.auto && !was) drop();
      if (st.n > S.n) { S.n = st.n; stitched(st); } S.ph = st.ph; S.turns = st.n; if (st.done) closed();
    } else if (S.phase !== 'in') S.ph = damp(S.ph, .5, 9, h);
    if (S.phase === 'in') S.ph = damp(S.ph, .5, 9, h);
    // форма ткани: складка перед лапкой растёт с ходом, заломы — от скорости поворота, палец прижимает
    const m = S.cur, rho = st.yaw - m.theta(a), w = clamp((rho - S.rho) / h / 1.3, -1, 1); S.rho = rho; W.tw = damp(W.tw, S.phase === 'in' ? 0 : Math.abs(w), Math.abs(w) > W.tw ? 9 : 3.2, h); if (Math.abs(w) > .1) W.ts = damp(W.ts, Math.sign(w), 8, h);
    W.a = a; W.off = st.off; W.yaw = st.yaw; W.v = st.v; W.foot = S.foot; W.gather = damp(W.gather, S.phase === 'sew' ? .38 + .62 * st.v : .15, 7, h); W.push = feed(st.ph); W.fk = damp(W.fk, inp.hold && !st.auto ? 1 : 0, inp.hold ? 16 : 9, h); if (S.tx != null) { W.fx = damp(W.fx, S.tx, 24, h); W.fz = damp(W.fz, S.tz, 24, h); } W.sew = st.a; W.t = S.t;
    if (S.old) S.old.gone += h;
    if (S.tutorial && S.phase === 'sew' && !S.touched && !S.hinted) { S.hinted = true; const x = ctx.stage.w * LOOK.mark.at[0], y = ctx.stage.h * LOOK.mark.at[1]; ctx.ui?.hint?.({ kind: 'hold', from: { x, y }, to: { x: x + 60, y } }); } void F;
  }
  /** Один стежок: звук, вибрация, серия; каждый четвёртый ровный — нота выше предыдущей и искра. */
  function stitched(st) {
    ctx.audio?.play('stitch', { gain: .5 + .3 * st.v, rate: .96 + .08 * (st.n & 1) }); if (!S.bot) ctx.haptic?.('stitch'); const F = FEEL.sew, g = clamp(st.streak / F.gold); S.cur.gild(st.n, g); gild(g);
    if (st.streak && st.streak % F.chime === 0) { ctx.audio?.play('perfect', { n: st.streak / F.chime - 1, gain: .55 }); if (!S.bot) ctx.stage.fx?.sparkle?.(v.set(0, .006, -.006), { n: 5, color: '#ffd27a', size: .010, spread: .030 }); }
  }
  function popped(i, from) { ctx.audio?.play('pin', { gain: .8, rate: 1 + .05 * (i % 4) }); if (!S.bot) ctx.haptic?.('tick'); ctx.stage.fx?.sparkle?.(from, { n: 4, color: '#fff1cf', size: .008, spread: .025 }); }
  /** Шов закончен: нитка обрезана, по строчке пробегает свет, ткань уезжает из-под лапки, въезжает следующая. */
  function closed() {
    const m = S.cur, st = S.st, more = S.k + 1 < S.seams.length; S.phase = 'out'; drop(); S.sum += st.acc * st.L; S.len += st.L; log('event', 'sew.seam', m.id + ' acc=' + st.acc.toFixed(2)); ctx.audio?.play('sew_off'); S.footTo = 0;
    later(LOOK.snip, () => { S.cutAt = S.t; S.tail = true; ctx.audio?.play('snip', { rate: 1.15 }); ctx.audio?.play(st.acc > .85 ? 'perfect' : 'pop', { n: 7 }); ctx.haptic?.('big'); m.shine = S.t; ctx.stage.rig.nudge(.2); });
    later(LOOK.snip + .22, () => { m.gone = 0; S.old = m; ctx.audio?.play('whoosh', { gain: .7 }); }); if (more) later(LOOK.snip + .22 + LOOK.next, () => begin(S.k + 1)); later(LOOK.snip + .22 + LOOK.out, () => { m.group.visible = false; if (S.old === m) S.old = null; if (!more) finish(); });
  }
  function finish() { const r = S.resolve, acc = S.len ? clamp(S.sum / S.len) : 0; S.phase = 'done'; S.resolve = null; ctx.garment.setState?.('sewn', { dur: .9 }); r?.({ acc }); } // сшито: булавки и мел с платья ушли

  const tmp = { x: 0, y: 0, z: 0 }; function surfaceAt(m, p, q, lat, s, out = tmp) { return m.point(p, q, lat, s, out); }
  /** Картинка кадра: машинка, ткань, нить, метка. */
  function draw(dt) {
    const st = S.st, m = S.cur; mach.pose(S.ph, S.turns, S.foot, st.v, S.phase === 'sew' ? feed(st.ph) : 0); mach.body.position.y = st.v * .00012 * Math.sin(S.ph * TAU);
    if (S.old && S.old !== m) S.old.update(W, S.old.st.L + LOOK.far * 1.25 * (S.old.gone / LOOK.out) ** 2, S.t, false); m.update(W, S.phase === 'out' && S.old === m ? st.L + LOOK.far * 1.25 * (m.gone / LOOK.out) ** 2 : W.a, S.t, true);
    pins.step(dt * S.warp, m, W, S.phase === 'sew' || S.phase === 'out', popped, surfaceAt); thread(m, st); S.loop?.set?.({ gain: .55 * st.v, rate: FEEL.sew.rate / 8 * lerp(.45, 1, st.v) }); pins.sync();
    const k = (S.phase === 'sew' && !inp.hold && !S.bot && st.v < .02 && !st.auto) ? smooth(.05, .40, S.t - S.idle) : 0; mark.visible = k > .01; if (mark.visible) { if (table(ctx.stage.w * LOOK.mark.at[0], ctx.stage.h * LOOK.mark.at[1])) mark.position.set(hit.x + .0055 * Math.sin(S.t * 2.6), .013, hit.z); mark.material.opacity = k * (.80 + .2 * Math.sin(S.t * 3.1)); mark.scale.setScalar(1 + .035 * Math.sin(S.t * 3.1)); }
  }
  /** Нить: катушка → направитель → регулятор → рычаг → иглодержатель → ушко → последний прокол. */
  function thread(m, st) {
    const T = live, q = mach.state, e = mach.exit, g = mach.guide, d = mach.dial, cut = S.t - S.cutAt; T.begin(); T.line(e.x, e.y + .004 * Math.sin(S.turns * .7), e.z, g.x, g.y, g.z, 7, .0030); T.line(g.x, g.y, g.z, d.x - .0050, d.y + .0040, d.z, 5, 0); T.line(d.x - .0050, d.y + .0040, d.z, q.lever.x, q.lever.y, q.lever.z, 8, .0010 + .0100 * smooth(.012, -.012, q.lever.y - MACHINE.lever.y));
    const y1 = q.tip + .0385; T.line(q.lever.x, q.lever.y, q.lever.z, .0012, .0625, .0262, 7, 0); T.line(.0012, .0625, .0262, .0012, y1, .0052, 6, 0); T.line(.0012, y1, .0052, q.eye.x, q.eye.y, q.eye.z + .0004, 5, 0);
    if (S.tail) { const k = Math.exp(-Math.max(0, cut) * 7); T.line(q.eye.x, q.eye.y, q.eye.z, -.0055 * (1 - k), Math.max(.0046, q.eye.y - .013) + .005 * k, -.015, 6, .0022); } else { const h = m.hole(st.n); T.line(q.eye.x, q.eye.y, q.eye.z, h.x, h.y, h.z, 6, S.phase === 'in' ? .001 : .0012 * (1 - st.v)); } T.end();
  }

  function auto() { if (!S) return; S.bot = true; drop(); S.touched = true; ctx.ui?.hint?.(null); if (S.phase === 'sew') S.footTo = 1; }
  function pace() { S.paced = true; let t = 0; for (let i = S.k; i < S.seams.length; i++) { const q = S.seams[i].st; t += (q.L - q.a) / (FEEL.sew.stitch * FEEL.sew.rate) + .6 + LOOK.in + LOOK.snip + LOOK.next; } S.warp = Math.max(1, t / LOOK.auto); }
  function leave(quiet) { if (!S) return; const s = S; S = null; inp.hold = false; document.removeEventListener('visibilitychange', drop); removeEventListener('blur', drop); s.loop?.stop?.(); ctx.ui?.hint?.(null); for (const m of s.seams) m.dispose(); s.papers?.traverse((o) => { o.geometry?.dispose(); o.userData.free?.(); o.material?.dispose(); }); s.papers?.removeFromParent(); G.removeFromParent(); if (!quiet) ctx.stage.root.visible = true; s.resolve?.({ acc: s.len ? clamp(s.sum / s.len) : 0 }); }
  const api = { enter, pointer, update, auto, leave, perf: {}, state: () => (S ? { phase: S.phase, seam: S.k, s: S.st && +S.st.s.toFixed(3), acc: S.st && +S.st.acc.toFixed(3), off: S.st && +(S.st.off * 1000).toFixed(2), v: S.st && +S.st.v.toFixed(2), ph: +S.ph.toFixed(2), n: S.n, streak: S.st?.streak, hold: inp.hold, steer: +inp.steer.toFixed(2), auto: S.st?.auto, px: S.px } : null), get _S() { return S; }, W };
  return api;
}

// ───────────────────────────── ткань под иглой ─────────────────────────────

/** Высота ткани в точке мира (x, z). wv — волна ткани здесь, lat — увод от шва, s — путь по шву. */
function heightAt(x, z, wv, lat, s, w) {
  const Y = LOOK.cloth.y, r = Math.sqrt(x * x + z * z), D = LOOK.fold; let h = Y + wv * smooth(.026, .105, r);
  if (x > -.07 && x < .07 && z > .004 && z < .10) { const gx = x / D.x, g1 = (z - D.z + .0034 * w.push) / D.w, g2 = (z - D.z - .025) / .015; h += (D.amp * Math.exp(-g1 * g1) + D.amp * .50 * w.v * Math.exp(-g2 * g2)) * Math.exp(-gx * gx) * w.gather; }
  if (w.tw > .02 && r > .02 && r < .30) { const p = Math.atan2(x, z); h += w.tw * .0068 * (.5 + .5 * Math.sin(p * 7 + r * 38 * w.ts)) * smooth(.020, .055, r) * Math.exp(-r / .10); }
  if (w.fk > .01) { const F = LOOK.finger, fx = x - w.fx, fz = z - w.fz, d = Math.sqrt(fx * fx + fz * fz); if (d < .105) { const e = Math.exp(-d * d / (2 * F.r * F.r)), b = (d - F.rim) / .0150; h = lerp(h, Y - .0006, w.fk * e) + w.fk * F.amp * Math.exp(-b * b); } }
  if (x > .07 && z > .01 && z < .09) { const C = MACHINE.cushion, dx = x - C.x, dz = z - C.z, d = Math.sqrt(dx * dx + dz * dz); if (d < .040) h = Math.max(h, .0265 * smooth(.039, .017, d)); } // резко повернул — ткань наползает на игольницу, а не проходит сквозь неё
  if (z > -.024 && z < .030 && x > -.016 && x < .016) h = lerp(h, Y, smooth(.0155, .0085, Math.abs(x)) * smooth(-.024, -.013, z) * smooth(.030, .0205, z) * w.foot);
  if (lat < .02 && lat > -.02 && s < w.sew) { const e = Math.exp(-lat * lat / 1.1e-5); h += (.0013 * Math.sin(s * 310 + lat * 60) * (1 - e) * Math.exp(-lat * lat / 9e-5) - .0009 * e) * smooth(0, .02, w.sew - s); }
  return h;
}

/** Один шов: ткань по его изгибам, мел, стежки. Материал ткани — координаты (p, q): q вдоль шва к игроку, p вправо. */
function buildSeam(seam, id, M, seed) {
  const L0 = LOOK.cloth, fab = byId(FABRICS, id) || FABRICS[0], st = sewNew(seam.curv, seam.length, { seed }), L = st.L, ds = L0.step, i0 = -Math.round(L0.head / ds), n = Math.round((L + L0.tail) / ds) - i0 + 1, s0 = i0 * ds, th = new Float32Array(n), cp = new Float32Array(n), cq = new Float32Array(n), group = new THREE.Group(), thread = threadFor(fab), base = new THREE.Color(thread);
  { const z = -i0; for (let i = z + 1; i < n; i++) { const k = (i - .5 - z) * ds; th[i] = th[i - 1] + (k < L ? curvAt(st, k) : 0) * ds; const m = (th[i] + th[i - 1]) / 2; cp[i] = cp[i - 1] + Math.sin(m) * ds; cq[i] = cq[i - 1] + Math.cos(m) * ds; } for (let i = z - 1; i >= 0; i--) { th[i] = 0; cp[i] = 0; cq[i] = cq[i + 1] - ds; } }
  const at = (f, s) => { const u = clamp((s - s0) / ds, 0, n - 1.001), i = Math.floor(u); return f[i] + (f[i + 1] - f[i]) * (u - i); }, theta = (s) => at(th, s), end = s0 + (n - 1) * ds;
  /** Точка линии шва и продолжение за концами. */
  const line = (s, o) => { const q = clamp(s, s0, end), t = theta(q), d = s - q; o.p = at(cp, q) + Math.sin(t) * d; o.q = at(cq, q) + Math.cos(t) * d; o.t = t; return o; }, lo = { p: 0, q: 0, t: 0 };
  // ── раскрой куска: справа припуск вдоль шва, слева плавный край
  const loop = { x: [], y: [], n: 0 }, put = (p, q) => { loop.x.push(p); loop.y.push(-q); loop.n++; }, run = (a, b, c, d) => { const m = Math.max(1, Math.round(Math.hypot(c - a, d - b) / L0.cell)); for (let i = 1; i < m; i++) put(lerp(a, c, i / m), lerp(b, d, i / m)); }; let pl = 1e9; for (let i = 0; i < n; i++) pl = Math.min(pl, cp[i]); pl -= L0.left;
  for (let i = 0; i < n; i++) put(cp[i] + Math.cos(th[i]) * L0.right, cq[i] - Math.sin(th[i]) * L0.right); const ex = loop.x[n - 1], ey = -loop.y[n - 1], bx = loop.x[0], by = -loop.y[0], side = [[pl + .012, ey - .004], [pl - .004, lerp(by, ey, .66)], [pl + .004, lerp(by, ey, .33)], [pl + .010, by + .004]]; { const c = Math.cos(th[n - 1]), t = Math.sin(th[n - 1]), a = [cp[n - 1] - c * .024, cq[n - 1] + t * .024]; run(ex, ey, ...a); put(...a); side[0][1] = Math.min(ey - .004, a[1] - .002); side[0][0] = Math.min(side[0][0], a[0] - .02); run(...a, ...side[0]); put(...side[0]); }
  { const c = new THREE.CatmullRomCurve3(side.map(([a, b]) => new THREE.Vector3(a, b, 0))), m = Math.round(c.getLength() / L0.cell); for (let i = 1; i <= m; i++) { const q = c.getPointAt(i / m); put(q.x, q.y); } } run(...side[3], cp[0] - .024, cq[0]); put(cp[0] - .024, cq[0]); run(cp[0] - .024, cq[0], bx, by);
  const R = LOOK.rows, rows = R.map((lat) => { const o = { x: new Float32Array(n - 2), y: new Float32Array(n - 2), n: n - 2 }; for (let i = 0; i < n - 2; i++) { const j = i + 1; o.x[i] = cp[j] + Math.cos(th[j]) * lat; o.y[i] = -(cq[j] - Math.sin(th[j]) * lat); } return o; });
  const F = fillRegion([loop, ...rows], (x, y) => inPoly(loop, x, y), L0.cell, seed + 3), mat = M.fabric(id); if (mat.userData.u) mat.userData.u.raw = 0; const cm = new ClothMesh(F.n, F.idx, mat), N = F.n, folds = relief(seed * 5 + fab.id.length, L0.wave), wave = (p, q) => folds(p * 1.25, q * .42), wv = new Float32Array(N), lat = new Float32Array(N).fill(1), ss = new Float32Array(N), qv = new Float32Array(N), qa = by, qb = ey;
  for (let i = 0; i < N; i++) { const p = F.x[i], q = -F.y[i]; qv[i] = q; wv[i] = wave(p, q); cm.U.array[i * 2] = p * L0.uv; cm.U.array[i * 2 + 1] = q * L0.uv; cm.V.array[i * 2] = clamp((p - pl) / (L0.left + L0.right + .05)); cm.V.array[i * 2 + 1] = clamp((q - qa) / (qb - qa)); cm.A.array[i * 4 + 1] = .05; cm.A.array[i * 4 + 2] = .74 + .26 * smooth(-.0002, L0.wave * .42, wv[i]); }
  R.forEach((l, j) => { for (let i = 0; i < n - 2; i++) { const o = loop.n + j * (n - 2) + i; lat[o] = l; ss[o] = s0 + (i + 1) * ds; } });
  const low = M.fabric(id); low.color.lerp(new THREE.Color(lum(fab.color) > .42 ? '#d98f93' : '#fff4e6'), .40).multiplyScalar(.84); if (low.userData.u) low.userData.u.raw = 0; const g2 = new THREE.BufferGeometry(); for (const k of ['normal', 'tangent', 'uv', 'uv1', 'aux']) g2.setAttribute(k, cm.geo.attributes[k]); g2.setIndex(cm.geo.index); const P2 = new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage); g2.setAttribute('position', P2); const under = new THREE.Mesh(g2, low), lap = new Float32Array(loop.n * 2); under.frustumCulled = false; under.castShadow = true; { let ar = 0; const m = loop.n; for (let i = 0; i < m; i++) { const j = (i + 1) % m; ar += loop.x[i] * loop.y[j] - loop.x[j] * loop.y[i]; } const sg = Math.sign(ar) * L0.lap; for (let i = 0; i < m; i++) { const a = (i + m - 2) % m, b = (i + 2) % m, x = loop.x[b] - loop.x[a], y = loop.y[b] - loop.y[a], l = Math.hypot(x, y) || 1; lap[i * 2] = y / l * sg; lap[i * 2 + 1] = x / l * sg; } } under.receiveShadow = true; group.add(cm.mesh, under);
  // ── мел на рядах −4, 0, +4 мм: лежит на тех же вершинах
  const mid = R.indexOf(0), cr = [mid - 1, mid, mid + 1], ca = Float32Array.from({ length: n - 2 }, (_, i) => s0 + (i + 1) * ds), chalk = ribbon(n - 2, 3, ca, chalkMaterial(inkFor(fab), .00130, 0, .0105, .30, haloFor(fab))), CU = chalk.material.uniforms; { const V = chalk.geometry.attributes.aV.array; for (let i = 0; i < n - 2; i++) for (let j = 0; j < 3; j++) V[i * 3 + j] = (j - 1) * .004; } CU.uDraw.value = L + .002; group.add(chalk);
  // ── стежки: нить с тенью и проколами
  const C = FEEL.sew.stitch, cnt = st.N + 1, S0 = LOOK.stitch, seg = new THREE.CapsuleGeometry(S0.r, C - S0.gap * 2 - S0.r * 2, 3, 8).rotateX(Math.PI / 2), sm = new THREE.InstancedMesh(seg, stitchMaterial(base), cnt), sh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), stitchShade(), cnt); sm.frustumCulled = sh.frustumCulled = false; sm.count = sh.count = 0; sm.castShadow = false; sm.receiveShadow = true; sh.renderOrder = 2; group.add(sh, sm);
  const gold = new Float32Array(cnt + 1), aG = new THREE.InstancedBufferAttribute(new Float32Array(cnt), 1).setUsage(THREE.DynamicDrawUsage); seg.setAttribute('aGold', aG); const o1 = { x: 0, y: 0, z: 0 }, o2 = { x: 0, y: 0, z: 0 }, m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(); let c = 1, s = 0, px = 0, py = 0, w = { v: 0, tw: 0, ts: 1, foot: 0, gather: 0, push: 0, fk: 0, sew: 0 }, first = true;
  /** Материал → мир при текущем положении ткани. */
  const point = (p, q, l, sv, o) => { const dx = p - px, dy = q - py, x = dx * c + dy * s, z = -dx * s + dy * c; o.x = x; o.z = z; o.y = heightAt(x, z, wave(p, q), l, sv, w); return o; };
  const holeAt = (i, o) => { const a = i * C; line(a, lo); const f = i ? st.hits[Math.min(i, st.N + 1)] : 0; return point(lo.p + Math.cos(lo.t) * f, lo.q - Math.sin(lo.t) * f, 0, a, o); };
  const self = {
    id: seam.id, st, group, thread, ink: inkFor(fab), theta, L, gone: 0, shine: -9, point, line, hole: (i) => holeAt(i, o1), gild(i, g) { gold[Math.min(cnt, i)] = g; },
    /** Кадр ткани: a — сколько подано (может быть и до начала, и после конца шва), w — общая форма. */
    update(W, a, t, own) {
      w = own ? W : (self.idle = self.idle || { ...W, v: 0, tw: 0, fk: 0, foot: 0, gather: 0, sew: L }); line(a, lo); const off = own ? W.off : st.off, rho = (own ? W.yaw : st.yaw) - lo.t; c = Math.cos(rho); s = Math.sin(rho); px = lo.p + Math.cos(lo.t) * off; py = lo.q - Math.sin(lo.t) * off;
      const P = cm.P.array, T = cm.T.array, x0 = F.x; for (let i = 0; i < N; i++) { const dx = x0[i] - px, dy = qv[i] - py, x = dx * c + dy * s, z = -dx * s + dy * c; P[i * 3] = x; P[i * 3 + 1] = heightAt(x, z, wv[i], lat[i], ss[i], w); P[i * 3 + 2] = z; T[i * 4] = s; T[i * 4 + 2] = c; } const Q = P2.array; for (let i = 0; i < N * 3; i += 3) { Q[i] = P[i]; Q[i + 1] = P[i + 1] - .0014; Q[i + 2] = P[i + 2]; } for (let i = 0; i < loop.n; i++) { const a = lap[i * 2], b = lap[i * 2 + 1]; Q[i * 3] += a * c + b * s; Q[i * 3 + 2] += b * c - a * s; } P2.needsUpdate = true; cm.normals(); cm.P.needsUpdate = cm.T.needsUpdate = true;
      const H = cm.N.array, K = chalk.geometry.attributes.position.array; for (let j = 0; j < 3; j++) { const b = loop.n + cr[j] * (n - 2); for (let i = 0; i < n - 2; i++) { const q = (b + i) * 3, o = (i * 3 + j) * 3; K[o] = P[q] + H[q] * .0003; K[o + 1] = P[q + 1] + H[q + 1] * .0003; K[o + 2] = P[q + 2] + H[q + 2] * .0003; } } chalk.geometry.attributes.position.needsUpdate = true; if (first) { chalk.geometry.attributes.aV.needsUpdate = true; first = false; } CU.uHead.value = Math.max(0, own ? st.a : L); CU.uTime.value = t; CU.uIdle.value = own && st.v < .05 && !st.done ? 1 : damp(CU.uIdle.value, 0, 8, .016);
      const k = Math.min(st.n, st.N); sm.count = sh.count = k; if (k) { holeAt(0, o1); const run = (t - self.shine) * L * 2.1; for (let i = 1; i <= k; i++) { holeAt(i, o2); Z.set(o2.x - o1.x, o2.y - o1.y, o2.z - o1.z); const l = Z.length() || 1e-6; Z.multiplyScalar(1 / l); X.set(Z.z, 0, -Z.x).normalize(); Y.crossVectors(Z, X); const mx = (o1.x + o2.x) / 2, my = (o1.y + o2.y) / 2, mz = (o1.z + o2.z) / 2, q = l / C; m4.makeBasis(X, Y, Z.multiplyScalar(q)); m4.setPosition(mx, my + .00062, mz); sm.setMatrixAt(i - 1, m4); X.multiplyScalar(.0052); Z.multiplyScalar(C * 1.30); m4.makeBasis(X, Y, Z); m4.setPosition(mx + .0005, my + .00022, mz + .0002); sh.setMatrixAt(i - 1, m4); const b = Math.exp(-(((i * C - run) / .030) ** 2)); aG.array[i - 1] = Math.max(gold[i], b) + b; o1.x = o2.x; o1.y = o2.y; o1.z = o2.z; } sm.instanceMatrix.needsUpdate = sh.instanceMatrix.needsUpdate = aG.needsUpdate = true; }
    },
    dispose() { group.removeFromParent(); cm.dispose(); g2.dispose(); for (const x of [mat, low]) { x.dispose(); x.userData.depth?.dispose?.(); } chalk.geometry.dispose(); chalk.material.dispose(); seg.dispose(); sm.material.dispose(); sm.dispose(); sh.geometry.dispose(); sh.dispose(); },
  }; return self;
}
/** Кручёная нить: aGold 0..1 — сколько в стежке золота (настоящий металл, а не краска), больше 1 — по нему бежит свет. */
function stitchMaterial(base) {
  const m = new THREE.MeshStandardMaterial({ color: base, roughness: .5 }), u = { uGold: { value: GOLD } }; m.customProgramCacheKey = () => 'twirl.stitch'; m.onBeforeCompile = (s) => {
    s.uniforms.uGold = u.uGold; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGold; varying float vGold; varying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGold = aGold; vL = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uGold; varying float vGold; varying vec3 vL;').replace('#include <color_fragment>', '#include <color_fragment>\nfloat gd = clamp( vGold, 0., 1. ), tw = .5 + .5 * sin( vL.z * 5200. + atan( vL.y, vL.x ) ); diffuseColor.rgb = mix( diffuseColor.rgb, uGold, gd ) * mix( .66, 1.06, tw );')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, .26, gd );').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, .74, gd );').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGold * ( .10 * gd + 2.6 * max( 0., vGold - 1. ) );'); };
  return m;
}
let _shade = null;
/** Тень от нити и прокол в начале стежка. */
function stitchShade() { return _shade || (_shade = new THREE.MeshBasicMaterial({ color: '#1c0c10', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, alphaMap: picture(32, 64, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const blob = (x, y, rx, ry, a) => { g.save(); g.translate(x, y); g.scale(rx, ry); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1), v = Math.round(255 * a); q.addColorStop(0, `rgba(${v},${v},${v},1)`); q.addColorStop(.45, `rgba(${v},${v},${v},.7)`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); }; g.globalCompositeOperation = 'lighter'; blob(w / 2, h / 2, w * .46, h * .46, .62); blob(w / 2, h * .10, w * .26, h * .075, 1); blob(w / 2, h * .90, w * .26, h * .075, 1); }) })); }

// ───────────────────────────── булавки ─────────────────────────────

/** Булавки поперёк шва: перед лапкой выскакивают и втыкаются в игольницу. */
function createPins(M, max) {
  const group = new THREE.Group(), sh = new THREE.InstancedMesh(pinShaft(), M.prop('steel'), max), hd = new THREE.InstancedMesh(pinHead(), new THREE.MeshPhysicalMaterial({ roughness: .18, clearcoat: 1 }), max), list = Array.from({ length: max }, () => ({ on: 0, m: null, s: 0, t: 0, i: 0, q0: new THREE.Quaternion(), p0: new THREE.Vector3(), q1: new THREE.Quaternion(), p1: new THREE.Vector3(), q: new THREE.Quaternion(), p: new THREE.Vector3() })), hue = ['#fff0dc', '#e4476a', '#f5b93f', '#fff0dc', '#6d9be0', '#e4476a'], m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), nil = new THREE.Vector3(0, 0, 0), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), spin = new THREE.Quaternion(), col = new THREE.Color(), a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 }, lo = { p: 0, q: 0, t: 0 }; let used = 0, dirty = true;
  sh.frustumCulled = hd.frustumCulled = false; sh.castShadow = hd.castShadow = true; group.add(sh, hd); for (let i = 0; i < max; i++) hd.setColorAt(i, col.set(hue[i % hue.length]));
  return {
    group, reset() { used = 0; for (const p of list) p.on = 0; dirty = true; },
    /** Заколоть новый шов. */
    lay(m, top) { const P = LOOK.pin; for (let s = P.from; s < m.L * .86 && used < max; s += P.every) { const p = list[used]; p.on = 1; p.m = m; p.s = s; p.i = used++; p.t = 0; const j = p.i, an = j * 2.4, r = .0045 + .0125 * Math.sqrt((j % 14) / 14), c = MACHINE.cushion, x = Math.cos(an) * r, z = Math.sin(an) * r; p.p1.set(c.x + x, .0006 + c.k * top(x / c.k, z / c.k) - .0022, c.z + z); d.set(x * 26, 1, z * 26).normalize(); p.q1.setFromUnitVectors(up, d); } dirty = true; },
    step(h, m, W, live, pop, at) {
      const P = LOOK.pin; for (const p of list) {
        if (p.on === 1) { if (p.m !== m) { p.on = 0; continue; } m.line(p.s, lo); const cx = Math.cos(lo.t), sx = Math.sin(lo.t), hr = .0125, tl = hr - PIN.len; at(m, lo.p + cx * hr, lo.q - sx * hr, 1, 0, a); at(m, lo.p + cx * tl, lo.q - sx * tl, 1, 0, b); d.set(a.x - b.x, a.y - b.y, a.z - b.z).normalize(); p.q.setFromUnitVectors(up, d); p.p.set(b.x, b.y + .0011, b.z); dirty = true; if (live && p.s - W.a < P.pop) { p.on = 2; p.t = 0; p.p0.copy(p.p); p.q0.copy(p.q); pop(p.i, p.p0); } }
        else if (p.on === 2) { p.t = Math.min(1, p.t + h / P.fly); const u = p.t, e = u < .5 ? 2 * u * u : 1 - (1 - u) * (1 - u) * 2; p.p.lerpVectors(p.p0, p.p1, e); p.p.y += Math.sin(Math.PI * u) * P.arc + (1 - u) * u * .02; p.q.slerpQuaternions(p.q0, p.q1, smooth(.1, .85, u)); spin.setFromAxisAngle(d.set(0, 0, 1), Math.sin(Math.PI * u) * 2.2); p.q.premultiply(spin); dirty = true; if (u >= 1) { p.on = 3; p.p.copy(p.p1); p.q.copy(p.q1); } }
      }
    },
    sync() { if (!dirty) return; dirty = false; for (let i = 0; i < max; i++) { const p = list[i]; m4.compose(p.p, p.q, p.on ? one : nil); sh.setMatrixAt(i, m4); hd.setMatrixAt(i, m4); } sh.instanceMatrix.needsUpdate = hd.instanceMatrix.needsUpdate = true; },
  };
}

/** Меловая метка: кружок для пальца и стрелки влево-вправо — держи и веди. */
function fingerMark() {
  const t = picture(512, 192, (g, w, h) => { g.clearRect(0, 0, w, h); g.lineCap = g.lineJoin = 'round'; const draw = (c, lw) => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(w / 2, h / 2, 62, 0, TAU); g.stroke(); for (const k of [-1, 1]) for (const [x, a] of [[118, 1], [156, .75]]) { g.globalAlpha = a; g.beginPath(); g.moveTo(w / 2 + k * (x - 12), h / 2 - 30); g.lineTo(w / 2 + k * (x + 14), h / 2); g.lineTo(w / 2 + k * (x - 12), h / 2 + 30); g.stroke(); g.globalAlpha = 1; } }; g.shadowColor = 'rgba(40,14,24,.55)'; g.shadowBlur = 14; draw('rgba(60,22,36,.35)', 17); g.shadowBlur = 0; draw('#fffaf0', 10); }, true);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, .375).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false })); m.geometry.scale(LOOK.mark.w, 1, LOOK.mark.w); m.rotation.y = LOOK.view.az; m.renderOrder = 6; m.visible = false; return m;
}
