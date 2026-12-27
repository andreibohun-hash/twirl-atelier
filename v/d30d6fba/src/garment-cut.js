// garment-cut.js — выкройки и швы: плоские детали из текущей формы платья. Чистые функции без three.
// Координаты — метры стола: x вправо, y вверх (к горловине), начало — центр детали; контур против часовой, замкнут, шаг ~1 см.
// Контур режет палец, поэтому он гладкий; вытачки и долевая — не в контуре, а в marks (их рисуют мелом).
import { TAU, clamp, lerp, smooth } from './util.js';
import { hemOf, slopeOf, shoulderOf, levels } from './garment-form.js';

/** Мерки фигуры по умолчанию (м): обхваты и длины. Уточняются по fit.json. */
export const MEASURE = { bust: .88, waist: .66, hips: .92, shoulders: .38, nape: .40, arm: .56, biceps: .27, wrist: .165 };
const STEP = .010;   // шаг точек контура, м

/** Перо: линии и кривые Безье, разложенные в точки. */
function pen() {
  const p = [];
  const put = (x, y) => { const l = p[p.length - 1]; if (!l || Math.hypot(l[0] - x, l[1] - y) > 1e-4) p.push([x, y]); };
  const seg = (f, len) => { const n = Math.max(2, Math.round(len / STEP)); for (let i = 1; i <= n; i++) put(...f(i / n)); };
  return {
    p,
    M(x, y) { put(x, y); return this; },
    L(x, y) { const [a, b] = p[p.length - 1]; seg((t) => [lerp(a, x, t), lerp(b, y, t)], Math.hypot(x - a, y - b)); return this; },
    C(x1, y1, x2, y2, x, y) { const [a, b] = p[p.length - 1]; const f = (t) => { const s = 1 - t; return [s * s * s * a + 3 * s * s * t * x1 + 3 * s * t * t * x2 + t * t * t * x, s * s * s * b + 3 * s * s * t * y1 + 3 * s * t * t * y2 + t * t * t * y]; }; seg(f, (Math.hypot(x1 - a, y1 - b) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x - x2, y - y2) + Math.hypot(x - a, y - b)) / 2); return this; },
  };
}
/** Половина контура (x ≥ 0, снизу вверх) → целая симметричная деталь против часовой. */
function mirror(half) { const l = half.slice().reverse().filter((q) => q[0] > 1e-4).map(([x, y]) => [-x, y]); return half.concat(l); }
function finish(id, copies, pts, extra = {}) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, mv = (a) => a.map(([x, y]) => [+(x - cx).toFixed(4), +(y - cy).toFixed(4)]);
  let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const out = mv(area < 0 ? pts.slice().reverse() : pts); const a = out[0], z = out[out.length - 1]; if (Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-3) out.pop();
  return { id, copies, pts: out, closed: true, size: [+(x1 - x0).toFixed(4), +(y1 - y0).toFixed(4)], marks: (extra.marks || []).map(mv), grain: [[0, +((y1 - y0) * .28).toFixed(4)], [0, +(-(y1 - y0) * .28).toFixed(4)]], part: extra.part || 'skirt' };
}

/** Перед или спинка лифа. Талия внизу (y = 0), горловина сверху. */
function bodice(S, m, back) {
  const cov = shoulderOf(S), wb = m.bust / 4 + (back ? -.004 : .012), dart = back ? .016 : .024, ww = m.waist / 4 + dart, yArm = m.nape * .50, yS = m.nape * (back ? .985 : .965), d = S.neckDepth;
  const p = pen().M(0, back ? 0 : -.014).C(ww * .5, back ? 0 : -.014, ww * .8, .002, ww, .010);
  p.C(lerp(ww, wb, .2), yArm * .35, wb - .002, yArm * .7, wb, yArm);                                     // бок
  const strapless = () => {                                                                             // бюстье: «сердце» спереди, пологая спинка сзади
    if (back) p.C(wb * .7, yArm - .004, wb * .3, yArm - .022, 0, yArm - .026);
    else { const pk = yArm + .062, dip = yArm + (S.neck === 'heart' ? .026 : S.neck === 'vee' ? .012 : .052) - d * .03; p.C(wb * .90, yArm + .030, wb * .74, pk, wb * .52, pk); p.C(wb * .28, pk, wb * .10, dip + .020, 0, dip); }
  };
  if (cov < .5) strapless();
  else {
    const sx = m.shoulders / 2, nx = lerp(.070, .125, S.neck === 'boat' ? .9 : S.neck === 'round' ? .35 : .1), yN = yS + .032;
    p.C(wb * .80, yArm + .004, sx - .034, yArm + .035, sx - .030, yArm + .085); p.C(sx - .028, yS - .05, sx - .010, yS - .02, sx, yS);   // пройма
    p.L(nx, yN);                                                                                           // плечо
    if (back) p.C(nx * .8, yN - .014, nx * .4, yN - .022, 0, yN - .024);
    else {
      const y = yN - lerp(.06, .22, d);
      if (S.neck === 'vee') p.C(nx * .72, lerp(yN, y, .36), nx * .30, lerp(yN, y, .74), 0, y);
      else if (S.neck === 'round') p.C(nx * 1.0, lerp(yN, y, .62), nx * .55, y, 0, y);
      else if (S.neck === 'boat') p.C(nx * .75, yN - .026, nx * .35, yN - .036 - d * .03, 0, yN - .038 - d * .03);
      else { p.C(nx * 1.02, lerp(yN, y, .55), nx * .98, y + .030, nx * .56, y + .022); p.C(nx * .3, y + .014, nx * .12, y + .002, 0, y - .008); }
    }
  }
  const marks = [-1, 1].map((k) => { const x = k * ww * .52, h = yArm * (back ? .78 : .84); return [[x - dart / 2, .002], [x * (back ? 1 : .96), h], [x + dart / 2, .004]]; });
  return finish(back ? 'back' : 'front', 1, mirror(p.p), { marks, part: 'bodice' });
}

/** Полотнище юбки: клин с дугами талии и подола; у русалки бока изогнуты. gores — на сколько клиньев делится юбка. */
export function goresOf(S) { return S.full < .2 ? 4 : S.full < .62 ? 6 : 8; }
function skirt(S, m, L, id = 'skirt', part = 'skirt') {
  const hem = hemOf(S.len, L), H = L.waist - hem.y, n = goresOf(S), gather = lerp(1.04, 1.9, smooth(.1, 1, S.full)), rw = m.waist / TAU;
  const len = Math.min(H + hem.train * .35, 1.14), rHem = Math.max(m.hips / TAU + .01, rw + slopeOf(S.full) * H * (1 + .45 * S.flareAt) + .045);
  const wt = Math.max(.05, m.waist * lerp(1.06, 1.7, smooth(.3, 1, S.full)) / n / 2), wb = Math.min(.262, TAU * rHem * gather / n / 2), wh = Math.max(wt, m.hips * 1.05 / n / 2);
  const p = pen().M(0, -len - .02 * (wb / .2)), arcB = .026 * (wb / .2), y0 = -len;
  p.C(wb * .4, -len - arcB, wb * .8, y0 - arcB * .35, wb, y0 + arcB * .55);                                    // дуга подола
  const f = S.flareAt, kx = lerp(lerp(wt, wb, .55), wh * .94, f), ky = lerp(-len * .5, -len * .62, f);
  p.C(lerp(wb, kx, .35 + .4 * f), lerp(y0, ky, .45), kx, ky - len * .10, kx, ky);                                  // бок снизу до бедра
  p.C(kx, ky + len * .16, lerp(wt, wh, .9), -len * .14, wt, .006);
  p.C(wt * .6, .001, wt * .3, 0, 0, 0);                                                                      // талия
  return finish(id, n, mirror(p.p), { part });
}
/** Рукав: окат колоколом, низ по длине; у пышного — шире и круче. */
function sleeve(S, m) {
  const t = clamp((S.sleeve - .3) / .7), len = lerp(.055, m.arm - .02, t), puff = S.puff, w = m.biceps * (.56 + .62 * puff), cap = lerp(.105, .128, puff) * (1 - .45 * S.drop), low = lerp(w * .97, m.wrist * (.62 + .9 * puff), smooth(.1, 1, t));
  const p = pen().M(0, -len).L(low * .96, -len + .004);
  p.C(lerp(low, w, .25), lerp(-len, 0, .4), w, -.03, w, 0);
  p.C(w * .82, cap * .10, w * .62, cap * .40, w * .46, cap * .72); p.C(w * .34, cap * .94, w * .16, cap, 0, cap);
  return finish('sleeve', 2, mirror(p.p), { part: 'sleeve' });
}
/** Ярус-оборка: длинная полоса с чуть выгнутым низом (четверть круга ткани). */
function tier(S, m, L) { const w = .27, h = lerp(.12, .19, clamp(S.len)); const p = pen().M(0, -h).C(w * .5, -h, w * .85, -h + .006, w, -h + .018).L(w * .94, .010).C(w * .7, .003, w * .35, 0, 0, 0); return finish('tier', 2 + S.tiers * 2, mirror(p.p), { part: 'skirt' }); }
/** Половинка распашной юбки: передний край уходит мягкой дугой назад. */
function over(S, m, L) {
  const H = Math.min(L.waist - hemOf(S.len, L).y, 1.05) * .86, w = .40;
  const p = pen().M(.02, -H * .62).C(.05, -H * .80, .16, -H * .96, .30, -H).L(w, -H * .985).C(w * .93, -H * .6, w * .78, -H * .2, w * .62, 0).C(w * .45, .006, .16, .006, .05, 0).C(.035, -H * .2, .014, -H * .42, .02, -H * .62);
  return finish('over', 2, p.p, { part: 'over' });
}

/** Все детали платья: сначала те, что приятнее резать руками. fit может быть пустым. */
export function cutPatterns(shape, fit) {
  const L = levels(fit), m = { ...MEASURE, ...((fit && fit.measure) || {}) }, S = shape, out = [bodice(S, m, false), skirt(S, m, L), bodice(S, m, true)];
  if (S.sleeve > .2) out.splice(2, 0, sleeve(S, m)); if (S.over) out.push(over(S, m, L)); if (S.tiers) out.push(tier(S, m, L));
  return out;
}

/** Швы для машинки: длина и кривизна (1/м, знак — куда поворачивать ткань) в 64 точках. Сначала приметные. */
export function cutSeams(shape, fit) {
  const ps = cutPatterns(shape, fit), get = (id) => ps.find((p) => p.id === id), out = [];
  const add = (id, poly) => { if (poly && poly.length > 6) out.push({ id, ...curvOf(poly) }); };
  const side = (p) => { const n = p.pts.length, half = p.pts.slice(0, n >> 1); return half; };
  const f = get('front'), sk = get('skirt'), sl = get('sleeve');
  // Рельеф лифа: S-образная линия через грудь — самый живой шов платья.
  const h = f.size[1], w = f.size[0]; add('princess', Array.from({ length: 64 }, (_, i) => { const t = i / 63; return [w * (.16 + .085 * Math.sin(t * Math.PI * .98) - .05 * Math.sin(t * TAU)), h * (t - .5)]; }));
  add('skirt', side(sk).slice(Math.floor(sk.pts.length * .12)));
  if (sl) add('armhole', sl.pts.filter((q) => q[1] > sl.size[1] / 2 - .12));
  add('hem', Array.from({ length: 64 }, (_, i) => { const a = lerp(-.5, .5, i / 63), R = .55 + .3 * shape.full; return [Math.sin(a) * R, -Math.cos(a) * R + .015 * Math.sin(a * 9)]; }));
  return out;
}
function curvOf(poly) {
  const N = 64, len = [0]; for (let i = 1; i < poly.length; i++) len.push(len[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const total = len[len.length - 1], at = (s) => { let i = 1; while (i < len.length - 1 && len[i] < s) i++; const t = clamp((s - len[i - 1]) / (len[i] - len[i - 1] || 1)); return [lerp(poly[i - 1][0], poly[i][0], t), lerp(poly[i - 1][1], poly[i][1], t)]; };
  const ds = total / (N - 1), e = ds * 2.2, curv = new Float32Array(N);
  for (let i = 0; i < N; i++) { const s = clamp(i * ds, e, total - e), a = at(s - e), b = at(s), c = at(s + e); const t1 = Math.atan2(b[1] - a[1], b[0] - a[0]), t2 = Math.atan2(c[1] - b[1], c[0] - b[0]); let d = t2 - t1; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; curv[i] = d / e; }
  for (let k = 0; k < 3; k++) for (let i = 1, q = curv[0]; i < N - 1; i++) { const v = (q + 2 * curv[i] + curv[i + 1]) / 4; q = curv[i]; curv[i] = v; }
  return { length: +total.toFixed(3), curv };
}
