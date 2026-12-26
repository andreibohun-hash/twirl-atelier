// steps/offcut.js — полотно вокруг детали: край у разреза отходит и чуть поднимается, местами отворачивается изнанкой; от каждого смыкания по кромке бежит волна;
// контур замкнут — полотно одним движением соскальзывает со стола. Стол: x вправо, y вверх по экрану (мир: x, −z), наружу от контура C — ряды полосы, дальше сетка.
import { ClothMesh, fillRegion, inPoly } from './handkit.js';
import { clamp, lerp, smooth, mulberry32, TAU } from '../util.js';

/** Числа вида. Метры, секунды, радианы. */
export const EDGE = {
  strip: { w: .066, rows: 17 },                                   // полоса вдоль разреза, которая гнётся: ширина и ряды
  gap: { near: .0085, far: .0215, reach: .36 },                   // щель сразу за лезвиями и вдали, за сколько м пути раскрывается
  wave: { lo: .0035, hi: .0140, step: .118, deep: [.044, .084] }, // высота волны у кромки, шаг волн вдоль неё, насколько волна уходит в полотно
  flap: { n: 5, turn: 2.05, r: [.0055, .0082], tail: [.0120, .0175], half: [.036, .062] }, // отвороты: сколько, угол (до трети оборота), радиус сгиба, длина отворота, полудлина вдоль кромки
  spring: { k: 130, c: 10.5 },
  snip: { turn: .34, speed: .85, width: .026, fade: .17, time: .26, gap: .0016 }, // волна от смыкания: на сколько вздрагивает, м/с, ширина, затухание по пути и по времени
  spread: .17,                                                    // за сколько м от кромки затихает сдвиг полотна
  out: { dir: [.84, .54], travel: 1.30, pow: 2.3, speed: 2.1, wave: [.044, .026], width: [.066, .050], back: .17, bow: .16 }, // уход: куда, путь, разгон, бег волны по ткани, высоты и ширины двух гребней
};

/** Сколько можно отойти от контура по нормали, не встретив другую его часть (вписанная окружность). side: 1 — наружу, −1 — внутрь. */
export function reach(C, side, max) {
  const r = new Float32Array(C.n), n = C.n - 1; for (let i = 0; i <= n; i++) { let q = max; for (let j = 0; j < n; j += 2) { const dx = C.x[j] - C.x[i], dy = C.y[j] - C.y[i], d = (dx * C.nx[i] + dy * C.ny[i]) * side; if (d > 1e-7) q = Math.min(q, (dx * dx + dy * dy) / (2 * d)); } r[i] = q; }
  for (let k = 0; k < 2; k++) { for (let i = 1; i <= n; i++) r[i] = Math.min(r[i], r[i - 1] + (C.a[i] - C.a[i - 1]) * .7); r[0] = Math.min(r[0], r[n]); for (let i = n; i > 0; i--) r[i - 1] = Math.min(r[i - 1], r[i] + (C.a[i] - C.a[i - 1]) * .7); r[n] = Math.min(r[0], r[n]); } return r;
}

/** Полотно с вырезом. X, yb, yt — его размер; y0 — высота над столом; h0(x, y) — лежачая волна; uvAt(q, x, y, cm) — развёртка вершины;
 *  lifted(x, y, out) — подъём нижним лезвием {h, x, y}; near(x, y) — рядом ли лезвия. */
export function createOffcut({ C, mat, seed, X, yb, yt, y0, h0, uvAt, lifted, near }) {
  const Q = EDGE, n = C.n, J = Q.strip.rows, w = J + 1, sv = (i, j) => i * w + j, a = C.a, len = C.L, rnd = mulberry32(seed + 40), f32 = (k) => new Float32Array(k);
  // ── сетка: полоса вдоль контура + остальное полотно; прорезь от края к контуру — настоящая щель
  const W = reach(C, 1, Q.strip.w * 1.16); for (let i = 0; i < n; i++) { let q = W[i] * .86; const nx = C.nx[i], ny = C.ny[i]; if (Math.abs(nx) > 1e-3) q = Math.min(q, (nx > 0 ? X - C.x[i] : C.x[i] + X) / Math.abs(nx) - .011); if (Math.abs(ny) > 1e-3) q = Math.min(q, (ny > 0 ? yt - C.y[i] : C.y[i] - yb) / Math.abs(ny) - .011); W[i] = Math.max(.004, q); }
  for (let k = 0; k < 10; k++) for (let i = 1; i < n - 1; i++) W[i] = Math.min(W[i], (W[i - 1] + W[i] * 2 + W[i + 1]) / 4 + .0004); W[0] = W[n - 1] = Math.min(W[0], W[n - 1]);
  const slit = (i) => (i === 0 ? .0003 : i === n - 1 ? -.0003 : 0), tj = Float32Array.from({ length: J }, (_, j) => (j / (J - 1)) ** 1.45); // ряд 0 — нижняя губа среза, ряды 1..J — от разреза наружу, у кромки чаще
  const loop = { x: [], y: [], n: 0 }, put = (x, y) => { loop.x.push(x); loop.y.push(y); loop.n++; }, ex = (i) => C.x[i] + C.nx[i] * W[i] + C.tx[i] * slit(i), ey = (i) => C.y[i] + C.ny[i] * W[i] + C.ty[i] * slit(i), run = (ax, ay, bx, by, wob = 0) => { const m = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / .010)); let q = 0; for (let i = 1; i <= m; i++) { const t = i / m; q = q * .8 + (rnd() - .5) * wob; const lx = by - ay, ly = ax - bx, l = Math.hypot(lx, ly) || 1, s = i < m ? q : 0; put(lerp(ax, bx, t) + lx / l * s, lerp(ay, by, t) + ly / l * s); } };
  for (let i = 0; i < n; i++) put(ex(i), ey(i)); const sx = (ex(0) + ex(n - 1)) / 2, sy = C.y[0];
  run(ex(n - 1), ey(n - 1), sx - .0003, yb); run(sx - .0003, yb, -X, yb, .0012); run(-X, yb, -X, yt, .0009); run(-X, yt, X, yt); run(X, yt, X, yb, .0009); run(X, yb, sx + .0003, yb, .0012); { const m = Math.max(1, Math.round((ey(0) - yb) / .010)); for (let i = 1; i < m; i++) put(lerp(sx + .0003, ex(0), i / m), lerp(yb, ey(0), i / m)); }
  const F = fillRegion([loop], (x, y) => inPoly(loop, x, y), .017, seed), fn = F.n, vn = n * w + fn - n, idx = [], fv = (q) => (q < n ? sv(q, J) : n * w + q - n);
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < J; j++) { const p = sv(i, j), b = sv(i + 1, j); idx.push(p, p + 1, b, b, p + 1, b + 1); } const nf = idx.length; for (let i = 0; i < F.idx.length; i += 3) idx.push(fv(F.idx[i]), fv(F.idx[i + 1]), fv(F.idx[i + 2]));
  const cm = new ClothMesh(vn, idx, mat), P = cm.P.array, N = cm.N.array, A = cm.A.array, bh = f32(vn), e = f32(n), at = (i, d) => [C.x[i] + C.nx[i] * d + C.tx[i] * slit(i), C.y[i] + C.ny[i] * d + C.ty[i] * slit(i)];
  const base = (q, x, y) => { bh[q] = h0(x, y); P[q * 3] = x; P[q * 3 + 1] = y0 + bh[q]; P[q * 3 + 2] = -y; uvAt(q, x, y, cm); A[q * 4 + 1] = .05; }; // расстояние до края .05: материал не рисует строчку на раскроенном листе
  for (let i = 0; i < n; i++) for (let j = 0; j <= J; j++) { const q = sv(i, j); base(q, ...at(i, j ? tj[j - 1] * W[i] : 0)); cm.V.array[q * 2 + 1] = 1; if (!j) P[q * 3 + 1] = .0004; } for (let q = n; q < fn; q++) base(n * w + q - n, F.x[q], F.y[q]); // uv1.y = 1: изнанка у кромки на свету

  // ── характер кромки: у каждой точки свой подъём, глубина волны, радиус и отворот
  const dx = f32(n), dy = f32(n), hw = f32(n), dp = f32(n), gw = f32(n), fl = f32(n), br = f32(n), tl = f32(n), ps = Array.from({ length: 9 }, () => rnd() * TAU), sn = (s, l, k) => .5 + .5 * Math.sin(TAU * s / l + ps[k]);
  for (let i = 0; i < n; i++) { let x = 0, y = 0, s = 0; const add = (j) => { const q = (a[i] - a[j]) / .020, k = Math.exp(-q * q) * (a[Math.min(n - 1, j + 1)] - a[Math.max(0, j - 1)]); x += C.nx[j] * k; y += C.ny[j] * k; s += k; }; for (let j = i; j >= 0 && a[i] - a[j] < .05; j--) add(j); for (let j = i + 1; j < n && a[j] - a[i] < .05; j++) add(j); dx[i] = x / s; dy[i] = y / s; } // куда отходит: нормаль, сглаженная вдоль, — в углах полотно идёт целиком, не веером
  for (let i = 0; i < n; i++) { const s = a[i], wide = smooth(.010, .046, W[i]), crest = (.5 + .5 * Math.sin(TAU * s / Q.wave.step + ps[0] + 1.1 * Math.sin(TAU * s / .37 + ps[1]))) ** 1.25 * lerp(.45, 1, sn(s, .53, 2)); hw[i] = lerp(Q.wave.lo, Q.wave.hi, crest) * lerp(.35, 1, wide); dp[i] = lerp(...Q.wave.deep, sn(s, .29, 3)); gw[i] = Q.gap.far * lerp(.86, 1.14, sn(s, .21, 4)) * lerp(.55, 1, wide); br[i] = lerp(...Q.flap.r, sn(s, .083, 5)); }
  { const spots = [], T = Q.flap; for (let k = 0; k < 90 && spots.length < T.n; k++) { const c = lerp(.08, len - .10, rnd()), hl = lerp(...T.half, rnd()); let i = 0; while (i < n - 1 && a[i] < c) i++; if (W[i] < .042 || Math.abs(C.k[i]) > 8 || spots.some((s) => Math.abs(s.c - c) < .13 + s.hl)) continue; spots.push({ c, hl, k: lerp(.86, 1, rnd()), t: lerp(...T.tail, rnd()) }); }
    for (const s of spots) for (let i = 0; i < n; i++) { const x = Math.abs(a[i] - s.c) / s.hl; if (x < 1) { fl[i] = s.k * smooth(1, .58, x); tl[i] = s.t * (1 - x * x); } } } // отворот — сегмент: линия сгиба почти прямая, к концам сходит на нет

  // ── поле: каждая вершина полотна идёт за ближайшими точками кромки; губы прорези — каждая за своей стороной
  const K = 8, fi = new Uint16Array(fn * K), fw = f32(fn * K), fd = f32(fn), ff = f32(fn), FX = f32(n), FY = f32(n), g = f32(n), hs = f32(n), lipW = f32(vn);
  { const S = []; for (let i = 0; i < n; i += 4) S.push(i); const D = f32(S.length), quarter = len * .25;
    for (let q = 0; q < fn; q++) { const x = F.x[q], y = F.y[q]; let m = 1e9, mi = 0; for (let k = 0; k < S.length; k++) { const i = S[k], r = Math.hypot(C.x[i] - x, C.y[i] - y); D[k] = r; if (r < m) { m = r; mi = i; } }
      const right = q < n ? q < n / 2 : y < sy + .004 ? x > sx : a[mi] < quarter ? true : a[mi] > len - quarter ? false : null; if (right !== null) { m = 1e9; for (let k = 0; k < S.length; k++) { const s = a[S[k]]; if (right ? s > len - quarter : s < quarter) D[k] = 9; else m = Math.min(m, D[k]); } }
      fd[q] = m; ff[q] = Math.exp(-((m / Q.spread) ** 2)); const sg = .012 + .30 * m, pick = []; for (let k = 0; k < S.length; k++) { const r = Math.exp(-(D[k] - m) / sg); if (r > .04) pick.push([r, S[k]]); } pick.sort((u, v) => v[0] - u[0]); pick.length = Math.min(K, pick.length); let s = 0; for (const p of pick) s += p[0]; pick.forEach((p, k) => { fi[q * K + k] = p[1]; fw[q * K + k] = p[0] / s; });
      if (right === true && q >= n) lipW[n * w + q - n] = .011 * Math.exp(-(((x - sx) / .040) ** 2) - (((y - sy) / .075) ** 2)); } for (let i = 0; i < n / 4; i++) for (let j = 1; j <= J; j++) { const q = sv(i, j), [x, y] = at(i, tj[j - 1] * W[i]); lipW[q] = .011 * Math.exp(-(((x - sx) / .040) ** 2) - (((y - sy) / .075) ** 2)); } }

  const o = f32(n), v = f32(n), pl = f32(n), ch = new Uint8Array(n), snips = [], XX = f32(w), YY = f32(w), B = { h: 0, x: 0, y: 0 };
  const open = (q) => (q <= 0 ? 0 : smooth(0, .018, q) * lerp(Q.gap.near / Q.gap.far, 1, smooth(.05, Q.gap.reach, q)));
  /** Один столбец поперёк кромки: от корня к разрезу угол складывается из пологой волны, вздрагивания и отворота; длина ткани сохраняется. */
  function column(i) {
    const r = o[i], up = 1 - (1 - clamp(r)) ** 2.2, fo = fl[i] * smooth(.42, .97, r), pi = pl[i], H = hw[i] * up * (1 + .5 * pi), D = dp[i], Wi = W[i], ei = e[i], S = Math.min(Wi * .97 - ei, .064), lip = clamp(o[3]), nx = C.nx[i], ny = C.ny[i]; hs[i] = H;
    let turn = Math.min(2.09, Math.max(0, fo * Q.flap.turn * (1 + .10 * pi) + pi * Q.snip.turn * (1 - fo) * up)), tail = tl[i] * fo, zone = Math.max(br[i] * turn, .034 * (1 - fo)); { const k = S * .92 / (tail + zone); if (k < 1) { tail *= k; zone *= k; } }
    let x = ei + S, y = H * Math.max(0, 1 - S / D) ** 2, s = S, mn = 1e9;
    for (let j = J; j >= 1; j--) {
      const d = lerp(ei, Wi, tj[j - 1]), sj = d - ei; if (sj >= S) { XX[j] = d; YY[j] = H * Math.max(0, 1 - sj / D) ** 2; continue; }
      const m = Math.max(1, Math.ceil((s - sj) / .0035)), ds = (s - sj) / m; for (let z = 0; z < m; z++) { const q = s - ds / 2, an = Math.atan(2 * H / D * Math.max(0, 1 - q / D)) + turn * (1 - smooth(tail, tail + zone, q)); x -= Math.cos(an) * ds; y += Math.sin(an) * ds; s -= ds; } XX[j] = x; YY[j] = y; if (x < mn) mn = x;
      A[sv(i, j) * 4 + 2] = 1 - .45 * fo * Math.exp(-(((sj - tail - zone) / .010) ** 2)); // под отворотом темнее
    }
    const G = g[i] = Math.max(-.004, r * gw[i] + pi * Q.snip.gap - (mn - ei)), mx = dx[i] * G, my = dy[i] * G, tx = C.tx[i] * slit(i), ty = C.ty[i] * slit(i);
    for (let j = 1; j <= J; j++) { const q = sv(i, j), d = lerp(ei, Wi, tj[j - 1]), k = smooth(0, 1, d / Wi); lifted(C.x[i] + nx * d, C.y[i] + ny * d, B); P[q * 3] = C.x[i] + nx * XX[j] + tx + lerp(mx, FX[i], k); P[q * 3 + 1] = y0 + bh[q] + B.h + YY[j] + lipW[q] * lip; P[q * 3 + 2] = -(C.y[i] + ny * XX[j] + ty + lerp(my, FY[i], k)); }
  }
  /** Полотно за полосой: сдвиг и высота — от ближайших точек кромки, у лезвий — гребень. */
  function field() {
    const lip = clamp(o[3]); for (let q = 0; q < fn; q++) { let x = 0, y = 0, z = 0; const m = fd[q]; for (let k = q * K, end = k + K; k < end && fw[k] > 0; k++) { const i = fi[k], t = fw[k], b = 1 - m / dp[i]; x += t * dx[i] * g[i]; y += t * dy[i] * g[i]; if (b > 0) z += t * hs[i] * b * b; } x *= ff[q]; y *= ff[q]; if (q < n) { FX[q] = x; FY[q] = y; continue; }
      const p = n * w + q - n, X0 = F.x[q], Y0 = F.y[q]; if (near(X0, Y0)) lifted(X0, Y0, B); else B.h = 0; P[p * 3] = X0 + x; P[p * 3 + 1] = y0 + bh[p] + B.h + z + lipW[p] * lip; P[p * 3 + 2] = -(Y0 + y); }
  }
  /** Нормали: полосу — по соседям сетки, остальное — по треугольникам; нижняя губа среза висит под кромкой. */
  function normals(all, done) {
    const ix = cm.idx; for (let q = n * w; q < vn; q++) N[q * 3] = N[q * 3 + 1] = N[q * 3 + 2] = 0; for (let i = 0; i < n; i++) { const q = sv(i, J) * 3; N[q] = N[q + 1] = N[q + 2] = 0; }
    for (let k = nf; k < ix.length; k += 3) { const p = ix[k] * 3, b = ix[k + 1] * 3, c = ix[k + 2] * 3, ux = P[b] - P[p], uy = P[b + 1] - P[p + 1], uz = P[b + 2] - P[p + 2], vx = P[c] - P[p], vy = P[c + 1] - P[p + 1], vz = P[c + 2] - P[p + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; N[p] += nx; N[p + 1] += ny; N[p + 2] += nz; N[b] += nx; N[b + 1] += ny; N[b + 2] += nz; N[c] += nx; N[c + 1] += ny; N[c + 2] += nz; }
    const unit = (q) => { const l = 1 / (Math.sqrt(N[q] * N[q] + N[q + 1] * N[q + 1] + N[q + 2] * N[q + 2]) || 1); N[q] *= l; N[q + 1] *= l; N[q + 2] *= l; }; for (let q = n * w; q < vn; q++) unit(q * 3); for (let i = 0; i < n; i++) unit(sv(i, J) * 3);
    for (let i = 0; i < n; i++) { if (!all && !ch[i] && !ch[Math.max(0, i - 1)] && !ch[Math.min(n - 1, i + 1)]) continue; const l = sv(Math.max(0, i - 1), 0), r = sv(Math.min(n - 1, i + 1), 0), c = sv(i, 0);
      for (let j = 1; j < J; j++) { const p = (l + j) * 3, q = (r + j) * 3, s = (c + Math.max(1, j - 1)) * 3, t = (c + j + 1) * 3, m = (c + j) * 3, ux = P[q] - P[p], uy = P[q + 1] - P[p + 1], uz = P[q + 2] - P[p + 2], vx = P[t] - P[s], vy = P[t + 1] - P[s + 1], vz = P[t + 2] - P[s + 2]; N[m] = vy * uz - vz * uy; N[m + 1] = vz * ux - vx * uz; N[m + 2] = vx * uy - vy * ux; unit(m); }
      const p = c * 3, b = p + 3; P[p] = P[b] - N[b] * .0012; P[p + 1] = i < done ? P[b + 1] - N[b + 1] * .0012 : .0004; P[p + 2] = P[b + 2] - N[b + 2] * .0012; if (i < done) { N[p] = -C.nx[i]; N[p + 1] = 0; N[p + 2] = C.ny[i]; } }
  }
  normals(true, 0);

  // ── уход со стола: волна бежит от верхнего правого угла к хвосту, полотно идёт за рукой с разгоном; вдоль хода длина ткани сохраняется
  const O = Q.out, NU = 64, NV = 9, hy = f32(NU * NV), hx = f32(NU * NV); let snap = null, su = null, sw = null, T0 = 0, U0 = 0, U1 = 0, V0 = 0, V1 = 0;
  const self = {
    cm, W, tj, sv, J, e, ch, gone: false,
    /** Кромка прошла в стороне от мела на off: сдвигаем рисунок и край. */
    trim(i, off) { e[i] = off; for (let j = 0; j <= J; j++) { const d = j ? lerp(off, W[i], tj[j - 1]) : off; uvAt(sv(i, j), C.x[i] + C.nx[i] * d, C.y[i] + C.ny[i] * d, cm, true); } cm.U.needsUpdate = true; },
    kick(s, t, k) { snips.push({ a: s, t, k }); if (snips.length > 9) snips.shift(); },
    /** Кадр полотна: s — пройденный путь лезвий, done — сколько точек контура уже разрезано. Возвращает true, если что-то сдвинулось; ch[i] — какие столбцы. */
    update(s, h, t, done) {
      const Z = Q.snip, G = Q.spring; let busy = false; while (snips.length && t - snips[0].t > .9) snips.shift();
      for (let i = 0; i < n; i++) {
        const cut = i < done, to = cut ? open(s - a[i]) : 0; let p = 0; if (cut) for (const k of snips) { const u = k.a - a[i], ag = t - k.t, x = (u - Z.speed * ag) / Z.width; if (x < 2.6 && x > -2.6) p += k.k * Math.exp(-Math.max(0, u) / Z.fade - ag / Z.time - x * x) * Math.cos(x * 1.9); }
        ch[i] = 0; if (!near(C.x[i], C.y[i]) && Math.abs(to - o[i]) < .0015 && Math.abs(v[i]) < .008 && Math.abs(p) < .004 && Math.abs(pl[i]) < .004) continue; ch[i] = 1; busy = true; v[i] += (G.k * (to - o[i]) - G.c * v[i]) * h; o[i] = clamp(o[i] + v[i] * h, 0, 1.12); pl[i] = p; column(i);
      }
      if (busy) { field(); normals(false, done); } return busy;
    },
    slide(t) { T0 = t; snap = P.slice(); su = f32(vn); sw = f32(vn); U0 = V0 = 1e9; U1 = V1 = -1e9; const [cx, cy] = O.dir; for (let q = 0; q < vn; q++) { const x = P[q * 3], y = -P[q * 3 + 2]; su[q] = x * cx + y * cy; sw[q] = -x * cy + y * cx; U0 = Math.min(U0, su[q]); U1 = Math.max(U1, su[q]); V0 = Math.min(V0, sw[q]); V1 = Math.max(V1, sw[q]); } },
    motion(t, time) {
      if (!snap || self.gone) return false; const T = t - T0, k = clamp(T / time), D = O.travel * k ** O.pow, du = (U1 - U0) / (NU - 1), [cx, cy] = O.dir, A1 = O.wave[0] * smooth(0, .10, T), A2 = O.wave[1] * smooth(.07, .20, T), calm = 1 - .55 * smooth(0, .22, T);
      for (let b = 0; b < NV; b++) { const vn1 = b / (NV - 1) * 2 - 1, c1 = U1 + .06 - O.speed * T + O.bow * vn1 * vn1, whip = 1 + .7 * smooth(U0 + .22, U0, c1), h = (u) => { const x = (u - c1) / O.width[0], y = (u - c1 - O.back) / O.width[1]; return A1 * whip * Math.exp(-x * x) + A2 * Math.exp(-y * y); }; let x = 0, prev = h(U1); hy[b * NU + NU - 1] = prev; hx[b * NU + NU - 1] = 0; for (let i = NU - 2; i >= 0; i--) { const y = h(U0 + i * du), s = (y - prev) / du; x -= du * Math.sqrt(Math.max(.05, 1 - s * s)); hy[b * NU + i] = y; hx[b * NU + i] = x; prev = y; } }
      for (let q = 0; q < vn; q++) { const fu = clamp((su[q] - U0) / du, 0, NU - 1.001), fv2 = clamp((sw[q] - V0) / (V1 - V0)) * (NV - 1.001), i = Math.floor(fu), j = Math.floor(fv2), a1 = fu - i, b1 = fv2 - j, c = j * NU + i, L2 = (M) => lerp(lerp(M[c], M[c + 1], a1), lerp(M[c + NU], M[c + NU + 1], a1), b1), ux = U1 + L2(hx) + D, y = L2(hy), z = sw[q]; P[q * 3] = ux * cx - z * cy; P[q * 3 + 1] = y0 + (snap[q * 3 + 1] - y0) * calm + y; P[q * 3 + 2] = -(ux * cy + z * cx); }
      cm.normals(); if (k >= 1) { self.gone = true; cm.mesh.visible = false; } return true;
    },
    dispose() { cm.dispose(); },
  };
  return self;
}
