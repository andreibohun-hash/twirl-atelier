// garment-tier.js — ярусы оборок: каждый ярус пришит к строке юбки и свисает до следующего. Своей физики нет:
// оборка берёт готовую поверхность юбки, отходит от неё, идёт волной к свободному краю и чуть запаздывает за движением.
import { TAU, clamp, lerp, smooth, mulberry32 } from './util.js';
import { Surface } from './garment-surface.js';

export const TIER = {
  at: [[], [.60], [.36, .67], [0, .35, .67]],   // где пришиты ярусы (доля длины юбки) при tiers = 1, 2, 3
  over: .045,                                      // нахлёст на следующий ярус
  smooth: 3,                                       // ярус идёт по сглаженной юбке: ±столбцов её физической сетки, чужие складки не повторяет
  nv: 6, waves: 31,                                // строк в ярусе, волн вокруг
  lift: .020, amp: .017,                           // отход от юбки и высота волны у края, м (растут с пышностью)
  lag: .030, lagMax: .035,                         // запаздывание: с, м
};

export class Tier {
  constructor(skirt, i) {
    this.i = i; this.base = skirt; this.nu = skirt.nu * 2; this.nv = TIER.nv; const { nu, nv } = this, n = nu * nv;
    this.surf = new Surface({ nu, nv, su: 1, sv: 2 }); this.p = new Float32Array(n * 3); this.was = new Float32Array(n * 3); this.s = new Float32Array(n * 3); this.off = new Float32Array(n * 2); this.fresh = true; this.on = false; const m = (nu + 1) * nv; this.X = new Float32Array(m); this.Y = new Float32Array(m); this.G = new Float32Array(m); this.E = new Float32Array(m); this.ra = new Int32Array(nv); this.rt = new Float32Array(nv);
  }
  shape(S, seed) {
    const list = TIER.at[clamp(Math.round(S.tiers), 0, 3)], n = list.length; this.on = this.i < n; if (!this.on) return; const { nu, nv, base, off, X, Y, G, E, i } = this, a = list[i], b = i < n - 1 ? list[i + 1] + TIER.over : 1.0, C = base.cloth, L = C.th[(C.nv - 1) * C.nu], r = mulberry32(seed * 31 + i * 7 + 3), W = TIER.waves + i * 4, w = [], at = [0]; let sum = 0; for (let k = 0; k < W; k++) { w[k] = 1 + (r() - .5) * 1.0; sum += w[k]; } for (let k = 0; k < W; k++) at[k + 1] = at[k] + w[k] / sum; const amp = w.map((x) => (.45 + .6 * x) * (1 + (r() - .5) * .9)); this.v0 = a; this.v1 = b;
    const A = TIER.amp * lerp(.7, 1.25, S.full), lift = TIER.lift * lerp(.7, 1.3, S.full) * (1 + .25 * (n - 1 - i)), len = (b - a) * L;
    for (let q = 0; q < nv; q++) { const t = q / (nv - 1), v = a + (b - a) * t, f = v * (C.nv - 1), ra = Math.min(C.nv - 2, f | 0); this.ra[q] = ra; this.rt[q] = f - ra; let k = 0; for (let c = 0; c < nu; c++) { const u = c / nu; while (k < W - 1 && at[k + 1] <= u) k++; const x = (u - at[k]) / (at[k + 1] - at[k]), ph = x * TAU, g = x * x * (3 - 2 * x), am = lerp(amp[k], amp[(k + 1) % W], g), j = (q * nu + c) * 2; off[j] = lift * t ** .7 + .004 + A * am * (1 - Math.cos(ph)) * smooth(-.06, .9, t); off[j + 1] = A * .55 * am * Math.sin(ph * 2) * smooth(.1, 1, t); } }
    const girth = C.girth; for (let q = 0; q < nv; q++) { const t = q / (nv - 1), v = a + (b - a) * t, f = v * (C.nv - 1), r0 = Math.min(C.nv - 2, f | 0), g = lerp(girth[r0], girth[r0 + 1], f - r0) * 1.35, o = q * (nu + 1); for (let c = 0; c <= nu; c++) { X[o + c] = c / nu * g; Y[o + c] = t * len + i * .31; G[o + c] = smooth(.30, 0, t) * .95; E[o + c] = Math.min(t * len + .004, (1 - t) * len); } }
    this.surf.setUV1(null, Array.from({ length: nv }, (_, q) => a + (b - a) * q / (nv - 1))); this.surf.paint({ X, Y, gather: G, edge: E, layer: 1 }); this.fresh = true;
  }
  step(dt) {
    if (!this.on) return; const { nu, nv, off, p, was, s, ra, rt } = this, P = this.base.cloth.p, bu = this.base.nu, kv = 1 - Math.exp(-14 * dt), vk = dt > 1e-4 ? TIER.lag / dt : 0, M2 = TIER.lagMax * TIER.lagMax, R = this.ring || (this.ring = new Float32Array(nu * nv * 3)), T = this.tmp || (this.tmp = new Float32Array(bu)), w = TIER.smooth, iw = 1 / (2 * w + 1);
    // кольца сглаженной юбки: скользящее среднее вдоль строки физической сетки, между столбцами — середина по четырём соседям
    for (let q = 0; q < nv; q++) { const a = ra[q] * bu * 3, dn = bu * 3, t = rt[q], o = q * nu * 3; for (let d = 0; d < 3; d++) { for (let c = 0, i = a + d; c < bu; c++, i += 3) T[c] = P[i] + (P[i + dn] - P[i]) * t; let sum = 0; for (let c = -w; c <= w; c++) sum += T[c < 0 ? c + bu : c]; for (let c = 0, i = o + d; c < bu; c++, i += 6) { R[i] = sum * iw; const x = c + w + 1, y = c - w; sum += T[x >= bu ? x - bu : x] - T[y < 0 ? y + bu : y]; } for (let c = 0, i = o + d; c < bu; c++, i += 6) { const l = c ? i - 6 : i + (bu - 1) * 6, e = c < bu - 1 ? i + 6 : o + d, e2 = c < bu - 2 ? i + 12 : i + 12 - bu * 6; R[i + 3] = (R[i] + R[e]) * .5625 - (R[l] + R[e2]) * .0625; } } }
    for (let q = 0; q < nv; q++) { const f = q / (nv - 1), o = q * nu * 3, up = q ? o - nu * 3 : o, dn = q < nv - 1 ? o + nu * 3 : o; for (let c = 0; c < nu; c++) {
      const i = o + c * 3, e = o + (c + 1 < nu ? c + 1 : 0) * 3, l = o + (c ? c - 1 : nu - 1) * 3, U = up + c * 3, D = dn + c * 3; let ax = R[e] - R[l], ay = R[e + 1] - R[l + 1], az = R[e + 2] - R[l + 2]; const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az + 1e-12); ax *= al; ay *= al; az *= al; const tx = R[D] - R[U], ty = R[D + 1] - R[U + 1], tz = R[D + 2] - R[U + 2]; let nx = ty * az - tz * ay, ny = tz * ax - tx * az, nz = tx * ay - ty * ax; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12); nx *= nl; ny *= nl; nz *= nl;
      const j = (q * nu + c) * 2, d0 = off[j], ed = off[j + 1], x = R[i] + nx * d0 + ax * ed, y = R[i + 1] + ny * d0 + ay * ed, z = R[i + 2] + nz * d0 + az * ed; if (this.fresh) { was[i] = x; was[i + 1] = y; was[i + 2] = z; s[i] = s[i + 1] = s[i + 2] = 0; }
      let lx = (was[i] - x) * vk * f, ly = (was[i + 1] - y) * vk * f, lz = (was[i + 2] - z) * vk * f; const m = lx * lx + ly * ly + lz * lz; if (m > M2) { const k = TIER.lagMax / Math.sqrt(m); lx *= k; ly *= k; lz *= k; } s[i] += (lx - s[i]) * kv; s[i + 1] += (ly - s[i + 1]) * kv; s[i + 2] += (lz - s[i + 2]) * kv; was[i] = x; was[i + 1] = y; was[i + 2] = z;
      const inn = s[i] * nx + s[i + 1] * ny + s[i + 2] * nz, k = inn < -d0 * .6 ? -inn - d0 * .6 : 0; p[i] = x + s[i] + nx * k; const yy = y + s[i + 1] + ny * k; p[i + 1] = yy < .004 ? .004 : yy; p[i + 2] = z + s[i + 2] + nz * k;   // внутрь юбки оборка не уходит
    } }
    this.fresh = false; this.surf.occlude(p, 3, .030); this.surf.update(p);
  }
}
