// garment-pipe.js — что платье получает за шов само: атласный кант по вырезу, талии и рельефам лифа, бейка по краям оборок
// и кружево нижней юбки, на полтора сантиметра видное из-под подола; у прозрачной юбки — ещё и подкладка. Всё лежит на готовых вершинах ткани, своей физики нет.
import * as THREE from 'three';
import { FABRICS, TRIMS, byId } from './data.js';
import { clamp, smooth } from './util.js';

export const PIPE = {
  neck: .0030, waist: .0030, seam: .0020,          // радиус канта, м
  bind: .0075, thick: .0016,                       // бейка по краю оборки: ширина и толщина, м
  grow: .16,                                       // какая доля линии вырастает разом, пока кант бежит за швом
  look: [.40, 1.5, .55, .40],                      // атлас канта спокойнее ткани: шероховатость, вытянутость и сила блика, отлив
  deep: [1.7, .72], thin: [1.35, 1.0], dim: .06, glow: .40,   // цвет: степень и доля яркости ткани, то же для прозрачной; темнее этой яркости — наоборот, светлее, на столько к отливу
};
const v = () => new THREE.Vector3(), CORD = [-1.75, -.95, 0, .95, 1.75].map((a) => [Math.sin(a), Math.cos(a) + .22, Math.sin(a), Math.cos(a)]), BIND = [[0, .10, .5, .87], [.10, 1, .10, 1], [.90, 1, -.10, 1], [1, .06, -.5, .87]];   // [вбок, вверх, нормаль вбок, нормаль вверх]

/** Цвет канта: тон ткани, но глубже; у самых тёмных тканей — светлее, у ткани с рисунком — второй её цвет, если он темнее. */
export function pipeTone(id) {
  const f = byId(FABRICS, id) || FABRICS[0], c = new THREE.Color(f.color), d = new THREE.Color(f.color2), lum = (q) => .2126 * q.r + .7152 * q.g + .0722 * q.b, [p, k] = f.family === 'chiffon' ? PIPE.thin : PIPE.deep; if (f.map && lum(d) < lum(c)) return '#' + d.getHexString(); if (lum(c) < PIPE.dim) c.lerp(d, PIPE.glow); else c.setRGB(c.r ** p * k, c.g ** p * k, c.b ** p * k); return '#' + c.getHexString();
}

/** Кант одной детали. Нитки — списки вершин её поверхностей: { surf, at: Int32Array, closed, r, flat, off }; flat — бейка по краю, иначе круглый шнур; off — сдвиг вниз по ткани, м. */
export class Piping {
  constructor(M, name) { this.M = M; this.geo = new THREE.BufferGeometry(); this.mesh = new THREE.Mesh(this.geo); this.mesh.name = 'garment:' + name; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.visible = false; this.mesh.onBeforeRender = (r, s, cam) => { const [from, n] = this.part[this.far]; this.geo.setDrawRange(from, cam.isPerspectiveCamera && cam.name !== 'mirror' ? n : 0); }; this.key = ''; this.runs = []; this.k = 0; this.far = 0; this.part = [[0, 0], [0, 0]]; }
  /** Сменился набор ниток — собираем сетку заново (число ярусов, распашная). */
  lay(runs) {
    this.runs = runs; let n = 0; const ix = [], uv = []; for (const q of runs) { const m = (q.flat ? BIND : CORD).length, c = q.at.length; q.o = n; for (let i = 0; i < c; i++) for (let j = 0; j < m; j++) uv.push(j * q.r, i * .012); n += c * m; }
    // вблизи — весь профиль, издали — только его опорные точки: столбцы те же, иначе ткань проткнёт кант
    this.part = [0, 1].map((far) => { const from = ix.length; for (const q of runs) { const F = q.flat ? BIND : CORD, J = far ? (q.flat ? [1, 2] : [0, 2, 4]) : F.map((_, j) => j), m = F.length, c = q.at.length, e = q.closed ? c : c - 1; for (let i = 0; i < e; i++) for (let k = 0; k < J.length - 1; k++) { const o = q.o + i * m, w = q.o + ((i + 1) % c) * m, a = o + J[k], d = o + J[k + 1], b = w + J[k], f = w + J[k + 1]; if (q.flat) ix.push(a, b, d, d, b, f); else ix.push(a, d, b, d, f, b); } } return [from, ix.length - from]; });
    this.geo.dispose(); const g = this.geo; for (const [k, s] of [['position', 3], ['normal', 3], ['tangent', 4], ['uv1', 2], ['aux', 4]]) { const a = new THREE.BufferAttribute(new Float32Array(n * s), s); if (s > 2 && k !== 'aux') a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); this[k] = a.array; } g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.boundingSphere = new THREE.Sphere(v(), 9); for (let i = 0; i < n; i++) { this.uv1[i * 2] = this.uv1[i * 2 + 1] = .5; this.aux[i * 4 + 1] = this.aux[i * 4 + 2] = this.tangent[i * 4 + 3] = 1; }
  }
  paint(fabric) { if (this.key === fabric) return; this.key = fabric; const color = pipeTone(fabric); const base = byId(FABRICS, fabric) || FABRICS[0]; this.mesh.material = this.M ? (this.M.cloth ? this.M.cloth('satin', { color, color2: base.map ? color : base.color, name: 'pipe', k: PIPE.look }) : this.M.trim('ribbon_satin', { color })) : new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: .4 }); }
  /** k — докуда кант уже добежал, 0..1; far — фигура в кадре целиком. */
  step(on, k, far = 0) {
    this.far = far ? 1 : 0; this.mesh.visible = on && k > .001 && this.runs.length > 0; if (!this.mesh.visible) return; const { position: P, normal: N, tangent: T } = this, w = PIPE.grow;
    for (const q of this.runs) {
      const S = q.surf, A = q.at, c = A.length, F = q.flat ? BIND : CORD, m = F.length, Sp = S.position, Sn = S.normal, St = S.tangent, off = q.off; let o = q.o * 3;
      for (let i = 0; i < c; i++) {
        const a = A[i] * 3, l = A[i ? i - 1 : q.closed ? c - 1 : 0] * 3, e = A[i < c - 1 ? i + 1 : q.closed ? 0 : i] * 3, g = k >= 1 ? 1 : smooth(0, w, k * (1 + w) - i / c), nx = Sn[a], ny = Sn[a + 1], nz = Sn[a + 2]; let x = Sp[a], y = Sp[a + 1], z = Sp[a + 2]; if (off) { const d = off[i], b = A[i] * 4; x += St[b] * d; y += St[b + 1] * d; z += St[b + 2] * d; } let ax = Sp[e] - Sp[l], ay = Sp[e + 1] - Sp[l + 1], az = Sp[e + 2] - Sp[l + 2]; const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az + 1e-14); ax *= al; ay *= al; az *= al; let sx, sy, sz, r = q.r * g, h = r;
        if (q.flat) { const t = a - S.mu * 2 * 3; sx = Sp[t] - x; sy = Sp[t + 1] - y; sz = Sp[t + 2] - z; const sl = 1 / Math.sqrt(sx * sx + sy * sy + sz * sz + 1e-14); sx *= sl; sy *= sl; sz *= sl; h = PIPE.thick * g; } else { sx = ay * nz - az * ny; sy = az * nx - ax * nz; sz = ax * ny - ay * nx; const sl = 1 / Math.sqrt(sx * sx + sy * sy + sz * sz + 1e-14); sx *= sl; sy *= sl; sz *= sl; }
        for (let j = 0; j < m; j++, o += 3) { const [b, u, p, d] = F[j], t = o / 3 * 4; P[o] = x + sx * b * r + nx * u * h; P[o + 1] = y + sy * b * r + ny * u * h; P[o + 2] = z + sz * b * r + nz * u * h; N[o] = sx * p + nx * d; N[o + 1] = sy * p + ny * d; N[o + 2] = sz * p + nz * d; T[t] = q.flat ? -sx : ax; T[t + 1] = q.flat ? -sy : ay; T[t + 2] = q.flat ? -sz : az; }
      }
    }
    const at = this.geo.attributes; at.position.needsUpdate = at.normal.needsUpdate = at.tangent.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); this.mesh.removeFromParent(); }
}
/** Нитки по сетке поверхности: вся строка r или столбец узла c от строки a до b. */
export const rowRun = (surf, r, o) => { const at = []; for (let c = 0; c < surf.mu - (surf.closed ? 1 : 0); c++) if (surf.cols[c].side !== 1) at.push(r * surf.mu + c); return { surf, at: Int32Array.from(at), closed: surf.closed, ...o }; };
export const colRun = (surf, c, a, b, o) => { const k = surf.cols.findIndex((q) => q.c === c && !q.k && q.side !== -1), at = []; for (let r = a; r <= b; r++) at.push(r * surf.mu + k); return { surf, at: Int32Array.from(at), closed: false, ...o }; };

// ───────────────────────────── нижняя кружевная юбка ─────────────────────────────
export const PETTI = { kind: 'lace_scallop', show: .017, inside: .009, from: [.40, .60], rows: 3, color: '#fff8ee', floor: .003 };   // сколько видно под подолом и насколько спрятано внутрь, м; с какой пышности появляется
export class Petticoat {
  constructor(skirt, M) {
    this.skirt = skirt; const n = this.n = skirt.nu * 2, { rows } = PETTI, m = (n + 1) * rows, g = this.geo = new THREE.BufferGeometry(), ix = []; for (const [k, s] of [['position', 3], ['normal', 3], ['tangent', 4], ['uv', 2]]) { const a = new THREE.BufferAttribute(new Float32Array(m * s), s); if (s > 2) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); this[k] = a.array; }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < n; c++) { const a = r * (n + 1) + c, b = a + n + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } g.setIndex(ix); g.boundingSphere = new THREE.Sphere(v(), 9); for (let i = 0; i < m; i++) this.tangent[i * 4 + 3] = 1;
    this.def = byId(TRIMS, PETTI.kind); this.mesh = new THREE.Mesh(g, M ? M.trim(PETTI.kind, { color: PETTI.color }) : new THREE.MeshStandardMaterial({ color: PETTI.color, side: 2 })); this.mesh.name = 'garment:petticoat'; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.visible = false; this.k = 0;
  }
  shape(S) { this.k = smooth(PETTI.from[0], PETTI.from[1], S.full); const { n, uv } = this, C = this.skirt.cloth, rep = Math.max(1, Math.round(C.girth[C.nv - 1] / this.def.repeat)); for (let r = 0; r < PETTI.rows; r++) for (let c = 0; c <= n; c++) { const i = (r * (n + 1) + c) * 2; uv[i] = c / n * rep; uv[i + 1] = 1 - r / (PETTI.rows - 1); } this.geo.attributes.uv.needsUpdate = true; }
  /** k — насколько платье сшито: кружево выезжает из-под подола вместе со швом. tier — последний ярус: видимый край у ярусной юбки — у него, а не у самой юбки. */
  step(on, k, tier = null) {
    k *= this.k; this.mesh.visible = on && k > .01; if (!this.mesh.visible) return; const { n, position: P, normal: N, tangent: T } = this, C = tier || this.skirt.cloth, { nu, p } = C, half = nu < n ? 1 : 0, h = (C.nv - 1) * nu * 3, u = h - nu * 3, w = this.def.width, W = n + 1, { rows } = PETTI, q = this.q || (this.q = new Float32Array(6));
    for (let c = 0; c <= n; c++) {
      const a = (c >> half) % nu * 3; if (half && c & 1) { const b = (a + 3) % (nu * 3), l = (a - 3 + nu * 3) % (nu * 3), e = (b + 3) % (nu * 3); for (let d = 0; d < 3; d++) { q[d] = (p[h + a + d] + p[h + b + d]) * .5625 - (p[h + l + d] + p[h + e + d]) * .0625; q[3 + d] = (p[u + a + d] + p[u + b + d]) * .5625 - (p[u + l + d] + p[u + e + d]) * .0625; } } else for (let d = 0; d < 3; d++) { q[d] = p[h + a + d]; q[3 + d] = p[u + a + d]; }
      const l = (((c + n - 1) % n) >> half) * 3, e = (((c + 1 + half) % n) >> half) * 3; let tx = q[0] - q[3], ty = q[1] - q[4], tz = q[2] - q[5]; const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 1e-12); tx *= tl; ty *= tl; tz *= tl; const ax = p[h + e] - p[h + l], ay = p[h + e + 1] - p[h + l + 1], az = p[h + e + 2] - p[h + l + 2]; let nx = ty * az - tz * ay, ny = tz * ax - tx * az, nz = tx * ay - ty * ax; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12); nx *= nl; ny *= nl; nz *= nl;
      for (let r = 0; r < rows; r++) { const i = r * W + c, j = i * 3, d = PETTI.show * k - w * (1 - r / (rows - 1)); P[j] = q[0] + tx * d - nx * PETTI.inside; const y = q[1] + ty * d - ny * PETTI.inside; P[j + 1] = y < PETTI.floor ? PETTI.floor : y; P[j + 2] = q[2] + tz * d - nz * PETTI.inside; N[j] = nx; N[j + 1] = ny; N[j + 2] = nz; T[i * 4] = tx; T[i * 4 + 1] = ty; T[i * 4 + 2] = tz; }
    }
    const at = this.geo.attributes; at.position.needsUpdate = at.normal.needsUpdate = at.tangent.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); this.mesh.removeFromParent(); }
}

// ───────────────────────────── подкладка прозрачной юбки ─────────────────────────────
export const LINING = {
  step: 2, rows: 10, win: 3,                       // столбец сетки на столько столбцов физики; строк; ± столбцов, по которым берётся внутренняя сторона складок
  gap: .0035, top: .0010,                          // насколько она глубже самой глубокой складки и сколько от этого у талии, м
  share: .58, below: .10, hem: .03,                // докуда: доля длины юбки (сразу под швом первого яруса), но не выше паха + below и не ниже подола − hem, м
};
/** Непрозрачный чехол от талии до середины бедра: идёт по внутренней стороне складок, поэтому сквозь шифон видно его, а не бельё. */
export class Lining {
  constructor(skirt, make) {
    this.skirt = skirt; this.make = make; this.mats = new Map(); const n = this.n = skirt.nu / LINING.step, { rows } = LINING, W = n + 1, m = W * rows, g = this.geo = new THREE.BufferGeometry(), ix = []; for (const [k, s] of [['position', 3], ['normal', 3], ['tangent', 4], ['uv', 2], ['uv1', 2]]) { const a = new THREE.BufferAttribute(new Float32Array(m * s), s); if (s > 2) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); this[k] = a.array; }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < n; c++) { const a = r * W + c, b = a + W; ix.push(a, b, a + 1, a + 1, b, b + 1); } g.setIndex(ix); g.boundingSphere = new THREE.Sphere(v(), 9); for (let i = 0; i < m; i++) this.tangent[i * 4 + 3] = 1;
    this.end = 0; this.row = new Float32Array(rows * skirt.nu * 3); this.mid = new Float32Array(rows * n * 3); this.dip = new Float32Array(n);
    this.mesh = new THREE.Mesh(g); this.ghost = new THREE.Mesh(g); for (const x of [this.mesh, this.ghost]) { x.name = 'garment:lining'; x.frustumCulled = false; x.receiveShadow = true; x.visible = false; }
  }
  /** Новая форма юбки: докуда идёт подкладка и развёртка. */
  shape(L) {
    const { n, uv, uv1, skirt } = this, { rows, share, below, hem } = LINING, H = skirt.geo.H, C = skirt.cloth, W = n + 1; this.end = clamp(Math.min(H - hem, Math.max(L.waist - L.crotch + below, share * H)) / H); for (let r = 0; r < rows; r++) { const f = this.end * r / (rows - 1); for (let c = 0; c <= n; c++) { const i = (r * W + c) * 2; uv[i] = c / n * C.girth[0]; uv[i + 1] = f * H; uv1[i] = c / n; uv1[i + 1] = f; } } this.geo.attributes.uv.needsUpdate = this.geo.attributes.uv1.needsUpdate = true;
  }
  /** cur и old — ткань юбки и прежняя под волной: у прозрачной своя подкладка, и волна у них общая. */
  step(on, cur, old, sheer) {
    const wear = (x, m) => { x.visible = on && !!m && sheer(m); if (!x.visible) return false; const id = m.userData.fid; let a = this.mats.get(id); if (!a) this.mats.set(id, a = this.make(id)); x.material = a; const p = a.userData.u, q = m.userData.u; if (p && q) p.wave.copy(q.wave).setW(0); return true; }; const a = wear(this.mesh, cur), b = wear(this.ghost, old); if (!a && !b) return;
    const { n, end, row: Q, mid: A, dip, position: P, normal: N, tangent: T } = this, { rows, step, win, gap, top } = LINING, { nu, nv, p } = this.skirt.cloth, W = n + 1, iw = 1 / (2 * win + 1);
    for (let r = 0; r < rows; r++) { const f = end * r / (rows - 1) * (nv - 1), a = Math.min(nv - 2, f | 0), t = f - a, s = a * nu * 3, dn = nu * 3, o = r * nu * 3, e = r * n * 3; for (let i = 0; i < dn; i++) Q[o + i] = p[s + i] + (p[s + dn + i] - p[s + i]) * t; for (let d = 0; d < 3; d++) { let sum = 0; for (let k = -win; k <= win; k++) sum += Q[o + (k < 0 ? k + nu : k) * 3 + d]; for (let c = 0; c < nu; c++) { if (c % step === 0) A[e + c / step * 3 + d] = sum * iw; const x = c + win + 1, y = c - win; sum += Q[o + (x >= nu ? x - nu : x) * 3 + d] - Q[o + (y < 0 ? y + nu : y) * 3 + d]; } } }
    for (let r = 0; r < rows; r++) {
      const o = r * n * 3, up = r ? o - n * 3 : o, dn = r < rows - 1 ? o + n * 3 : o, q = r * nu * 3, deep = top + (gap - top) * Math.min(1, r / 2);
      for (let c = 0; c < n; c++) {
        const i = c * 3, l = o + (c ? i - 3 : (n - 1) * 3), e = o + (c < n - 1 ? i + 3 : 0), ax = A[e] - A[l], ay = A[e + 1] - A[l + 1], az = A[e + 2] - A[l + 2]; let tx = A[dn + i] - A[up + i], ty = A[dn + i + 1] - A[up + i + 1], tz = A[dn + i + 2] - A[up + i + 2]; const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 1e-12); tx *= tl; ty *= tl; tz *= tl; let nx = ty * az - tz * ay, ny = tz * ax - tx * az, nz = tx * ay - ty * ax; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12); nx *= nl; ny *= nl; nz *= nl;
        const x = A[o + i], y = A[o + i + 1], z = A[o + i + 2], c0 = c * step; let m = 0; for (let k = -win; k <= win; k++) { const j = q + (c0 + k + nu) % nu * 3, d = (Q[j] - x) * nx + (Q[j + 1] - y) * ny + (Q[j + 2] - z) * nz; if (d < m) m = d; } dip[c] = m; const j = r * W + c; N[j * 3] = nx; N[j * 3 + 1] = ny; N[j * 3 + 2] = nz; T[j * 4] = tx; T[j * 4 + 1] = ty; T[j * 4 + 2] = tz;
      }
      for (let c = 0; c < n; c++) { const j = (r * W + c) * 3, i = o + c * 3, d = (dip[c ? c - 1 : n - 1] + 2 * dip[c] + dip[c < n - 1 ? c + 1 : 0]) / 4 - deep; P[j] = A[i] + N[j] * d; P[j + 1] = A[i + 1] + N[j + 1] * d; P[j + 2] = A[i + 2] + N[j + 2] * d; }
      const a = r * W, b = a + n; for (let d = 0; d < 3; d++) { P[b * 3 + d] = P[a * 3 + d]; N[b * 3 + d] = N[a * 3 + d]; T[b * 4 + d] = T[a * 4 + d]; }
    }
    const at = this.geo.attributes; at.position.needsUpdate = at.normal.needsUpdate = at.tangent.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); for (const m of this.mats.values()) m.dispose(); this.mesh.removeFromParent(); this.ghost.removeFromParent(); }
}
