// garment-tier.js — оборки. Tier — ярус вокруг юбки, Frill — оборка по краю распашной. Своей физики нет: оборка берёт готовую
// поверхность под собой, отходит от неё собранным воланом, к свободному краю идёт крупной волной и чуть запаздывает за движением.
import { TAU, clamp, lerp, smooth, damp, mulberry32 } from './util.js';
import { Surface } from './garment-surface.js';
import { tiersOf } from './garment-form.js';
import { HAND } from './garment-stitch.js';

export const TIER = {
  over: .055, join: .02,                           // нахлёст на следующий ярус; сколько самой юбки остаётся под швом первого (доля длины): длиннее — её глубокие складки проткнут ярус зубцами
  smooth: 3,                                       // ярус идёт по сглаженной юбке: ±столбцов её физической сетки, чужие складки не повторяет
  nv: 8, even: 5, waves: 15, more: 3,              // строк в ярусе; строка, на которой рисунок ткани один к одному; крупных волн вокруг у верхнего и сколько добавляет каждый следующий
  lift: .040, step: .008, amp: .036, side: .50,    // отход края от юбки, прибавка верхним, высота волны (м), завал гребня вбок — волан нависает
  hem: .040, pucker: .0045,                        // гребень волны свисает ниже впадины на столько; мелкая сборка у шва, м
  level: .22, rest: .55,                           // на пологой юбке объём уходит вбок, а не вверх: доля подъёма; сколько пышности гаснет у ткани, лёгшей на пол
  lag: .032, lagMax: .05,                          // запаздывание: с, м
  fly: .16, ripple: .016,                          // твирл: насколько край отлетает (доля высоты яруса) и бегущая по нему волна, м
  under: .74, hide: [-.010, .050],                 // сколько пышности гаснет под распашной; где это начинается и кончается, м выше края её нижней оборки
  shade: { deep: .30, reach: .070 },               // тень оборки на том, что под ней: насколько темно у края и как далеко тянется, м
};

/** Волны вдоль края: ширины и высоты от сида. at — границы 0..1, amp — высота каждой. closed — последняя переходит в первую. */
export function flutes(n, seed, jit = 1) { const r = mulberry32(seed), w = [], at = [0]; let sum = 0; for (let k = 0; k < n; k++) { w[k] = 1 + (r() - .5) * jit; sum += w[k]; } for (let k = 0; k < n; k++) at[k + 1] = at[k] + w[k] / sum; return { n, at, amp: w.map((x) => (.40 + .62 * x) * (1 + (r() - .5) * .8)) }; }
/** Фаза и высота волны в точке u: пишет [фаза, высота]. */
function flute(F, u, k0, out) { let k = k0; while (k < F.n - 1 && F.at[k + 1] <= u) k++; const x = clamp((u - F.at[k]) / (F.at[k + 1] - F.at[k])), g = x * x * (3 - 2 * x); out[0] = x * TAU; out[1] = lerp(F.amp[k], F.amp[(k + 1) % F.n], g); return k; }

export class Tier {
  constructor(skirt, i) {
    this.i = i; this.base = skirt; this.nu = skirt.nu * 2; this.nv = TIER.nv; const { nu, nv } = this, n = nu * nv;
    this.surf = new Surface({ nu, nv, su: 1, sv: 2, seams: [nu >> 1] }); this.X1 = new Float32Array((nu + 1) * nv); this.loose = new Float32Array(nv); this.p = new Float32Array(n * 3); this.was = new Float32Array(n * 3); this.s = new Float32Array(n * 3); this.off = new Float32Array(n * 4); this.fresh = true; this.on = false; this.flying = 0; this.time = 0; const m = (nu + 1) * nv; this.X = new Float32Array(m); this.Y = new Float32Array(m); this.G = new Float32Array(m); this.E = new Float32Array(m); this.H = new Float32Array(m); this.left = new Float32Array(nv); this.ra = new Int32Array(nv); this.rt = new Float32Array(nv); this.ring = new Float32Array(n * 3); this.tmp = new Float32Array(skirt.nu); this.long = new Float32Array(nu + 1);
  }
  /** low — высота нижнего края распашной по кругу (Frill.line) или null: под ней ярусы прижаты и не пробивают её насквозь. cut(u) — волна неровного реза, м: достаётся нижнему ярусу, он и есть подол. */
  shape(S, seed, low = null, cut = null) {
    const list = tiersOf(S), n = list.length; this.on = this.i < n; if (!this.on) return; const { nu, nv, base, off, X, Y, G, E, H, left, i } = this, a = list[i], b = i < n - 1 ? list[i + 1] + TIER.over * (S.over ? .6 : 1) : 1.0, C = base.cloth, L = C.th[(C.nv - 1) * C.nu], few = base.P.flute || 1, F = flutes(Math.round((TIER.waves + i * TIER.more) * few), seed * 31 + i * 7 + 3), q2 = [0, 0]; this.v0 = a; this.v1 = b;
    const len = this.len = (b - a) * L, big = lerp(.62, 1.2, S.full) * clamp(len / .30, .55, 1.15), A = TIER.amp * big * few ** -.5, lift = (TIER.lift + TIER.step * (n - 1 - i)) * big, r = mulberry32(seed * 13 + i), p1 = r() * TAU, p2 = r() * TAU;
    for (let q = 0; q < nv; q++) {
      const t = q / (nv - 1), v = a + (b - a) * t, f = v * (C.nv - 1), ra = Math.min(C.nv - 2, f | 0); this.ra[q] = ra; this.rt[q] = f - ra; let k = 0; const open = smooth(-.10, .95, t);
      for (let c = 0; c < nu; c++) {
        const u = c / nu; k = flute(F, u, k, q2); const [ph, am] = q2, j = (q * nu + c) * 4, w = (1 - Math.cos(ph)) / 2, hid = low ? 1 - TIER.under * smooth(low[(u * low.length) | 0] + TIER.hide[0], low[(u * low.length) | 0] + TIER.hide[1], base.local[(Math.min(C.nv - 1, Math.round(f)) * C.nu + (c >> 1)) * 3 + 1]) : 1, small = Math.cos(ph * 3 + Math.sin(u * 5 * TAU + p1) * 1.3) * (1 - t) ** 1.6 * smooth(0, .12, t);
        off[j] = .004 + (lift * (.60 * t ** .75 + .40 * t * t) + 2 * A * am * w * open + TIER.pucker * small) * hid; off[j + 1] = A * TIER.side * am * Math.sin(ph * 2) * open * hid; off[j + 2] = -TIER.hem * am * (w - .35) * t * t + .007 * t * Math.sin(u * 3 * TAU + p2); off[j + 3] = ph;
      }
    }
    this.wide = this.hemArc(base.local, nv - 1)[nu]; const { X1 } = this;   // рисунок ткани один к одному на строке even: выше его ужимает сборка, ниже чуть растягивает волна
    { const g = this.hemArc(base.local, TIER.even); for (let q = 0; q < nv; q++) X.set(g, q * (nu + 1)); } { const g = this.hemArc(this.openRing(TIER.even), TIER.even); for (let q = 0; q < nv; q++) X1.set(g, q * (nu + 1)); }
    for (let q = 0; q < nv; q++) { const t = q / (nv - 1), o = q * (nu + 1); left[q] = (1 - t) * len; for (let c = 0; c <= nu; c++) { Y[o + c] = t * len + i * .31; G[o + c] = smooth(.34, 0, t) * .95; E[o + c] = t * len + .004; H[o + c] = left[q]; } }
    this.surf.setUV1(null, Array.from({ length: nv }, (_, q) => a + (b - a) * q / (nv - 1))); this.surf.cutEdge(i === n - 1 ? cut : null, left, HAND.reach); this.surf.paint({ X, X1, Y, gather: G, edge: E, hem: H, layer: 1, center: (q, r, t2, Z) => (q.c > nu / 2 || q.c === nu / 2 && q.side > 0 ? Z[nu] : 0) });   // счёт — от середины переда в обе стороны, рисунок сходится на спине
    this.fresh = true;
  }
  /** Строка q юбки P, сглаженная: скользящее среднее вдоль строки физической сетки, между столбцами — середина по четырём соседям. */
  ringRow(P, q, R) {
    const { nu, ra, rt, tmp: T } = this, bu = this.base.nu, w = TIER.smooth, iw = 1 / (2 * w + 1), a = ra[q] * bu * 3, dn = bu * 3, t = rt[q], o = q * nu * 3, own = q === 0 ? 1 : q === 1 ? .55 : q === 2 ? .2 : 0;
    for (let d = 0; d < 3; d++) { for (let c = 0, i = a + d; c < bu; c++, i += 3) T[c] = P[i] + (P[i + dn] - P[i]) * t; let sum = 0; for (let c = -w; c <= w; c++) sum += T[c < 0 ? c + bu : c]; for (let c = 0, i = o + d; c < bu; c++, i += 6) { R[i] = sum * iw + (T[c] - sum * iw) * own; const x = c + w + 1, y = c - w; sum += T[x >= bu ? x - bu : x] - T[y < 0 ? y + bu : y]; } for (let c = 0, i = o + d; c < bu; c++, i += 6) { const l = c ? i - 6 : i + (bu - 1) * 6, e = c < bu - 1 ? i + 6 : o + d, e2 = c < bu - 2 ? i + 12 : i + 12 - bu * 6; R[i + 3] = (R[i] + R[e]) * .5625 - (R[l] + R[e2]) * .0625; } }
  }
  /** Юбка под строкой q, раскрытая из сборки: складок нет, столбцы стоят по кругу каждый на своём месте. */
  openRing(q) { const { base } = this, C = base.cloth, bu = base.nu, P = this.disc || (this.disc = new Float32Array(bu * C.nv * 3)); for (let r = this.ra[q]; r <= this.ra[q] + 1; r++) { const g = C.girth[r], R = g * base.room[r] / TAU; for (let c = 0, s = 0; c < bu; c++) { const i = (r * bu + c) * 3, a = s / g * TAU; P[i] = Math.sin(a) * R; P[i + 2] = Math.cos(a) * R; s += Math.sqrt(C.lu[r * bu + c]); } } return P; }
  /** Строка q в позе покоя P: сколько метров ткани от начала круга до каждого столбца. */
  hemArc(P, q) {
    const { nu, off, ring: R, long: S } = this, o = q * nu * 3; this.ringRow(P, q, R); let px = 0, py = 0, pz = 0; S[0] = 0;
    for (let k = 0; k <= nu; k++) { const c = k % nu, i = o + c * 3, e = o + (c + 1) % nu * 3, l = o + (c + nu - 1) % nu * 3, j = (q * nu + c) * 4; let ax = R[e] - R[l], az = R[e + 2] - R[l + 2]; const al = 1 / Math.sqrt(ax * ax + az * az + 1e-12); ax *= al; az *= al; const x = R[i] - az * off[j] + ax * off[j + 1], y = R[i + 1] + off[j + 2], z = R[i + 2] + ax * off[j] + az * off[j + 1]; if (k) S[k] = S[k - 1] + Math.sqrt((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2); px = x; py = y; pz = z; } return S;
  }
  step(dt) {
    if (!this.on) return; const { nu, nv, off, p, was, s, ra, rt, len } = this, P = this.base.cloth.p, bu = this.base.nu, kv = 1 - Math.exp(-14 * dt), vk = dt > 1e-4 ? TIER.lag / dt : 0, M2 = TIER.lagMax * TIER.lagMax, R = this.ring;
    this.time = (this.time + dt) % 100; const spin = this.base.spinW, fly = this.flying = damp(this.flying, smooth(1.2, 7, Math.abs(spin)), 3.2, dt), run = this.time * 6.5 * (spin < 0 ? -1 : 1);
    { const L = this.base.loose, a = ra[TIER.even]; this.surf.spread(this.loose.fill(lerp(L[a], L[a + 1], rt[TIER.even]))); }
    for (let q = 0; q < nv; q++) this.ringRow(P, q, R);
    for (let q = 0; q < nv; q++) { const f = q / (nv - 1), o = q * nu * 3, up = q ? o - nu * 3 : o, dn = q < nv - 1 ? o + nu * 3 : o, away = fly * TIER.fly * len * f * f, rp = fly * TIER.ripple * f; for (let c = 0; c < nu; c++) {
      const i = o + c * 3, e = o + (c + 1 < nu ? c + 1 : 0) * 3, l = o + (c ? c - 1 : nu - 1) * 3, U = up + c * 3, D = dn + c * 3; let ax = R[e] - R[l], ay = R[e + 1] - R[l + 1], az = R[e + 2] - R[l + 2]; const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az + 1e-12); ax *= al; ay *= al; az *= al; let tx = R[D] - R[U], ty = R[D + 1] - R[U + 1], tz = R[D + 2] - R[U + 2]; const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 1e-12); tx *= tl; ty *= tl; tz *= tl; let nx = ty * az - tz * ay, ny = tz * ax - tx * az, nz = tx * ay - ty * ax; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12); nx *= nl; ny *= nl; nz *= nl;
      const hy = ny > 0 ? ny * TIER.level : ny, hl = 1 / Math.sqrt(nx * nx + hy * hy + nz * nz + 1e-12); const j = (q * nu + c) * 4, d0 = (off[j] + away + (rp > 1e-4 ? rp * (1 + Math.sin(off[j + 3] * .5 + c * .11 - run)) : 0)) * (ny > .8 ? 1 - TIER.rest * smooth(.8, .99, ny) : 1), ed = off[j + 1], dv = -off[j + 2], x = R[i] + nx * hl * d0 + ax * ed + tx * dv, y = R[i + 1] + hy * hl * d0 + ay * ed + ty * dv, z = R[i + 2] + nz * hl * d0 + az * ed + tz * dv; if (this.fresh) { was[i] = x; was[i + 1] = y; was[i + 2] = z; s[i] = s[i + 1] = s[i + 2] = 0; }
      let lx = (was[i] - x) * vk * f, ly = (was[i + 1] - y) * vk * f, lz = (was[i + 2] - z) * vk * f; const m = lx * lx + ly * ly + lz * lz; if (m > M2) { const k = TIER.lagMax / Math.sqrt(m); lx *= k; ly *= k; lz *= k; } s[i] += (lx - s[i]) * kv; s[i + 1] += (ly - s[i + 1]) * kv; s[i + 2] += (lz - s[i + 2]) * kv; was[i] = x; was[i + 1] = y; was[i + 2] = z;
      const inn = s[i] * nx + s[i + 1] * ny + s[i + 2] * nz, k = inn < -d0 * .6 ? -inn - d0 * .6 : 0; p[i] = x + s[i] + nx * k; const yy = y + s[i + 1] + ny * k; p[i + 1] = yy < .004 ? .004 : yy; p[i + 2] = z + s[i + 2] + nz * k;   // внутрь юбки оборка не уходит
    } }
    this.fresh = false; this.surf.occlude(p, 6, .055); this.surf.update(p);
  }
}

/** Тень оборок на детали: v0..v1 — какую часть юбки занимает деталь, len — длина юбки, hems — где над ней кончаются края оборок (доли юбки). */
export function shadeUnder(surf, v0, v1, len, hems) { const { nv } = surf, D = surf.dim, S = TIER.shade; for (let r = 0; r < nv; r++) { const v = lerp(v0, v1, r / (nv - 1)); let k = 1; for (const h of hems) { const d = (v - h) * len; k *= d < 0 ? lerp(S.deep, .62, smooth(0, -.14, d)) : lerp(S.deep, 1, smooth(-.01, S.reach, d)); } D.fill(k, r * surf.nu, (r + 1) * surf.nu); } }

// ───────────────────────────── оборка по краю распашной ─────────────────────────────
export const FRILL = {
  nu: 240, nv: 6, soft: 3, turn: 14,               // столбцов вдоль кромки, строк, проходов сглаживания кромки; то же для её поворота у плотной ткани — тугая оборка не ломается языками
  layers: [                                        // верхняя короче, нижняя выглядывает из-под неё; w — ширина, up — где пришита выше кромки, gap и lift — отход у шва и у края, м
    { w: .150, up: .004, gap: .009, lift: .034, amp: .025, waves: 27, seed: 5 },
    { w: .255, up: .012, gap: .003, lift: .022, amp: .026, waves: 23, seed: 11 },
  ],
  meet: .94,                                       // оборки двух полотнищ сходятся спереди, но не заходят друг в друга: доля половины раствора
  taper: .72, bend: .75,                           // путь от талии, на котором оборка набирает ширину, м; сколько ткани добавляет поворот кромки (доля ширины на радиан)
  // две повадки: внизу полотнища оборка висит глубокими складками, вдоль бокового края лежит мягкой волной поперёк кромки и нигде не заворачивается
  slant: [.30, .80],                               // насколько отвесна кромка: до первого числа — «низ», от второго — «бок»
  fall: [1.35, .55], amp: [1, .66], side: [.50, .16], hem: [.13, .070],   // вес против «поперёк кромки»; высота волны; завал гребня вбок; насколько гребень длиннее впадины
  fly: .18, skin: .012, over: .006,                            // какую часть веса снимает твирл; слой над нижней юбкой и верхняя оборка над нижней, м
  shade: { deep: .42, reach: .080 },
};

export class Frill {
  constructor(over, skirt, k) {
    const { nu, nv } = FRILL, n = nu * nv, M = 2 * (over.nv - 1) + over.nu - 2; this.over = over; this.base = skirt; this.def = FRILL.layers[k]; this.nu = nu; this.nv = nv; this.surf = new Surface({ nu, nv, su: 2, sv: 2, closed: false }); this.fall = new Float32Array(nu); this.p = new Float32Array(n * 3); this.was = new Float32Array(n * 3); this.s = new Float32Array(n * 3); this.off = new Float32Array(n * 3); this.fresh = true; this.fly = 0;
    // кромка полотнища: узлы сетки сверху вниз по левому краю, по низу и вверх по правому; рядом — сосед внутрь, от него считается «наружу»
    const e = this.edge = new Int32Array(M), g = this.inner = new Int32Array(M), a = over.nu, b = over.nv; let i = 0; for (let r = 1; r < b; r++, i++) { e[i] = r * a; g[i] = r * a + 3; } for (let c = 1; c < a - 1; c++, i++) { e[i] = (b - 1) * a + c; g[i] = (b - 3) * a + c; } for (let r = b - 1; r > 0; r--, i++) { e[i] = r * a + a - 1; g[i] = r * a + a - 4; }
    this.M = M; this.P = new Float32Array(M * 3); this.D = new Float32Array(M * 3); this.tmp = new Float32Array(M * 3); this.at = new Int32Array(nu); this.fr = new Float32Array(nu); this.w = new Float32Array(nu); this.mu = new Float32Array(n); this.mv = new Float32Array(n); this.need = new Float32Array(n); this.X = new Float32Array(n); this.Y = new Float32Array(n); this.G = new Float32Array(n); this.E = new Float32Array(n); this.H = new Float32Array(n); this.left = new Float32Array(nv);
    // внутрь полотнища в его же долях: у боков — поперёк, у низа — вверх, на скруглении — наискось
    this.inU = new Float32Array(M); this.inV = new Float32Array(M); for (let k = 0; k < M; k++) { let x = 0, y = 0; for (let j = -5; j <= 5; j++) { const q = clamp(k + j, 0, M - 1), left = q < b - 1, right = q >= b - 1 + a - 2; if (left) x++; else if (right) x--; else y++; } const l = Math.hypot(x, y) || 1; this.inU[k] = x / l; this.inV[k] = -y / l; }
  }
  /** Место в d метрах от кромки: + по верхней оборке наружу, − по полотнищу внутрь. t — доля пути вдоль кромки. */
  spot(t, d, out) {
    t = clamp(t); const { nu, w, M, arc, len, def, over, edge } = this; if (d > -def.up) { const f = t * (nu - 1), c = Math.min(nu - 2, f | 0); this.surf.locate(t, (d + def.up) / lerp(w[c], w[c + 1], f - c), out); out.surf = this.surf; return out; }
    const s = t * len; let a = 0, b = M - 1; while (b - a > 1) { const m = (a + b) >> 1; if (arc[m] <= s) a = m; else b = m; } const f = clamp((s - arc[a]) / Math.max(1e-6, arc[b] - arc[a])), on = over.nu, C = over.cloth, at = (k) => { const e = edge[k], r = (e / on) | 0, c = e % on; return [c / (on - 1) - d * this.inU[k] / Math.max(.05, C.girth[r]), r / (over.nv - 1) - d * this.inV[k] / Math.max(.05, C.th[(C.nv - 1) * on + c])]; }, A = at(a), B = at(b); over.surf.locate(lerp(A[0], B[0], f), lerp(A[1], B[1], f), out); out.surf = over.surf; return out;
  }
  /** Кромка в точках сетки q (мир или покой): положение и направление наружу, сглаженные вдоль. */
  rim(q) {
    const { M, edge, inner, P, D, tmp } = this; for (let k = 0; k < M; k++) { const a = edge[k] * 3, b = inner[k] * 3, o = k * 3; let x = q[a] - q[b], y = q[a + 1] - q[b + 1], z = q[a + 2] - q[b + 2]; const l = 1 / Math.sqrt(x * x + y * y + z * z + 1e-12); P[o] = q[a]; P[o + 1] = q[a + 1]; P[o + 2] = q[a + 2]; D[o] = x * l; D[o + 1] = y * l; D[o + 2] = z * l; }
    const e = (M - 1) * 3, turn = this.over.P.iron ? FRILL.turn : FRILL.soft; for (let s = 0; s < turn; s++) for (const A of s < FRILL.soft ? [P, D] : [D]) { for (let i = 3; i < e; i++) tmp[i] = (A[i - 3] + 2 * A[i] + A[i + 3]) * .25; for (let i = 3; i < e; i++) A[i] = tmp[i]; }
  }
  shape(S, seed, cut = null) {
    const { nu, nv, over, base, def, M, P, at, fr, w, off, X, Y, G, E, H, left, surf, mu, mv, need } = this, big = clamp(over.geo.H / .77, .5, 1), W = def.w * big, few = over.P.flute || 1, F = flutes(Math.max(8, Math.round(def.waves * (.55 + .45 * big) * few)), seed * 17 + def.seed), ph = [0, 0]; this.rim(over.local); let L = 0; const len = this.arc || (this.arc = new Float32Array(M)); const D = this.D; for (let k = 1; k < M; k++) { const i = k * 3, turn = Math.acos(clamp(D[i] * D[i - 3] + D[i + 1] * D[i - 2] + D[i + 2] * D[i - 1], -1, 1)); L += Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2], P[i + 2] - P[i - 1]) + turn * W * FRILL.bend; len[k] = L; } this.len = L; let k = 0, f = 0;
    for (let c = 0; c < nu; c++) {
      const s = L * c / (nu - 1); while (k < M - 2 && len[k + 1] < s) k++; at[c] = k; fr[c] = clamp((s - len[k]) / Math.max(1e-6, len[k + 1] - len[k])); w[c] = W * Math.max(.02, clamp((Math.min(s, L - s) + .03) / (FRILL.taper * big)) ** .85); { const i = k * 3, x = Math.abs(P[i]), z = P[i + 2] - base.axis(P[i + 1]), a = Math.atan2(x, z); if (a < 1.5) w[c] = Math.min(w[c], Math.max(.012, a * Math.hypot(x, z) * FRILL.meet * def.w / FRILL.layers[FRILL.layers.length - 1].w)); } f = flute(F, c / (nu - 1), f, ph); const [p, am] = ph, z = (1 - Math.cos(p)) / 2, k1 = w[c] / W;
      const i0 = Math.max(0, k - 4) * 3, i1 = Math.min(M - 1, k + 5) * 3, rise = Math.abs(P[i1 + 1] - P[i0 + 1]) / (Math.hypot(P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]) + 1e-6), v = smooth(FRILL.slant[0], FRILL.slant[1], rise), of = (q) => lerp(q[0], q[1], v), side = of(FRILL.side), hem = of(FRILL.hem); this.fall[c] = of(FRILL.fall); const A = def.amp * (.5 + .5 * big) * of(FRILL.amp) * few ** -.5;
      for (let q = 0; q < nv; q++) { const t = q / (nv - 1), o = (q * nu + c) * 3, open = smooth(-.10, .95, t) * k1; off[o] = def.gap + def.lift * big * k1 * (.6 * t ** .75 + .4 * t * t) + 2 * A * am * z * open + .004 * Math.cos(p * 3) * (1 - t) ** 1.6 * smooth(0, .15, t) * k1; off[o + 1] = A * side * am * Math.sin(p * 2) * open; off[o + 2] = w[c] * (t + hem * am * (z - .35) * t * t) - def.up; const i = q * nu + c; Y[i] = t * w[c]; G[i] = smooth(.34, 0, t) * .95; E[i] = t * w[c] + .004; H[i] = (1 - t) * w[c]; left[q] = (1 - t) * W; }
    }
    this.place(this.p, 0, null); { const p = this.p, o = (nv - 2) * nu; let x = 0; for (let c = 0; c < nu; c++) { const i = (o + c) * 3; if (c) x += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1]); for (let q = 0; q < nv; q++) X[q * nu + c] = x; } }   // поперёк — длина ткани у самого края: у шва она присборена
    surf.setUV1(); for (let r = 0; r < surf.mv; r++) for (let c = 0; c < surf.mu; c++) { const e = this.edge[at[surf.cols[c].c]], v = Math.floor(e / over.nu) / (over.nv - 1); surf.uv1[(r * surf.mu + c) * 2 + 1] = clamp(v * .96 + .04 * r / (surf.mv - 1)); } surf.geo.attributes.uv1.needsUpdate = true; surf.cutEdge(cut && ((u) => cut(u * 2) * Math.min(1, w[Math.round(u * (nu - 1))] / .10)), left, HAND.reach); surf.paint({ X, Y, gather: G, edge: E, hem: H, layer: 2 });
    // над каким местом нижней юбки висит каждый узел: по позе покоя
    const us = base.us, B = base.local, bn = base.nu, bv = base.nv; for (let i = 0; i < nu * nv; i++) { const x = this.p[i * 3], y = this.p[i * 3 + 1], z = this.p[i * 3 + 2]; let u = Math.atan2(x, z - base.axis(y)) / TAU; u -= Math.floor(u); let a = 0, b = bn; while (b - a > 1) { const m = (a + b) >> 1; if (us[m] <= u) a = m; else b = m; } const n1 = a + 1 < bn ? us[a + 1] : 1; mu[i] = a + clamp((u - us[a]) / Math.max(1e-6, n1 - us[a])); let r = 0; while (r < bv - 2 && B[((r + 1) * bn + a) * 3 + 1] > y) r++; const y0 = B[(r * bn + a) * 3 + 1], y1 = B[((r + 1) * bn + a) * 3 + 1]; mv[i] = r + clamp((y0 - y) / Math.max(1e-5, y0 - y1)); need[i] = base.crest(mu[i], mv[i]) + FRILL.skin + def.gap * .6 + TIER.lift * base.stack(mv[i] / (bv - 1)); } this.fresh = true;
  }
  /** Высота края оборки по кругу в позе покоя: всё, что выше неё, закрыто распашной. */
  line(out) { const { nu, nv, p, base } = this, n = out.length; out.fill(9); for (let c = 0; c < nu; c++) { const i = ((nv - 1) * nu + c) * 3; let u = Math.atan2(p[i], p[i + 2] - base.axis(p[i + 1])) / TAU; u -= Math.floor(u); const k = Math.min(n - 1, (u * n) | 0); out[k] = Math.min(out[k], p[i + 1]); } for (let s = 0; s < n; s++) for (let k = 0; k < n; k++) if (out[k] > 8) { const a = out[(k + n - 1) % n], b = out[(k + 1) % n]; if (a < 8 || b < 8) out[k] = a > 8 ? b : b > 8 ? a : (a + b) / 2; } return out; }
  /** Развесить оборку по кромке rim: fly — насколько она в полёте (твирл), run — фаза бегущей волны. */
  place(out, fly, run) {
    const { nu, nv, M, P, D, at, fr, w, off } = this;
    for (let c = 0; c < nu; c++) {
      const fall = this.fall[c] * (1 - FRILL.fly * fly), k = at[c], f = fr[c], a = k * 3, b = Math.min(M - 1, k + 1) * 3, l = Math.max(0, k - 2) * 3, e = Math.min(M - 1, k + 3) * 3, x0 = P[a] + (P[b] - P[a]) * f, y0 = P[a + 1] + (P[b + 1] - P[a + 1]) * f, z0 = P[a + 2] + (P[b + 2] - P[a + 2]) * f; let ax = P[e] - P[l], ay = P[e + 1] - P[l + 1], az = P[e + 2] - P[l + 2]; const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az + 1e-12); ax *= al; ay *= al; az *= al;
      let dx = D[a] + (D[b] - D[a]) * f, dy = D[a + 1] + (D[b + 1] - D[a + 1]) * f - fall, dz = D[a + 2] + (D[b + 2] - D[a + 2]) * f; const dl = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz + 1e-12); dx *= dl; dy *= dl; dz *= dl; let nx = dy * az - dz * ay, ny = dz * ax - dx * az, nz = dx * ay - dy * ax; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12); nx *= nl; ny *= nl; nz *= nl;
      for (let q = 0; q < nv; q++) { const i = (q * nu + c) * 3, t = q / (nv - 1), n = off[i] + fly * w[c] * t * t * (.18 + (run == null ? 0 : .10 * Math.sin(c * .21 - run))), s = off[i + 1], d = off[i + 2]; out[i] = x0 + dx * d + nx * n + ax * s; out[i + 1] = y0 + dy * d + ny * n + ay * s; out[i + 2] = z0 + dz * d + nz * n + az * s; }
    }
  }
  step(dt) {
    const { nu, nv, p, was, s, over, base, mu, mv } = this, need = this.need, T = TIER, q = this.q || (this.q = new Float32Array(nu * nv * 3)), spin = base.spinW, kv = 1 - Math.exp(-14 * dt), vk = dt > 1e-4 ? T.lag / dt : 0, M2 = T.lagMax * T.lagMax, B = base.cloth.p, N = base.cloth.nrm, bn = base.nu, bv = base.nv; this.time = ((this.time || 0) + dt) % 100; this.fly = damp(this.fly, smooth(1.2, 7, Math.abs(spin)), 3.2, dt); this.rim(over.cloth.p); this.place(q, this.fly, this.time * 6.5 * (spin < 0 ? -1 : 1));
    for (let r = 0; r < nv; r++) { const f = r / (nv - 1); for (let c = 0; c < nu; c++) {
      const j = r * nu + c, i = j * 3; let x = q[i], y = q[i + 1], z = q[i + 2]; if (this.fresh) { was[i] = x; was[i + 1] = y; was[i + 2] = z; s[i] = s[i + 1] = s[i + 2] = 0; } let lx = (was[i] - x) * vk * f, ly = (was[i + 1] - y) * vk * f, lz = (was[i + 2] - z) * vk * f; const m = lx * lx + ly * ly + lz * lz; if (m > M2) { const k = T.lagMax / Math.sqrt(m); lx *= k; ly *= k; lz *= k; } s[i] += (lx - s[i]) * kv; s[i + 1] += (ly - s[i + 1]) * kv; s[i + 2] += (lz - s[i + 2]) * kv; was[i] = x; was[i + 1] = y; was[i + 2] = z; x += s[i]; y += s[i + 1]; z += s[i + 2];
      // не глубже нижней юбки: сравниваем с тем местом, над которым оборка висит
      const fu = mu[j], fv = mv[j]; if (fv < bv - 1.01) {
        const c0 = fu | 0, r0 = fv | 0, h = fu - c0, t = fv - r0, c1 = c0 + 1 === bn ? 0 : c0 + 1, a = (r0 * bn + c0 % bn) * 3, b = (r0 * bn + c1) * 3, e = a + bn * 3, g = b + bn * 3, l = ((r0 + 1) * bn + (c0 + bn - 4) % bn) * 3, w = ((r0 + 1) * bn + (c0 + 5) % bn) * 3, w0 = (1 - h) * (1 - t), w1 = h * (1 - t), w2 = (1 - h) * t, w3 = h * t;
        let nx = N[l] + N[e] + N[w], ny = N[l + 1] + N[e + 1] + N[w + 1], nz = N[l + 2] + N[e + 2] + N[w + 2]; const n1 = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-9); nx *= n1; ny *= n1; nz *= n1;   // нормаль всей складки, а не её склона
        const k = need[j] - ((x - B[a] * w0 - B[b] * w1 - B[e] * w2 - B[g] * w3) * nx + (y - B[a + 1] * w0 - B[b + 1] * w1 - B[e + 1] * w2 - B[g + 1] * w3) * ny + (z - B[a + 2] * w0 - B[b + 2] * w1 - B[e + 2] * w2 - B[g + 2] * w3) * nz); if (k > 0) { const o = Math.min(k, .10); x += nx * o; y += ny * o; z += nz * o; } }
      p[i] = x; p[i + 1] = y < .004 ? .004 : y; p[i + 2] = z;
    } }
    if (this.below) this.above(); this.fresh = false; this.surf.occlude(p, 5, .050); this.surf.update(p);
  }
  /** Верхняя оборка всегда поверх нижней: у них разные волны, и без этого гребень нижней протыкает впадину верхней. */
  above() {
    const { nu, nv, p, w, def, below: B } = this, P = B.p, m = B.nv, row = nu * 3;
    for (let c = 0; c < nu; c++) { const l = (c ? c - 1 : 0) * 3, e = (c < nu - 1 ? c + 1 : c) * 3; for (let r = 1; r < nv; r++) {
      const f = clamp((r / (nv - 1) * w[c] - def.up + B.def.up) / B.w[c]) * (m - 1), r0 = Math.min(m - 2, f | 0), t = f - r0, a = r0 * row, b = a + row, i = r * row + c * 3, j = c * 3, x = P[a + j] + (P[b + j] - P[a + j]) * t, y = P[a + j + 1] + (P[b + j + 1] - P[a + j + 1]) * t, z = P[a + j + 2] + (P[b + j + 2] - P[a + j + 2]) * t, tx = P[b + j] - P[a + j], ty = P[b + j + 1] - P[a + j + 1], tz = P[b + j + 2] - P[a + j + 2], ax = P[b + e] - P[b + l], ay = P[b + e + 1] - P[b + l + 1], az = P[b + e + 2] - P[b + l + 2];
      let nx = ty * az - tz * ay, ny = tz * ax - tx * az, nz = tx * ay - ty * ax; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-14); nx *= nl; ny *= nl; nz *= nl; const k = FRILL.over - (p[i] - x) * nx - (p[i + 1] - y) * ny - (p[i + 2] - z) * nz; if (k > 0) { const o = Math.min(k, .06); p[i] += nx * o; p[i + 1] += ny * o; p[i + 2] += nz * o; } } }
  }
}

/** Тень оборок распашной на нижней юбке: темнее под полотнищем и у края нижней оборки, дальше сходит на нет. */
export function shadeFrill(skirt, over, frills) {
  const D = skirt.surf.dim, { nu, nv, us, local: B } = skirt, S = FRILL.shade, f = frills[frills.length - 1], P = f.p, n = f.nu, last = (f.nv - 1) * n; f.rim(over.local); f.place(P, 0, null); f.fresh = true;
  // край нижней оборки в развёртке (угол·радиус, высота): для узла юбки ищем ближайшую точку и сторону
  for (let r = 0; r < nv; r++) for (let c = 0; c < nu; c++) { const i = (r * nu + c) * 3, x = B[i], y = B[i + 1], z = B[i + 2]; let best = 9, side = 1; for (let k = 0; k < n; k += 3) { const j = (last + k) * 3, dx = x - P[j], dy = y - P[j + 1], dz = z - P[j + 2], d = dx * dx + dy * dy + dz * dz; if (d < best) { best = d; const o = k * 3; side = dx * (P[j] - P[o]) + dy * (P[j + 1] - P[o + 1]) + dz * (P[j + 2] - P[o + 2]); } } const d = Math.sqrt(best) * (side < 0 ? -1 : 1), a = us[c]; void a; D[r * nu + c] *= d < 0 ? lerp(S.deep, .60, smooth(0, -.12, d)) : lerp(S.deep, 1, smooth(0, S.reach, d)); }
}
