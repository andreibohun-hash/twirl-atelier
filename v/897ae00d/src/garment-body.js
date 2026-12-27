// garment-body.js — тело для кроя: читает fit.json, держит матрицы «покой → мир» по костям, отдаёт поверхность тела,
// веса, оси рук и опоры для физики. Без three: кости — любые объекты с matrixWorld.elements (в тестах — простые заглушки).
import { TAU, clamp, lerp, smooth } from './util.js';
import { levels } from './garment-form.js';
import { LEG_LEVELS, LEG_N, HIP_D, RY } from './cloth.js';

const N = 64;
const HIPS = { down: .32, step: .022, turn: 32, legTurn: 16, pad: .003, retreat: .05, reach: .16, edge: .08, gain: 1 / .32, fade: .03 };   // живая кожа бёдер: докуда ниже паха, шаг по высоте, точек по кругу таза и бедра, слой над кожей, пределы отступа и выступа опоры, м
const LEG_SOFT = 3;   // проходов сглаживания таблицы ног по высоте
const PIT = { low: .11, high: .06, x: [.05, .26], arm: [.02, .93], step: .007, turn: 112, inside: .008 };    // живая кожа у подмышек: докуда ниже и выше груди берём точки, от и до какого |x|, доля веса руки, шаг по высоте и точек по кругу, запас «под тканью» в покое, м
const NEAR = { x: [.055, .150], low: .03 };                                                             // кожа под бретелями: полоса |x| и запас по высоте, м
const FOOT = { r: .048, heel: .060, toe: .078 };                                                      // стопа: полуширина, сколько за лодыжкой и за пальцами, м
/** Направления таблицы бёдер: «ромбовидный» угол, как в Cloth.collide. */
const HIP_DIR = Float32Array.from({ length: HIP_D * 2 }, (_, i) => { const w = (i >> 1) / HIP_D * 4, q = w | 0, t = w - q, x = [t, 1 - t, -t, t - 1][q], z = [1 - t, -t, t - 1, t][q]; return (i & 1 ? z : x) / Math.hypot(x, z); });
const ROUND = Float32Array.from({ length: 32 }, (_, i) => (i & 1 ? Math.cos : Math.sin)((i >> 1) / 16 * TAU));
const HOLE = { n: 48, bins: 48, hug: .005, pad: .007, soft: 3 };   // пройма: столбцов рукава, точек обвода, где лежит ткань над телом (м), заход рукава на лиф (м), проходов сглаживания
const inv4 = (m) => {                                    // обратная к аффинной 4×4 (по столбцам)
  const [a, b, c, , d, e, f, , g, h, i, , x, y, z] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = 1 / (a * A + b * B + c * C || 1e-9);
  const r = [A * D, (c * h - b * i) * D, (b * f - c * e) * D, 0, B * D, (a * i - c * g) * D, (c * d - a * f) * D, 0, C * D, (b * g - a * h) * D, (a * e - b * d) * D, 0];
  r.push(-(r[0] * x + r[4] * y + r[8] * z), -(r[1] * x + r[5] * y + r[9] * z), -(r[2] * x + r[6] * y + r[10] * z), 1); return r;
};
const SHORT = { hips: 'Hips', spine: 'Spine', spine1: 'Spine1', chest: 'Spine2', neck: 'Neck', head: 'Head' };
for (const [s, n] of [['L', 'Left'], ['R', 'Right']]) for (const [k, v] of [['shoulder', 'Shoulder'], ['arm', 'Arm'], ['fore', 'ForeArm'], ['hand', 'Hand'], ['thigh', 'UpLeg'], ['shin', 'Leg'], ['foot', 'Foot'], ['toe', 'ToeBase']]) SHORT[k + s] = n + v;
const LONG = Object.fromEntries(Object.entries(SHORT).map(([k, v]) => [v, k]));

/** Дополнить неполный fit (заглушки героинь): кости точками, веса — по высоте, руки — трубой. */
function complete(fit) {
  if (fit && fit.skin && fit.rest && fit.armL && fit.armL.r) return fit;
  const f = { ...(fit || {}) }, P = f.bones || {}, B = { hips: [0, .95, 0], spine: [0, 1.05, 0], spine1: [0, 1.16, 0], chest: [0, 1.275, 0], neck: [0, 1.43, 0], head: [0, 1.51, 0], ...P };
  for (const [s, k] of [['L', 1], ['R', -1]]) for (const [n, p] of [['shoulder', [.045, 1.39, 0]], ['arm', [.166, 1.374, 0]], ['fore', [.337, 1.17, 0]], ['hand', [.487, .99, 0]], ['thigh', [.088, .905, 0]], ['shin', [.094, .478, 0]], ['foot', [.097, .1, 0]], ['toe', [.1, .03, .1]]]) if (!B[n + s]) B[n + s] = [p[0] * k, p[1], p[2]];
  f.bones = B; f.names = Object.keys(SHORT).map((k) => SHORT[k]); f.rest = f.names.map((n) => { const p = B[LONG[n]]; return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1]; });
  const ix = (k) => f.names.indexOf(SHORT[k]), band = [['hips', B.hips[1]], ['spine', B.spine[1]], ['spine1', B.spine1[1]], ['chest', B.chest[1]], ['neck', B.neck[1] + .02]];
  const T = f.torso && f.torso.y && f.torso.y.length > 3 ? f.torso : { y: [.78, .86, .95, 1.07, 1.17, 1.23, 1.3, 1.38, 1.42, 1.45], cx: Array(10).fill(0), cz: Array(10).fill(0), r: [.16, .165, .16, .115, .125, .135, .14, .14, .1, .06].flatMap((a) => Array.from({ length: N }, (_, i) => a * (.72 + .28 * Math.abs(Math.sin(i / N * TAU))))) };
  const up = T.y[1] > T.y[0], rows = T.y.length, tr = { y: [], cx: [], cz: [], r: [] }; for (let k = 0; k < rows; k++) { const q = up ? k : rows - 1 - k; tr.y.push(T.y[q]); tr.cx.push(T.cx[q]); tr.cz.push(T.cz[q]); for (let i = 0; i < N; i++) tr.r.push(T.r[q * N + i]); } f.torso = tr;
  const sk = { torso: { b: [], w: [] } }; for (const y of tr.y) for (let i = 0; i < N; i++) { let a = 0; while (a < band.length - 2 && y > band[a + 1][1]) a++; const t = Math.round(255 * smooth(band[a][1], band[a + 1][1], y)); sk.torso.b.push(ix(band[a][0]), ix(band[a + 1][0]), 0, 0); sk.torso.w.push(255 - t, t, 0, 0); }
  for (const [s, k] of [['L', 1], ['R', -1]]) { const A = B['arm' + s], E = B['fore' + s], H = B['hand' + s], la = Math.hypot(E[0] - A[0], E[1] - A[1], E[2] - A[2]), lb = Math.hypot(H[0] - E[0], H[1] - E[1], H[2] - E[2]), m = 16, o = { s: [], p: [], t: [], x: [], z: [], r: [] }, w = { b: [], w: [] };
    for (let q = 0; q < m; q++) { const S = (la + lb) * q / (m - 1), up2 = S < la, a = up2 ? A : E, b = up2 ? E : H, t = up2 ? S / la : (S - la) / lb, d = [0, 1, 2].map((i) => (b[i] - a[i]) / (up2 ? la : lb)); o.s.push(S); o.p.push(...[0, 1, 2].map((i) => lerp(a[i], b[i], t))); o.t.push(...d); const l = Math.hypot(d[0], d[1]) || 1; o.x.push(-d[1] / l * k, d[0] / l * k, 0); o.z.push(0, 0, 1); for (let i = 0; i < N; i++) { o.r.push(lerp(.048, .027, q / (m - 1))); const v = Math.round(255 * smooth(la - .05, la + .05, S)); w.b.push(ix('arm' + s), ix('fore' + s), 0, 0); w.w.push(255 - v, v, 0, 0); } }
    f['arm' + s] = o; sk['arm' + s] = w; }
  f.skin = sk; f.levels = levels({ bones: B }); f.partial = true; return f;
}

export class Body {
  constructor(heroine) {
    const fit = this.fit = complete(heroine && heroine.fit); this.heroine = heroine; this.L = levels(fit); this.partial = !!fit.partial;
    // Кости: по имени из скелета, затем по коротким именам heroine.bones.
    const list = (heroine && heroine.mesh && heroine.mesh.skeleton && heroine.mesh.skeleton.bones) || [], clean = (s) => String(s || '').replace(/^.*?mixamorig\d*[:_]?/i, '').replace(/^.*:/, ''), by = new Map(list.map((b) => [clean(b.name), b])), hb = (heroine && heroine.bones) || {};
    this.nb = fit.names.length; this.nodes = fit.names.map((n) => by.get(n) || hb[LONG[n]] || null); this.inv = new Float32Array(this.nb * 16); fit.rest.forEach((m, i) => this.inv.set(inv4(m), i * 16));
    this.M = new Float32Array(this.nb * 12); this.ix = Object.fromEntries(fit.names.map((n, i) => [LONG[n] || n, i])); this.hip = this.ix.hips; this.update();
    // Торс: радиусы тела и «натянутые» радиусы ткани (выпуклая оболочка: ткань не затекает между грудей и в ложбинку спины).
    const T = fit.torso, rows = this.rows = T.y.length; this.ty = Float32Array.from(T.y); this.cx = Float32Array.from(T.cx); this.cz = Float32Array.from(T.cz); this.r = Float32Array.from(T.r); this.taut = new Float32Array(rows * N);
    for (let k = 0; k < rows; k++) this.taut.set(hullRing(this.r.subarray(k * N, k * N + N)), k * N);
    this.bridge();
    this.bi = Uint8Array.from(fit.skin.torso.b); this.bw = Float32Array.from(fit.skin.torso.w, (v) => v / 255);
    this.arms = {}; for (const s of ['L', 'R']) { const a = fit['arm' + s], k = fit.skin['arm' + s]; this.arms[s] = { n: a.s.length, len: a.s[a.s.length - 1], s: Float32Array.from(a.s), p: Float32Array.from(a.p), t: Float32Array.from(a.t), x: Float32Array.from(a.x), z: Float32Array.from(a.z), r: Float32Array.from(a.r), b: Uint8Array.from(k.b), w: Float32Array.from(k.w, (v) => v / 255) }; }
    this.waistR = this.radius(this.L.waist, .25); this.acc = new Float32Array(this.nb); this.hit = new Int32Array(32); this.hits = 0; this.legCaps();
  }

  /** Под грудью ткань перекидывается мостиком к талии: вертикальная огибающая между грудью и талией. */
  bridge() { const { rows, ty, taut, L } = this, a = ty.findIndex((y) => y >= L.waist + .015), b = ty.findIndex((y) => y >= L.bust + .01); if (a < 0 || b <= a + 1) return; for (let c = 0; c < N; c++) for (let k = a + 1; k < b; k++) { let env = taut[k * N + c]; for (let i = a; i < k; i++) for (let j = b; j > k; j--) { const t = (ty[k] - ty[i]) / (ty[j] - ty[i]), v = lerp(taut[i * N + c], taut[j * N + c], t); if (v > env) env = v; } this.tautTmp = this.tautTmp || taut.slice(); this.tautTmp[k * N + c] = lerp(taut[k * N + c], env, .55); } if (this.tautTmp) { taut.set(this.tautTmp); this.tautTmp = null; } void rows; }

  /** Матрицы «точка покоя → мир» всех костей; звать раз в кадр после heroine.update. */
  update() {
    const { nodes, inv, M, nb } = this; for (let i = 0; i < nb; i++) { const nd = nodes[i], o = i * 12, k = i * 16; if (!nd) { if (!this.seeded) { M[o] = M[o + 4] = M[o + 8] = 1; } continue; } const m = nd.matrixWorld.elements; for (let c = 0; c < 4; c++) { const x = inv[k + c * 4], y = inv[k + c * 4 + 1], z = inv[k + c * 4 + 2], w = c === 3 ? 1 : 0; M[o + c * 3] = m[0] * x + m[4] * y + m[8] * z + m[12] * w; M[o + c * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13] * w; M[o + c * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14] * w; } } this.seeded = true;
  }
  /** Кадр кости (12 чисел, столбцы + сдвиг) без масштаба — для опоры физики. */
  frame(i, out) { const M = this.M, o = i * 12; for (let c = 0; c < 3; c++) { const a = M[o + c * 3], b = M[o + c * 3 + 1], d = M[o + c * 3 + 2], l = 1 / Math.sqrt(a * a + b * b + d * d); out[c * 3] = a * l; out[c * 3 + 1] = b * l; out[c * 3 + 2] = d * l; } out[9] = M[o + 9]; out[10] = M[o + 10]; out[11] = M[o + 11]; return out; }

  row(y) { const { ty, rows } = this; let a = 0, b = rows - 1; if (y <= ty[0]) return 0; if (y >= ty[b]) return rows - 1.0001; while (b - a > 1) { const m = (a + b) >> 1; if (ty[m] <= y) a = m; else b = m; } return a + (y - ty[a]) / (ty[b] - ty[a]); }
  /** Радиус поверхности на высоте y и угле u: taut — натянутая ткань, иначе кожа. */
  radius(y, u, taut = false) { const R = taut ? this.taut : this.r, f = this.row(y), k = f | 0, t = f - k, g = (u - Math.floor(u)) * N, c = g | 0, s = g - c, c1 = (c + 1) % N, q = Math.min(this.rows - 1, k + 1); return lerp(lerp(R[k * N + c], R[k * N + c1], s), lerp(R[q * N + c], R[q * N + c1], s), t); }
  axis(y, o) { const f = this.row(y), k = f | 0, t = f - k, q = Math.min(this.rows - 1, k + 1); o[0] = lerp(this.cx[k], this.cx[q], t); o[1] = lerp(this.cz[k], this.cz[q], t); return o; }
  /** Веса в ячейке торса (y, u) → пишет 4 кости и веса в I, W со сдвигом o. Без выделения памяти: зовётся тысячи раз под пальцем. */
weights(y, u, I, W, o) { this.mixTorso(y, u, 1); this.top4(I, W, o); }
  mixTorso(y, u, m) { const f = this.row(y), k = f | 0, t = f - k, g = (u - Math.floor(u)) * N, c = g | 0, s = g - c, c1 = (c + 1) % N, q = Math.min(this.rows - 1, k + 1), { bi, bw } = this; this.mix(bi, bw, k * N + c, m * (1 - s) * (1 - t)); this.mix(bi, bw, k * N + c1, m * s * (1 - t)); this.mix(bi, bw, q * N + c, m * (1 - s) * t); this.mix(bi, bw, q * N + c1, m * s * t); }
  mix(bi, bw, cell, k) { const A = this.acc, L = this.hit; for (let j = cell * 4, e = j + 4; j < e; j++) { const w = bw[j] * k; if (w > 0) { const b = bi[j]; if (A[b] === 0) L[this.hits++] = b; A[b] += w; } } }
  top4(I, W, o) { const A = this.acc, L = this.hit, n = this.hits; let sum = 0; for (let j = 0; j < 4; j++) { let best = -1, bw = 0; for (let i = 0; i < n; i++) if (A[L[i]] > bw) { bw = A[L[i]]; best = L[i]; } I[o + j] = best < 0 ? 0 : best; W[o + j] = bw; sum += bw; if (best >= 0) A[best] = 0; } for (let i = 0; i < n; i++) A[L[i]] = 0; this.hits = 0; const k = sum > 0 ? 1 / sum : 1; for (let j = 0; j < 4; j++) W[o + j] *= k; }

  /**
   * Пройма: замкнутая линия, по которой кожа руки выходит из натянутого лифа; по ней пришивается рукав. Снимается один раз с сетки героини,
   * у каждой плечи свои. Столбцы рукава разложены по длине линии, как при втачивании: 0 — перёд, .25 — верх плеча, .5 — спина, .75 — подмышка.
   * Без сетки (тесты, заглушки) линию даёт труба руки: где она выходит из торса, а где снаружи с самого начала — её тень на лифе.
   */
  armhole(side) {
    const H = this.holes || (this.holes = {}); if (H[side]) return H[side];
    const n = HOLE.n, m = HOLE.bins, L = this.L, A = this.arms[side], sg = side === 'L' ? 1 : -1, P = [0, 0, 0], Q = [0, 0, 0], aw = [0, 0], pts = [], mesh = this.skinRest(), out = (x, y, z) => { this.axis(y, aw); const a = x - aw[0], b = z - aw[1]; return Math.hypot(a, b) - this.radius(y, Math.atan2(a, b) / TAU, true) - HOLE.hug; };
    if (mesh) { const { p, idx } = mesh, e = new Float32Array(p.length / 3).fill(9); for (let i = 0; i < e.length; i++) { const x = p[i * 3], y = p[i * 3 + 1]; if (x * sg > .06 && x * sg < .28 && y > L.arm - .07 && y < L.neck + .02) e[i] = out(x, y, p[i * 3 + 2]); }
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const i = idx[t + k], j = idx[t + (k + 1) % 3], a = e[i], b = e[j]; if (a > 8 || b > 8 || a < 0 === b < 0) continue; const f = a / (a - b); pts.push([0, 1, 2].map((d) => lerp(p[i * 3 + d], p[j * 3 + d], f))); } }
    if (pts.length < m) { pts.length = 0; for (let c = 0; c < m; c++) { let s = -.02, e = 1; for (let k = 0; k <= 40; k++) { const t = -.02 + k * .005; this.armPoint(side, t, c / m, P, Q); const f = out(P[0], P[1], P[2]); if (e < 0 && f >= 0) s = t; e = f; } this.armPoint(side, s, c / m, P, Q); pts.push(P.slice()); } }
    // внешний обвод точек вокруг середины проймы, сглаженный
    const lo = [0, 1, 2].map((d) => Math.min(...pts.map((q) => q[d]))), hi = [0, 1, 2].map((d) => Math.max(...pts.map((q) => q[d]))), yc = (lo[1] + hi[1]) / 2, zc = (lo[2] + hi[2]) / 2; let o = Array.from({ length: m }, () => null); const far = new Float32Array(m);
    for (const q of pts) { const c = Math.round((Math.atan2(q[1] - yc, q[2] - zc) / TAU + 1) * m) % m, d = Math.hypot(q[1] - yc, q[2] - zc); if (d > far[c]) { far[c] = d; o[c] = q; } }
    o = o.map((q, c) => { if (q) return q; let a = 1, b = 1; while (!o[(c - a + m) % m]) a++; while (!o[(c + b) % m]) b++; return [0, 1, 2].map((d) => lerp(o[(c - a + m) % m][d], o[(c + b) % m][d], a / (a + b))); }); for (let k = 0; k < HOLE.soft; k++) o = o.map((q, c) => [0, 1, 2].map((d) => (o[(c + m - 1) % m][d] + 2 * q[d] + o[(c + 1) % m][d]) / 4));
    // рукав заходит на лиф: сверху больше, под мышкой начинается у самой кожи; точка — на ткани
    o = o.map((q) => { let s = 0; for (let d = 0; d < 3; d++) s += (q[d] - A.p[d]) * A.t[d]; const l = Math.hypot(q[1] - yc, q[2] - zc) || 1, k = HOLE.pad * (1 - .8 * smooth(.02, .06, s)) / l, y = q[1] + (q[1] - yc) * k, z = q[2] + (q[2] - zc) * k; this.axis(y, aw); const v = Math.atan2(q[0] - aw[0], z - aw[1]), R = this.radius(y, v / TAU, true) + HOLE.hug; return [Math.sin(v) * R + aw[0], y, Math.cos(v) * R + aw[1]]; });
    let top = 0, low = 0; o.forEach((q, c) => { if (q[1] > o[top][1]) top = c; if (q[1] < o[low][1]) low = c; }); const res = new Float32Array(n * 3), half = (dir, put) => { const w = [], at = [0]; for (let c = top; ; c = (c + dir + m) % m) { w.push(o[c]); if (c === low) break; } for (let i = 1; i < w.length; i++) at[i] = at[i - 1] + Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1], w[i][2] - w[i - 1][2]); for (let i = 0, k = 0; i <= n / 2; i++) { const g = at[at.length - 1] * i / (n / 2); while (k < at.length - 2 && at[k + 1] < g) k++; const f = (g - at[k]) / (at[k + 1] - at[k] || 1); for (let d = 0; d < 3; d++) res[put(i) * 3 + d] = lerp(w[k][d], w[k + 1][d], f); } };
    half(-1, (i) => (n / 4 - i + n) % n); half(1, (i) => (n / 4 + i) % n); return H[side] = { n, p: res };
  }
  /** Вершины сетки героини в позе покоя fit.json (метры) и треугольники; нет сетки — null. */
  skinRest() {
    if (this.rest !== undefined) return this.rest; const mesh = this.heroine && this.heroine.mesh, g = mesh && mesh.geometry, at = g && g.attributes; if (!at || !at.position || !at.skinIndex || !at.skinWeight || !g.index || this.partial) return this.rest = null;
    const { names, rest } = this.fit, bones = mesh.skeleton.bones, bi = mesh.skeleton.boneInverses, bind = mesh.bindMatrix.elements, clean = (s) => String(s || '').replace(/^.*?mixamorig\d*[:_]?/i, '').replace(/^.*:/, ''), mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
    const fitBone = Int16Array.from(bones, (b) => names.indexOf(clean(b.name))), J = bones.map((b, i) => { const k = fitBone[i]; return k < 0 ? null : mul(mul(rest[k], bi[i].elements), bind); }), n = at.position.count, p = new Float32Array(n * 3), A = at.position, I = at.skinIndex, W = at.skinWeight, get = ['getX', 'getY', 'getZ', 'getW'];
    for (let i = 0; i < n; i++) { const x = A.getX(i), y = A.getY(i), z = A.getZ(i); let a = 0, b = 0, c = 0, s = 0; for (const f of get) { const w = W[f](i), m = w > 0 && J[I[f](i)]; if (!m) continue; a += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); b += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); c += w * (m[2] * x + m[6] * y + m[10] * z + m[14]); s += w; } if (s > 0) { p[i * 3] = a / s; p[i * 3 + 1] = b / s; p[i * 3 + 2] = c / s; } }
    return this.rest = { p, idx: g.index.array, I, W, bone: fitBone };
  }

  /**
   * Кожа у подмышек, которую рука тянет за собой: точки покоя, веса костей и доля руки k (так же её считает героиня, когда втягивает кожу под платье).
   * Берём только то, что в покое лежит под тканью; по ним лиф остаётся снаружи тела, когда руки подняты.
   */
  pitPoints() {
    const S = this.skinRest(), L = this.L, best = new Map(), P = [], I = [], W = [], K = [], U = [], c2 = [0, 0], get = ['getX', 'getY', 'getZ', 'getW']; if (!S) return { n: 0 };
    const { p, I: SI, W: SW, bone } = S, names = this.fit.names, arm = names.map((n) => /(Arm|Hand)$/.test(n)), sh = names.map((n) => /Shoulder$/.test(n)), own = names.map((n) => /(Arm|Hand|Shoulder|Spine\d?|Hips)$/.test(n));
    for (let i = 0; i < p.length / 3; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], ax = Math.abs(x); if (y < L.bust - PIT.low || y > L.bust + PIT.high || ax < PIT.x[0] || ax > PIT.x[1]) continue; let a = 0, o = 0, l = 0, all = 0; for (const f of get) { const b = bone[SI[f](i)], w = SW[f](i); all += w; if (b < 0) continue; if (own[b]) o += w; if (arm[b]) a += w; if (sh[b]) l += w; } if (!(all > 0) || o < all * .95 || a + l < PIT.arm[0] * all || a > PIT.arm[1] * all) continue;
      this.axis(y, c2); const u = Math.atan2(x - c2[0], z - c2[1]) / TAU, r = Math.hypot(x - c2[0], z - c2[1]); if (r > this.radius(y, u, true) + PIT.inside) continue; const cell = Math.floor((y - L.bust + PIT.low) / PIT.step) * 256 + (Math.round((u + 1) * PIT.turn) % PIT.turn), old = best.get(cell); if (!old || old[0] < r) best.set(cell, [r, i, a / all, u - Math.floor(u)]); }
    for (const [, i, a, u] of best.values()) { P.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); K.push(smooth(.07, .91, a)); U.push(u); let sum = 0; const b4 = [0, 0, 0, 0], w4 = [0, 0, 0, 0]; get.forEach((f, k) => { const b = bone[SI[f](i)], w = SW[f](i); if (b >= 0 && w > 0) { b4[k] = b; w4[k] = w; sum += w; } }); for (const k of [0, 1, 2, 3].sort((q, e) => w4[e] - w4[q])) { I.push(b4[k] * 12); W.push(w4[k] / (sum || 1)); } }
    return { n: K.length, p: Float32Array.from(P), I: Int32Array.from(I), W: Float32Array.from(W), k: Float32Array.from(K), u: Float32Array.from(U) };
  }

  /** Ткань, что держится на теле, а не на руке: веса плеча и руки в четвёрке o умножаются на k, остаток — позвоночнику. Нулевые уходят в конец: skinPoints на нуле останавливается. */
  offArm(I, W, o, k) {
    const limb = this.limb || (this.limb = this.fit.names.map((n) => /(Arm|Hand|Shoulder)$/.test(n))); let sum = 0, free = 0; for (let j = o; j < o + 4; j++) { if (limb[I[j]]) W[j] *= k; else free += W[j]; sum += W[j]; } if (free < .05) { if (sum > 0) for (let j = o; j < o + 4; j++) W[j] /= sum; return; }
    for (let j = o, q = o; j < o + 4; j++) if (W[j] > 0) { const w = W[j] / sum, b = I[j]; W[j] = 0; I[q] = b; W[q++] = w; }
  }

  /** Веса живой кожи плеча в точке покоя (x, y, z) — по трём ближайшим вершинам сетки: бретель едет вместе с кожей и не тонет в ней. Нет сетки — false. */
  skinNear(x, y, z, I, W, o) {
    let N = this.near; if (N === undefined) { const S = this.skinRest(), get = ['getX', 'getY', 'getZ', 'getW'], P = [], B = [], Q = []; if (S) for (let i = 0; i < S.p.length / 3; i++) { const ax = Math.abs(S.p[i * 3]); if (ax < NEAR.x[0] || ax > NEAR.x[1] || S.p[i * 3 + 1] < this.L.bust - NEAR.low || S.p[i * 3 + 1] > this.L.neck + NEAR.low) continue; let own = 0; const b = [], w = []; for (const f of get) { const k = S.bone[S.I[f](i)], q = S.W[f](i); b.push(Math.max(0, k)); w.push(k < 0 ? 0 : q); if (k >= 0) own += q; } if (own < .9) continue; P.push(S.p[i * 3], S.p[i * 3 + 1], S.p[i * 3 + 2]); B.push(...b); Q.push(...w); } N = this.near = P.length > 90 ? { n: P.length / 3, p: Float32Array.from(P), b: Uint8Array.from(B), w: Float32Array.from(Q) } : null; }
    if (!N) return false; const { n, p, b, w } = N; let i0 = 0, i1 = 0, i2 = 0, d0 = 9, d1 = 9, d2 = 9; for (let i = 0, a = 0; i < n; i++, a += 3) { const X = p[a] - x, Y = p[a + 1] - y, Z = p[a + 2] - z, d = X * X + Y * Y + Z * Z; if (d < d0) { i2 = i1; d2 = d1; i1 = i0; d1 = d0; i0 = i; d0 = d; } else if (d < d1) { i2 = i1; d2 = d1; i1 = i; d1 = d; } else if (d < d2) { i2 = i; d2 = d; } }
    this.mix(b, w, i0, 1 / (d0 + 1e-6)); this.mix(b, w, i1, 1 / (d1 + 1e-6)); this.mix(b, w, i2, 1 / (d2 + 1e-6)); this.top4(I, W, o); return true;
  }

  /** Точка на руке: s — путь от плеча (м), a — угол (0 вперёд, .25 наружу). Пишет p[3] на коже, n[3] — наружу; возвращает радиус. */
  armPoint(side, s, a, p, n) { const A = this.arms[side], f = clamp(s / A.len) * (A.n - 1), k = Math.min(A.n - 2, f | 0), t = f - k, g = (a - Math.floor(a)) * N, c = g | 0, e = g - c, c1 = (c + 1) % N, r = lerp(lerp(A.r[k * N + c], A.r[k * N + c1], e), lerp(A.r[(k + 1) * N + c], A.r[(k + 1) * N + c1], e), t), sx = Math.sin(a * TAU), sz = Math.cos(a * TAU), over = s < 0 ? s : 0; for (let d = 0; d < 3; d++) { const x = lerp(A.x[k * 3 + d], A.x[k * 3 + 3 + d], t), z = lerp(A.z[k * 3 + d], A.z[k * 3 + 3 + d], t); n[d] = x * sx + z * sz; p[d] = lerp(A.p[k * 3 + d], A.p[k * 3 + 3 + d], t) + n[d] * r + A.t[d] * over; } return r; }
  /** Веса на руке; body > 0 — доля лифа в точке (y, u): у проймы рукав едет за обоими. */
  armWeights(side, s, a, I, W, o, body = 0, y = 0, u = 0) { const A = this.arms[side], f = clamp(s / A.len) * (A.n - 1), k = Math.min(A.n - 2, f | 0), t = f - k, c = Math.round((a - Math.floor(a)) * N) % N, m = 1 - body; if (m > 0) { this.mix(A.b, A.w, k * N + c, m * (1 - t)); this.mix(A.b, A.w, (k + 1) * N + c, m * t); } if (body > 0) this.mixTorso(y, u, body); this.top4(I, W, o); }

  /** Ноги из fit: кольцо на каждые 2–3 см — центр, полуширина наружу, полуглубина и кость. Нет колец — трубы по костям. */
  legCaps() {
    const lg = this.fit.legs, B = this.fit.bones, L = this.L; this.legRing = {}; for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1, y = [], x = [], z = [], r = [], d = [], K = B['shin' + s][1], H = B['thigh' + s], S = B['shin' + s], F = B['foot' + s], top = L.crotch + .16;
      if (lg && lg[s] && lg[s].r) { const g = lg[s], at = (k, c) => { let a = 0; for (let i = -4; i <= 4; i++) a += g.r[k * N + (c + i + N) % N] * Math.cos(i / N * TAU); return a / 8.79; }; for (let k = 0; k < g.y.length; k++) { const f = at(k, 0), q = at(k, 32); y.push(g.y[k]); x.push(g.cx[k]); z.push(g.cz[k] + (f - q) / 2); r.push(at(k, sg > 0 ? 16 : 48)); d.push((f + q) / 2); } if (y[1] > y[0]) for (const q of [y, x, z, r, d]) q.reverse(); }
      else for (let k = 0; k <= 20; k++) { const h = lerp(H[1], F[1] + .02, k / 20), up = h > K, a = up ? H : S, b = up ? S : F, t = (a[1] - h) / (a[1] - b[1]), q = up ? lerp(.080, .050, t) : lerp(.050, .034, t) + .01 * Math.sin(Math.PI * t); y.push(h); x.push(lerp(a[0], b[0], t)); z.push(lerp(a[2], b[2], t)); r.push(q); d.push(q * 1.08); }
      y.unshift(top); x.unshift(x[0]); z.unshift(z[0]); r.unshift(r[0]); d.unshift(d[0]);                                               // продолжить бедро до таза
      const n = y.length; this.legRing[s] = { n, y: Float32Array.from(y), x: Float32Array.from(x), z: Float32Array.from(z), r: Float32Array.from(r), d: Float32Array.from(d), w: Float32Array.from(y, (h) => smooth(K - .05, K + .05, h)), p: new Float32Array(n * 5) };
    }
    this.legRest = new Float32Array(LEG_LEVELS * LEG_N); this.legRestTop = L.crotch + .10; const M = this.M, I = new Float32Array(this.nb * 12); for (let i = 0; i < this.nb; i++) I[i * 12] = I[i * 12 + 4] = I[i * 12 + 8] = 1; this.M = I; this.legTrim = new Float32Array(LEG_LEVELS); this.legTable(this.legRest, this.legRestTop, null);
    // над пахом труба бедра не должна быть толще самого тела: лишнее срезаем, иначе ткань на бёдрах распирает
    const o = [0, 0]; for (let l = 0; l < LEG_LEVELS; l++) { const y = l / (LEG_LEVELS - 1) * this.legRestTop; if (y < L.crotch - .02) continue; this.axis(y, o); let m = 0; for (let i = 0; i < 32; i++) m = Math.max(m, this.legHull(y, i / 32, o[1]) + .004 - this.radius(Math.max(y, L.crotch + .02), i / 32, true)); this.legTrim[l] = Math.min(.05, m); } this.legTable(this.legRest, this.legRestTop, null); this.M = M;
  }

  /**
   * Таблица ног по высоте в системе таза (m — его кадр; null — поза покоя), на ногу шесть чисел: центр x z, радиус r и матрица xx xz zz —
   * точка внутри, если |A·(p − c)| < r. Кольца едут за костями бедра и голени; наклонённая нога режется плоскостью пола овалом вдоль наклона.
   */
  legTable(out, top, m) {
    const { M, ix, nodes, fit } = this, fb = fit.bones;
    for (let side = 0; side < 2; side++) {
      const s = side ? 'R' : 'L', G = this.legRing[s], P = G.p, o = side * 6, th = ix['thigh' + s] * 12, sh = ix['shin' + s] * 12, loc = (x, y, z, i) => { if (m) { x -= m[9]; y -= m[10]; z -= m[11]; P[i] = m[0] * x + m[1] * y + m[2] * z; P[i + 1] = m[3] * x + m[4] * y + m[5] * z; P[i + 2] = m[6] * x + m[7] * y + m[8] * z; } else { P[i] = x; P[i + 1] = y; P[i + 2] = z; } };
      for (let k = 0; k < G.n; k++) { const x = G.x[k], y = G.y[k], z = G.z[k], w = G.w[k], v = 1 - w, i = k * 5; loc(w * (M[th] * x + M[th + 3] * y + M[th + 6] * z + M[th + 9]) + v * (M[sh] * x + M[sh + 3] * y + M[sh + 6] * z + M[sh + 9]), w * (M[th + 1] * x + M[th + 4] * y + M[th + 7] * z + M[th + 10]) + v * (M[sh + 1] * x + M[sh + 4] * y + M[sh + 7] * z + M[sh + 10]), w * (M[th + 2] * x + M[th + 5] * y + M[th + 8] * z + M[th + 11]) + v * (M[sh + 2] * x + M[sh + 5] * y + M[sh + 8] * z + M[sh + 11]), i); P[i + 3] = G.r[k]; P[i + 4] = G.d[k]; }
      // стопа: от лодыжки к середине подошвы, шире и длиннее голени
      const F = m && nodes[ix['foot' + s]], T = m && nodes[ix['toe' + s]], f3 = this.f3 || (this.f3 = new Float32Array(6)), put = (nd, p0, i) => { if (nd) { const e = nd.matrixWorld.elements, x = e[12] - m[9], y = e[13] - m[10], z = e[14] - m[11]; f3[i] = m[0] * x + m[1] * y + m[2] * z; f3[i + 1] = m[3] * x + m[4] * y + m[5] * z; f3[i + 2] = m[6] * x + m[7] * y + m[8] * z; } else { f3[i] = p0[0]; f3[i + 1] = p0[1]; f3[i + 2] = p0[2]; } }; put(F, fb['foot' + s], 0); put(T, fb['toe' + s] || fb['foot' + s], 3);
      const hx = f3[3] - f3[0], hz = f3[5] - f3[2], hl = Math.hypot(hx, hz) || 1e-6, fx = hx / hl, fz = hz / hl, mid = (hl + FOOT.toe - FOOT.heel) / 2, wf = 1 - FOOT.r / ((hl + FOOT.toe + FOOT.heel) / 2), foot = Math.max(.03, f3[1]);
      let k = G.n - 1; for (let l = 0; l < LEG_LEVELS; l++) {
        const y = l / (LEG_LEVELS - 1) * top, i = l * LEG_N + o; while (k > 1 && P[(k - 1) * 5 + 1] < y) k--; const a = k * 5, b = a - 5, dy = Math.max(1e-4, P[b + 1] - P[a + 1]), t = clamp((y - P[a + 1]) / dy), tx = (P[b] - P[a]) / dy, tz = (P[b + 2] - P[a + 2]) / dy, tt = tx * tx + tz * tz, tilt = tt > 1e-6 ? (1 - Math.max(.45, 1 / Math.sqrt(1 + tt))) / tt : 0;
        let x = P[a] + (P[b] - P[a]) * t, z = P[a + 2] + (P[b + 2] - P[a + 2]) * t, r = P[a + 3] + (P[b + 3] - P[a + 3]) * t; const w = r / (P[a + 4] + (P[b + 4] - P[a + 4]) * t); let xx = 1 - tilt * tx * tx, xz = -tilt * tx * tz * Math.sqrt(w), zz = (1 - tilt * tz * tz) * w;
        if (y < f3[1]) { const q = clamp((f3[1] - y) / foot), e = Math.min(1, q * 2.2); x = lerp(x, f3[0] + fx * mid, q); z = lerp(z, f3[2] + fz * mid, q); r = lerp(r, FOOT.r, e); xx = lerp(xx, 1 - wf * fx * fx, e); xz = lerp(xz, -wf * fx * fz, e); zz = lerp(zz, 1 - wf * fz * fz, e); }
        out[i] = x; out[i + 1] = z; out[i + 2] = Math.max(.01, r - (m ? 0 : this.legTrim[l])); out[i + 3] = xx; out[i + 4] = xz; out[i + 5] = zz;
      }
    }
    // у согнутого колена наклон трубы меняется разом: без сглаживания на ткани остаётся ямка от ступеньки
    for (let q = 0; q < LEG_SOFT; q++) for (let c = 0; c < LEG_N; c++) { let a = out[c]; for (let l = 1; l < LEG_LEVELS - 1; l++) { const i = l * LEG_N + c, b = out[i]; out[i] = b * .5 + (a + out[i + LEG_N]) * .25; a = b; } }
    return out;
  }

  /** Внешние точки кожи от талии до середины бедра с весами костей: с сетки героини, а без неё — с колец fit.json. */
  hipPoints() {
    const L = this.L, lo = L.crotch - HIPS.down, S = this.skinRest(), best = new Map(), P = [], I = [], W = [], c2 = [0, 0], leg = (s, y) => { const G = this.legRing[s]; let k = 1; while (k < G.n - 1 && G.y[k] > y) k++; const t = clamp((y - G.y[k]) / (G.y[k - 1] - G.y[k])); return [lerp(G.x[k], G.x[k - 1], t), lerp(G.z[k], G.z[k - 1], t), lerp(G.r[k], G.r[k - 1], t), lerp(G.d[k], G.d[k - 1], t), lerp(G.w[k], G.w[k - 1], t)]; };
    if (S) {
      const { p, I: SI, W: SW, bone } = S, get = ['getX', 'getY', 'getZ', 'getW'], own = this.fit.names.map((n) => /^(Hips|Spine|Spine1|(Left|Right)(UpLeg|Leg))$/.test(n));   // кисть висит у бедра, а костей пальцев в fit нет: берём только то, что держат свои кости
      for (let i = 0; i < p.length / 3; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; if (y < lo || y > L.waist) continue; let a = 0, all = 0; for (const f of get) { const b = bone[SI[f](i)], w = SW[f](i); all += w; if (b >= 0 && own[b]) a += w; } if (a < all * .95) continue;
        const body = y > L.crotch, s = x > 0 ? 'L' : 'R', q = body ? this.axis(y, c2) : leg(s, y), n = body ? HIPS.turn : HIPS.legTurn, cell = Math.floor((y - lo) / HIPS.step) * 256 + (body ? 0 : s === 'L' ? 64 : 128) + (Math.round((Math.atan2(x - q[0], z - q[1]) / TAU + 1) * n) % n), r = Math.hypot(x - q[0], z - q[1]), old = best.get(cell); if (!old || old[0] < r) best.set(cell, [r, i]); }
      for (const [, i] of best.values()) { P.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); let sum = 0; const b4 = [0, 0, 0, 0], w4 = [0, 0, 0, 0]; get.forEach((f, k) => { const b = bone[SI[f](i)], w = SW[f](i); if (b >= 0 && w > 0) { b4[k] = b; w4[k] = w; sum += w; } }); const o = [0, 1, 2, 3].sort((a, b) => w4[b] - w4[a]); for (const k of o) { I.push(b4[k]); W.push(w4[k] / (sum || 1)); } }
    } else for (let y = lo; y <= L.waist; y += HIPS.step) {
      if (y > L.crotch) { this.axis(y, c2); for (let k = 0; k < HIPS.turn; k++) { const u = k / HIPS.turn, r = this.radius(y, u), o = P.length / 3 * 4; P.push(c2[0] + Math.sin(u * TAU) * r, y, c2[1] + Math.cos(u * TAU) * r); this.weights(y, u, I, W, o); } }
      else for (const s of ['L', 'R']) { const [x, z, r, d, w] = leg(s, y); for (let k = 0; k < HIPS.legTurn; k++) { const a = k / HIPS.legTurn * TAU; P.push(x + Math.sin(a) * r, y, z + Math.cos(a) * d); I.push(this.ix['thigh' + s], this.ix['shin' + s], 0, 0); W.push(w, 1 - w, 0, 0); } }
    }
    return { n: P.length / 3, p: Float32Array.from(P), I: Int32Array.from(I, (b) => b * 12), W: Float32Array.from(W) };
  }

  /**
   * Бёдра в позе кадра: насколько живая кожа выходит за опору T. Пишет T.hb1 (стороны × высоты), в far — сам радиус кожи; возвращает наибольший выступ.
   * m — кадр таза; null — поза покоя. Точка отмечается в соседних ячейках, поэтому между ними опора не проваливается под кожу.
   */
  hipSkin(T, out, far, m) {
    const H = this.hipP || (this.hipP = this.hipPoints()), { n, p, I, W } = H, M = this.M, D = HIP_D, F = T.f, CZ = T.cz, LO = T.lo, y0 = T.y0, iv = (T.n - 1) / (T.y1 - y0), top = T.n - 1.001; let mx = 0; out.set(LO); far.fill(0);
    for (let i = 0, a = 0, b = 0; i < n; i++, a += 3, b += 4) {
      const x = p[a], y = p[a + 1], z = p[a + 2]; let lx = x, ly = y, lz = z;
      if (m) { let X = 0, Y = 0, Z = 0; for (let k = b; k < b + 4; k++) { const w = W[k]; if (w === 0) break; const o = I[k]; X += w * (M[o] * x + M[o + 3] * y + M[o + 6] * z + M[o + 9]); Y += w * (M[o + 1] * x + M[o + 4] * y + M[o + 7] * z + M[o + 10]); Z += w * (M[o + 2] * x + M[o + 5] * y + M[o + 8] * z + M[o + 11]); } X -= m[9]; Y -= m[10]; Z -= m[11]; lx = m[0] * X + m[1] * Y + m[2] * Z; ly = m[3] * X + m[4] * Y + m[5] * Z; lz = m[6] * X + m[7] * Y + m[8] * Z; }
      const f = (ly - y0) * iv; if (!(f > 1 && f < top)) continue; const g = f | 0, t = f - g, s = 1 - t, e = g * 6, h = e + 6; lz -= CZ[g] * s + CZ[g + 1] * t;
      const r = Math.sqrt(lx * lx + lz * lz) + 1e-9, dz = lz / r, c2 = 2 * dz * dz - 1, c3 = 2 * dz * c2 - dz, c4 = 2 * c2 * c2 - 1, c5 = 2 * dz * c4 - c3, R = (F[e] * s + F[h] * t) + (F[e + 1] * s + F[h + 1] * t) * dz + (F[e + 2] * s + F[h + 2] * t) * c2 + (F[e + 3] * s + F[h + 3] * t) * c3 + (F[e + 4] * s + F[h + 4] * t) * c4 + (F[e + 5] * s + F[h + 5] * t) * c5;
      const v = Math.min(HIPS.reach, r + HIPS.pad - R), ax = lx < 0 ? -lx : lx, az = lz < 0 ? -lz : lz, w0 = ax / (ax + az + 1e-9), w = (lz < 0 ? (lx < 0 ? 2 + w0 : 2 - w0) : lx < 0 ? 4 - w0 : w0) * (D / 4), j = w | 0, q = w - j; if (v > mx) mx = v;
      for (let k = 0; k < 4; k++) { const a1 = ((k & 1 ? q : 1 - q) - HIPS.edge) * HIPS.gain, a2 = ((k & 2 ? t : s) - HIPS.edge) * HIPS.gain; if (a1 <= 0 || a2 <= 0) continue; const w1 = (a1 < 1 ? a1 : 1) * (a2 < 1 ? a2 : 1), o = (g + (k >> 1)) * D + (j + (k & 1) & D - 1), low = LO[o], u = low + (v - low) * w1, d = r - (1 - w1) * HIPS.fade; if (u > out[o]) out[o] = u; if (d > far[o]) far[o] = d; }   // точка входит в ячейку постепенно: взятая сразу целиком, она дёргала бы опору на сантиметры от каждого вздоха
    }
    return mx;
  }
  /** Обхват кожи бёдер на высоте y по таблице радиусов far, м; 0 — там точек нет. */
  hipGirth(T, far, y) { const g = Math.round((y - T.y0) / (T.y1 - T.y0) * (T.n - 1)) * HIP_D; let P = 0, x0 = 0, z0 = 0, fx = 0, fz = 0, n = 0; if (g < 0 || g >= far.length) return 0; for (let k = 0; k < HIP_D; k++) { const r = far[g + k]; if (r <= 0) continue; const x = HIP_DIR[k * 2] * r, z = HIP_DIR[k * 2 + 1] * r; if (n++) P += Math.hypot(x - x0, z - z0); else { fx = x; fz = z; } x0 = x; z0 = z; } return n < HIP_D * .7 ? 0 : P + Math.hypot(fx - x0, fz - z0); }
  /** Сколько ткани нужно, чтобы обойти обе ноги на высоте y (таблица T до высоты top): обхват их общей оболочки, м. */
  legGirth(T, top, y) {
    const i = Math.min(LEG_LEVELS - 1, Math.round(clamp(y / top) * (LEG_LEVELS - 1))) * LEG_N, K = ROUND.length / 2; let P = 0;
    for (let k = 0; k < K; k++) { const nx = ROUND[k * 2], nz = ROUND[k * 2 + 1]; let h = -9; for (let o = i; o < i + LEG_N; o += 6) { const a = T[o + 3], b = T[o + 4], c = T[o + 5], q = 1 / (a * c - b * b), X = (c * nx - b * nz) * q, Z = (a * nz - b * nx) * q, v = T[o] * nx + T[o + 1] * nz + T[o + 2] * Math.sqrt(X * X + Z * Z); if (v > h) h = v; } P += h; }
    return P * TAU / K;
  }
  /** Оболочка обеих ног в покое: расстояние от оси (0, z0) до края по углу u — целевая форма узкой юбки не уже настоящих ног. */
  legHull(y, u, z0 = 0) {
    const T = this.legRest, f = clamp(y / this.legRestTop) * (LEG_LEVELS - 1), k = Math.min(LEG_LEVELS - 2, f | 0), t = f - k, i = k * LEG_N, j = i + LEG_N, w = lerp(T[i + 5] + T[i + 11], T[j + 5] + T[j + 11], t) / 2, c = lerp(T[i] - T[i + 6], T[j] - T[j + 6], t) / 2, z = (lerp(T[i + 1] + T[i + 7], T[j + 1] + T[j + 7], t) / 2 - z0) * w, r = lerp(T[i + 2] + T[i + 8], T[j + 2] + T[j + 8], t) / 2, a = u * TAU, sx = Math.abs(Math.sin(a)), cz = Math.cos(a) * w;
    if (Math.abs(cz) > 1e-4) { const h = (z * Math.sign(cz) + r) / Math.abs(cz); if (h > 0 && h * sx <= c) return h; }       // плоский бок между ногами
    const q = sx * sx + cz * cz, b = c * sx + z * cz, e = b * b - q * (c * c + z * z - r * r); return (b + Math.sqrt(Math.max(0, e))) / q;
  }
}

/** Точки покоя → мир по весам костей: rest и out — n*3, I и W — n*4, M — матрицы костей (12 чисел). */
export function skinPoints(rest, I, W, M, out, n) {
  for (let k = 0; k < n; k++) { const i = k * 3, j = k * 4, x = rest[i], y = rest[i + 1], z = rest[i + 2]; let X = 0, Y = 0, Z = 0; for (let b = 0; b < 4; b++) { const w = W[j + b]; if (w === 0) break; const o = I[j + b] * 12; X += w * (M[o] * x + M[o + 3] * y + M[o + 6] * z + M[o + 9]); Y += w * (M[o + 1] * x + M[o + 4] * y + M[o + 7] * z + M[o + 10]); Z += w * (M[o + 2] * x + M[o + 5] * y + M[o + 8] * z + M[o + 11]); } out[i] = X; out[i + 1] = Y; out[i + 2] = Z; }
}

/** Радиальная функция выпуклой оболочки кольца; чуть сглажена. */
function hullRing(r) {
  const p = Array.from(r, (v, i) => [Math.sin(i / N * TAU) * v, Math.cos(i / N * TAU) * v]), idx = p.map((_, i) => i).sort((a, b) => p[a][0] - p[b][0] || p[a][1] - p[b][1]), cr = (o, a, b) => (p[a][0] - p[o][0]) * (p[b][1] - p[o][1]) - (p[a][1] - p[o][1]) * (p[b][0] - p[o][0]);
  const half = (l) => { const h = []; for (const q of l) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; }, h = half(idx).concat(half(idx.slice().reverse())), out = new Float32Array(N);
  for (let i = 0; i < N; i++) { const sx = Math.sin(i / N * TAU), sz = Math.cos(i / N * TAU); let best = r[i]; for (let k = 0; k < h.length; k++) { const a = p[h[k]], b = p[h[(k + 1) % h.length]], ex = b[0] - a[0], ez = b[1] - a[1], det = ex * sz - ez * sx; if (Math.abs(det) < 1e-9) continue; const t = (a[1] * sx - a[0] * sz) / det, q = (a[0] + ex * t) * sx + (a[1] + ez * t) * sz; if (t >= -1e-6 && t <= 1 + 1e-6 && q > best) best = q; } out[i] = best; }
  const s = out.slice(); for (let i = 0; i < N; i++) out[i] = Math.max(r[i], (s[(i + 63) % N] + 2 * s[i] + s[(i + 1) % N]) / 4); return out;
}
