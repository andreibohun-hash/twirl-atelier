// garment-trim.js — отделка по краям и декор. Каждый кадр едет за путём на деформированной ткани: кружево свисает с подола
// и чуть запаздывает, оборка идёт волной из своей ткани, жемчуг — инстансами, декор качается маятником на точке крепления.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TRIMS, DECOR, byId } from './data.js';
import { TAU, clamp, lerp, smooth, mulberry32, log } from './util.js';

/** Как ложится каждый вид: hang — свисает с края (иначе лежит на ткани), rows — рядов поперёк, step — шаг вдоль, м, lift — толщина над тканью, м. */
export const LAY = {
  lace_scallop: { hang: true, rows: 4, step: .016, lift: .0022, lag: 1, fall: .30 },
  lace_flora:   { hang: true, rows: 5, step: .018, lift: .0022, lag: 1, fall: .30 },
  feather_soft: { hang: true, rows: 4, step: .020, lift: .006, lag: .8, fall: .15, shells: [[0, .2, 1], [-.010, .75, .9], [.012, 1.25, .8]] },   // слои пуха: [откуда, отворот наружу, длина]
  ruffle_self:  { hang: true, rows: 5, step: .0065, lift: .0035, lag: .8, fall: .25, wave: .046, amp: .20 },   // wave — длина волны, м; amp — высота к ширине
  ribbon_satin: { hang: false, rows: 3, step: .016, lift: .0024, inset: .010 },
  braid_gold:   { hang: false, rows: 4, step: .012, lift: .0034, inset: .008, dome: .0016 },
  pearls:       { hang: false, bead: .0050, step: .0125, lift: .0040, inset: .007, max: 420 },
};
const MAXC = 420, LAG = { k: 30, max: .75 };       // столбцов в полосе не больше; скорость догоняния 1/с и предел отхода (доля ширины)
const v = () => new THREE.Vector3(), P0 = v(), N0 = v(), T0 = v(), A0 = v(), D0 = v(), W0 = v(), Q0 = v();

/** Полоса или нить вдоль пути. lines — пути платья (garment.js): line.place(L, d, pos, nor, tan) кладёт точку в d метрах ниже края. */
export class Trim {
  constructor(spec, M, fabricOf) {
    this.spec = spec; this.M = M; this.fabricOf = fabricOf; this.def = byId(TRIMS, spec.kind) || TRIMS[0]; this.lay = LAY[this.def.id]; this.pearl = this.def.id === 'pearls'; this.dirty = true; this.fresh = true; this.key = '';
    const lay = this.lay; this.shells = lay.shells || [[0, 0, 1]]; const n = this.n = this.pearl ? lay.max : MAXC; this.L = Array.from({ length: n + 1 }, () => ({})); this.sAt = new Float32Array(n + 1);
    if (this.pearl) { const g = new THREE.SphereGeometry(1, 10, 7); this.mesh = new THREE.InstancedMesh(g, null, n); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceMatrix.array.fill(0); for (let i = 0; i < n; i++) this.mesh.instanceMatrix.array[i * 16 + 15] = 1; }
    else {
      const rows = this.rows = lay.rows, sh = this.shells.length, m = (n + 1) * rows * sh, g = new THREE.BufferGeometry(); for (const [k, s] of [['position', 3], ['normal', 3], ['tangent', 4], ['uv', 2], ['uv1', 2], ['aux', 4]]) { const a = new THREE.BufferAttribute(new Float32Array(m * s), s); if (s > 2) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); this[k] = a.array; }
      const ix = []; for (let c = 0; c < n; c++) for (let q = 0; q < sh; q++) for (let r = 0; r < rows - 1; r++) { const a = ((q * rows + r) * (n + 1)) + c, b = a + n + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } g.setIndex(ix); this.per = (rows - 1) * 6 * sh; for (let i = 0; i < m; i++) { this.uv1[i * 2] = this.uv1[i * 2 + 1] = .5; this.aux[i * 4 + 1] = 1; this.aux[i * 4 + 2] = 1; this.tangent[i * 4 + 3] = 1; }
      this.free = new Float32Array((n + 1) * 3); this.mesh = new THREE.Mesh(g); g.boundingSphere = new THREE.Sphere(v(), 9);
    }
    this.mesh.frustumCulled = false; this.mesh.name = 'trim:' + spec.kind; this.mesh.castShadow = !this.pearl && lay.hang; this.mesh.receiveShadow = true; this.paint(); const r = mulberry32(spec.seed || 5); this.jit = Float32Array.from({ length: 64 }, () => r() - .5);
  }
  paint() { const f = this.def.id === 'ruffle_self' ? this.fabricOf(this.spec.path) : null, key = (this.spec.color || '') + '|' + (f || ''); if (key === this.key && this.mesh.material) return; this.key = key; const m = this.M ? this.M.trim(this.def.id, { color: this.spec.color || undefined, fabric: f || undefined }) : new THREE.MeshStandardMaterial({ color: this.spec.color || this.def.color || '#fff', side: 2 }); this.mesh.material = m; if (m.userData.depth) this.mesh.customDepthMaterial = m.userData.depth; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); if (this.mesh.isInstancedMesh) this.mesh.dispose(); }

  /** Разложить столбцы по длине пути поровну: зовётся при смене формы и концов полосы, а не каждый кадр. */
  layout(line) {
    const { spec, lay, n, L, sAt } = this; const t0 = spec.t0 || 0, t1 = Math.max(t0 + 1e-4, spec.t1 == null ? 1 : spec.t1), K = 160, cum = this.cum || (this.cum = new Float32Array(K + 1)); let s = 0; for (let i = 0; i <= K; i++) { line.at(lerp(t0, t1, i / K), P0); if (i) s += P0.distanceTo(Q0); cum[i] = s; Q0.copy(P0); } this.len = s;
    const full = line.closed && t1 - t0 > .999, cols = this.used = clamp(Math.round(s / lay.step), 2, n); this.full = full; let q = 0; for (let c = 0; c <= cols; c++) { const d = s * c / cols; while (q < K - 1 && cum[q + 1] < d) q++; const h = cum[q + 1] - cum[q]; line.locate(lerp(t0, t1, (q + (h > 1e-9 ? (d - cum[q]) / h : 0)) / K), L[c]); sAt[c] = d; }
    if (this.pearl) { this.mesh.count = full ? cols : cols + 1; return; } const { rows, uv, aux } = this, w = this.def.width, W = n + 1, rep = this.def.art ? (full ? s / Math.max(1, Math.round(s / this.def.repeat)) : this.def.repeat) : 1, cloth = !this.def.art, wave = lay.wave ? s / Math.max(3, Math.round(s / lay.wave)) : 0; this.waveLen = wave;
    this.shells.forEach((sh, q2) => { for (let r = 0; r < rows; r++) for (let c = 0; c <= cols; c++) { const i = (q2 * rows + r) * W + c, f = r / (rows - 1); if (cloth) { uv[i * 2] = lay.wave ? sAt[c] * 1.8 : f * w; uv[i * 2 + 1] = lay.wave ? f * w : sAt[c]; aux[i * 4] = lay.wave ? (1 - f) * .9 : 0; aux[i * 4 + 1] = lay.wave ? (1 - f) * w + .001 : Math.min(f, 1 - f) * w + .0135; } else { uv[i * 2] = sAt[c] / rep + q2 * .37; uv[i * 2 + 1] = 1 - f; } } });
    const g = this.mesh.geometry; g.setDrawRange(0, cols * this.per); g.attributes.uv.needsUpdate = g.attributes.aux.needsUpdate = true;
  }

  step(line, dt) {
    const show = !!line && line.live; this.mesh.visible = show; if (!show) { this.fresh = true; return; } if (this.dirty || this.ver !== line.ver) { this.layout(line); this.dirty = false; this.ver = line.ver; }
    const { lay, L, used, spec } = this, w = this.def.width, edge = line.kind;
    if (this.pearl) { const a = this.mesh.instanceMatrix.array, r = lay.bead, d = edge === 'neck' ? lay.inset * .5 : edge === 'waist' ? 0 : edge === 'center' ? 0 : -lay.inset; for (let c = 0, e = this.mesh.count; c < e; c++) { line.place(L[c], d, P0, N0, T0); const i = c * 16; a[i] = a[i + 5] = a[i + 10] = r; a[i + 12] = P0.x + N0.x * lay.lift; a[i + 13] = P0.y + N0.y * lay.lift; a[i + 14] = P0.z + N0.z * lay.lift; } this.mesh.instanceMatrix.needsUpdate = true; return; }
    const { rows, position: P, normal: N, tangent: T, free } = this, W = this.n + 1, hang = lay.hang && (edge === 'hem' || edge === 'cuff'), jit = this.jit, wv = this.waveLen, kd = 1 - Math.exp(-LAG.k * dt), upTrim = lay.hang && edge === 'waist';
    for (let q = 0; q < this.shells.length; q++) {
      const [d0, turn, len] = this.shells[q], ww = w * len;
      for (let c = 0; c <= used; c++) {
        const l = L[c]; let ph = 0, am = 0; if (wv) { const s = this.sAt[c] / wv, k = Math.floor(s) & 63; ph = s * TAU + jit[k] * .9; am = lay.amp * ww * (1 + jit[(k + 9) & 63] * .7); }
        if (hang) {
          line.place(l, d0 - .003, P0, N0, T0); line.along(l, A0);
          D0.copy(T0); D0.y -= lay.fall; if (turn) D0.addScaledVector(N0, turn); D0.normalize(); const i3 = c * 3, tx = P0.x + D0.x * ww, ty = P0.y + D0.y * ww, tz = P0.z + D0.z * ww;
          if (q === 0) { if (this.fresh) { free[i3] = tx; free[i3 + 1] = ty; free[i3 + 2] = tz; } let ex = free[i3] - tx, ey = free[i3 + 1] - ty, ez = free[i3 + 2] - tz; const el = Math.sqrt(ex * ex + ey * ey + ez * ez), mx = ww * LAG.max; if (el > mx) { const k = mx / el; ex *= k; ey *= k; ez *= k; } ex -= ex * kd; ey -= ey * kd; ez -= ez * kd; free[i3] = tx + ex; free[i3 + 1] = ty + ey; free[i3 + 2] = tz + ez; }
          D0.x += (free[i3] - (q ? 0 : tx)) * (q ? 0 : lay.lag / ww); D0.y += (free[i3 + 1] - (q ? 0 : ty)) * (q ? 0 : lay.lag / ww); D0.z += (free[i3 + 2] - (q ? 0 : tz)) * (q ? 0 : lay.lag / ww); D0.normalize(); W0.crossVectors(D0, A0).normalize(); if (W0.dot(N0) < 0 && !turn) W0.negate();
          for (let r = 0; r < rows; r++) { const f = r / (rows - 1), i = ((q * rows + r) * W + c) * 3, b = am * smooth(-.15, 1, f), o = lay.lift * (1 - f * .6) + b * (1 + Math.cos(ph)) * .8, e = b * .7 * Math.sin(ph * 2); let y = P0.y + D0.y * ww * f + W0.y * o + A0.y * e, x = P0.x + D0.x * ww * f + W0.x * o + A0.x * e, z = P0.z + D0.z * ww * f + W0.z * o + A0.z * e; if (y < .003) { const k = .003 - y; x += N0.x * k; z += N0.z * k; y = .003; } P[i] = x; P[i + 1] = y; P[i + 2] = z; }
        } else {
          const base = edge === 'neck' ? (lay.hang ? 0 : lay.inset * .3) : edge === 'waist' ? (lay.hang ? 0 : -ww / 2) : edge === 'center' ? -ww / 2 : -(ww + lay.inset);
          for (let r = 0; r < rows; r++) { const f = r / (rows - 1), i = ((q * rows + r) * W + c) * 3; line.place(l, d0 + base + ww * f, P0, N0, T0); let o = lay.lift + (lay.dome || 0) * (1 - (2 * f - 1) ** 2) + turn * ww * f * .5; if (wv || upTrim) { const b = am * smooth(-.1, 1, f); o += b * (1 + Math.cos(ph)) + ww * .12 * f; line.along(l, A0); P0.addScaledVector(A0, b * .6 * Math.sin(ph * 2)); } P[i] = P0.x + N0.x * o; P[i + 1] = P0.y + N0.y * o; P[i + 2] = P0.z + N0.z * o; }
        }
      }
      // нормали по самой полосе; касательная — вдоль нити: у ленты нить идёт вдоль пути, у оборки — поперёк
      const alongGrain = !lay.wave, o0 = q * rows * W; for (let r = 0; r < rows; r++) for (let c = 0; c <= used; c++) {
        const i = o0 + r * W + c, l = this.full && c === 0 ? o0 + r * W + used - 1 : c ? i - 1 : i, e = this.full && c === used ? o0 + r * W + 1 : c < used ? i + 1 : i, a = r ? i - W : i, b = r < rows - 1 ? i + W : i, ux = P[e * 3] - P[l * 3], uy = P[e * 3 + 1] - P[l * 3 + 1], uz = P[e * 3 + 2] - P[l * 3 + 2], dx = P[b * 3] - P[a * 3], dy = P[b * 3 + 1] - P[a * 3 + 1], dz = P[b * 3 + 2] - P[a * 3 + 2];
        const nx = dy * uz - dz * uy, ny = dz * ux - dx * uz, nz = dx * uy - dy * ux, k = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-20); N[i * 3] = nx * k; N[i * 3 + 1] = ny * k; N[i * 3 + 2] = nz * k; const gx = alongGrain ? ux : dx, gy = alongGrain ? uy : dy, gz = alongGrain ? uz : dz, h = 1 / Math.sqrt(gx * gx + gy * gy + gz * gz + 1e-20); T[i * 4] = gx * h; T[i * 4 + 1] = gy * h; T[i * 4 + 2] = gz * h; }
    }
    this.fresh = false; const at = this.mesh.geometry.attributes; at.position.needsUpdate = at.normal.needsUpdate = at.tangent.needsUpdate = true; void spec;
  }
}

// ───────────────────────────── декор ─────────────────────────────
const SWING = { f: 2.1, z: .16, k: .045, max: .55 };   // маятник: частота, затухание, рад на 1 м/с, предел
const AX = ['x', 'y', 'z'], RING = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-.7, -.7], [.7, -.7], [-.7, .7], [.7, .7]], REST = .40;   // точки опоры вокруг предмета (в долях размера): он лежит на гребнях складок, а не тонет в ложбине
const TAIL = { id: 'bow_long', n: 9, len: .33, side: .045, from: .035, lag: .045, max: .10, over: .005 };   // хвосты длинного банта: точек вдоль, длина и полуширина опоры, откуда гнутся, запаздывание (с) и его предел, над тканью — м
const lib = new Map(), loader = new GLTFLoader();
/** Модель декора: assets/props/<id>.glb; нет файла — простая форма того же размера. */
function model(kind) {
  if (!lib.has(kind)) { const D = byId(DECOR, kind) || DECOR[0]; lib.set(kind, loader.loadAsync(new URL(`../assets/props/${kind}.glb`, import.meta.url).href).then((g) => { const out = []; g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (o.isMesh) { const q = o.geometry.clone().applyMatrix4(o.matrixWorld); if (!q.attributes.normal) q.computeVertexNormals(); out.push({ geo: q, mat: o.material }); } }); return out.length ? out : null; }).catch(() => null).then((r) => { if (r) return r; log('event', 'decor.missing', kind); const q = new THREE.SphereGeometry(D.size * .4, 20, 14); q.scale(1, .8, .5); q.translate(0, 0, D.size * .16); return [{ geo: q, mat: null }]; })); }
  return lib.get(kind);
}
const X0 = v(), Y0 = v(), Z0 = v(), U0 = v(), V0 = v();
const flat = (a) => { const o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i); o[i * 3 + 1] = a.getY(i); o[i * 3 + 2] = a.getZ(i); } return o; };   // у GLB атрибуты перемежёны
export class Decor {
  constructor(spec, M) {
    this.spec = spec; this.M = M; this.def = byId(DECOR, spec.kind) || DECOR[0]; this.mesh = new THREE.Group(); this.mesh.name = 'decor:' + spec.kind; this.mesh.matrixAutoUpdate = false; this.soft = this.def.id === TAIL.id; this.fresh = true; this.dirty = true;
    this.pos = v(); this.was = v(); this.s = v(); this.sv = v(); this.ring = RING.map(() => ({})); this.pts = RING.map(v); if (this.soft) { const n = TAIL.n; this.tail = Array.from({ length: n * 3 }, () => ({})); this.tp = Array.from({ length: n }, v); this.tn = Array.from({ length: n }, v); this.tw = Array.from({ length: n }, v); this.ts = Array.from({ length: n }, v); this.tq = [v(), v(), v()]; } this.build();
  }
  async build() {
    const kind = this.spec.kind, parts = await model(kind); if (this.dead || kind !== this.spec.kind) return; this.mesh.clear(); this.bend = [];
    for (const { geo, mat } of parts) { let g = geo; if (this.soft) { g = geo.clone(); const b = { geo: g }; for (const [k, to] of [['position', 'pos'], ['normal', 'nor']]) { b[to] = flat(geo.attributes[k]); g.setAttribute(k, new THREE.BufferAttribute(b[to].slice(), 3).setUsage(THREE.DynamicDrawUsage)); } this.bend.push(b); } const m = new THREE.Mesh(g, this.skin(mat)); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; if (m.material.userData.depth) m.customDepthMaterial = m.material.userData.depth; this.mesh.add(m); } this.src = parts;
  }
  /** Материал — всегда от «Картинки»: рисунок и рельеф она берёт из того же GLB, поэтому на платье предмет такой же, как в лотке. */
  skin(mat) { const color = this.def.tint && this.spec.color ? this.spec.color : undefined; if (this.M) return this.M.decor(this.spec.kind, { color }); const m = mat ? mat.clone() : new THREE.MeshStandardMaterial(); if (color) m.color.set(color); return m; }
  paint() { if (this.src) this.mesh.children.forEach((m, i) => { m.material = this.skin(this.src[i].mat); if (m.material.userData.depth) m.customDepthMaterial = m.material.userData.depth; }); }
  /** spot(part, u, v, dx, dy, out) — место на платье рядом с креплением (garment.js); ver — номер формы: сменился — места ищем заново. */
  step(spot, ver, live, dt) {
    this.mesh.visible = live; if (!live) { this.fresh = true; return; } const { spec: q, def, ring, pts } = this, k = q.scale || 1, a = q.rot || 0, c = Math.cos(a), s = Math.sin(a);
    if (this.dirty || this.ver !== ver) { const r = def.size * REST * k; RING.forEach(([x, y], i) => spot(q.part, q.u, q.v, x * r, y * r, ring[i])); if (this.soft) for (let i = 0; i < TAIL.n; i++) { const d = TAIL.len * k * i / (TAIL.n - 1); for (let j = 0; j < 3; j++) { const x = (j - 1) * TAIL.side * k; spot(q.part, q.u, q.v, s * d + c * x, c * d - s * x, this.tail[i * 3 + j]); } } this.dirty = false; this.ver = ver; }
    for (let i = 0; i < 9; i++) ring[i].surf.sample(ring[i], pts[i], i ? null : N0, i ? null : T0);
    // мелкое держится за саму ткань, крупное — за огибающую складок
    U0.subVectors(pts[2], pts[1]); V0.subVectors(pts[4], pts[3]); Z0.crossVectors(V0, U0).normalize(); if (Z0.dot(N0) < 0) Z0.negate(); N0.lerp(Z0, smooth(.015, .05, def.size * k)).normalize(); let lift = 0; for (let i = 1; i < 9; i++) lift = Math.max(lift, U0.subVectors(pts[i], pts[0]).dot(N0)); lift = Math.min(lift * .85, def.size * k * .7) + .002;
    const P = this.pos.copy(pts[0]).addScaledVector(N0, lift); if (this.fresh) { this.was.copy(P); this.s.set(0, 0, 0); this.sv.set(0, 0, 0); }
    // маятник: отклонение против скорости точки крепления
    const W = SWING, w = TAU * W.f, h = Math.min(dt, .04), iv = dt > 1e-4 ? 1 / dt : 0; for (const x of AX) { const vel = clamp((P[x] - this.was[x]) * iv, -6, 6), t = -vel * W.k; this.sv[x] += (w * w * (t - this.s[x]) - 2 * W.z * w * this.sv[x]) * h; this.s[x] = clamp(this.s[x] + this.sv[x] * h, -W.max, W.max); if (!(this.s[x] === this.s[x])) this.s[x] = this.sv[x] = 0; } this.was.copy(P);
    Z0.copy(N0); Y0.copy(V0).normalize().negate(); Y0.y += .15; Y0.addScaledVector(this.s, -1).addScaledVector(Z0, -Y0.dot(Z0)).normalize(); Z0.addScaledVector(this.s, .25).normalize(); X0.crossVectors(Y0, Z0).normalize(); Y0.crossVectors(Z0, X0); U0.copy(X0).multiplyScalar(c).addScaledVector(Y0, s); Y0.multiplyScalar(c).addScaledVector(X0, -s); X0.copy(U0);
    const e = this.mesh.matrix.elements; if (this.soft) { this.tails(dt, k); this.fresh = false; return; } this.fresh = false;
    e[0] = X0.x * k; e[1] = X0.y * k; e[2] = X0.z * k; e[4] = Y0.x * k; e[5] = Y0.y * k; e[6] = Y0.z * k; e[8] = Z0.x * k; e[9] = Z0.y * k; e[10] = Z0.z * k; e[12] = P.x; e[13] = P.y; e[14] = P.z; this.mesh.matrixWorldNeedsUpdate = true;
  }
  /** Длинный бант: узел и петли жёсткие, хвосты гнутся по юбке и запаздывают за ней. */
  tails(dt, k) {
    const { tail, tp, tn, tw, ts, tq, bend, pos: O } = this, n = TAIL.n, vk = dt > 1e-4 ? TAIL.lag / dt : 0, kv = 1 - Math.exp(-12 * dt); if (!bend || !bend.length) return;
    for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) { const L = tail[i * 3 + j]; L.surf.sample(L, tq[j], j === 1 ? tn[i] : null); } const C = tp[i].copy(tq[0]).add(tq[1]).add(tq[2]).multiplyScalar(1 / 3), N = tn[i]; if (i) { U0.subVectors(tq[2], tq[0]); V0.subVectors(C, tp[i - 1]); W0.crossVectors(V0, U0); if (W0.lengthSq() > 1e-12) { W0.normalize(); if (W0.dot(N) < 0) W0.negate(); N.copy(W0); } } else N.copy(Z0); let up = 0; for (let j = 0; j < 3; j++) up = Math.max(up, U0.subVectors(tq[j], C).dot(N)); C.addScaledVector(N, up + TAIL.over); }
    for (let i = 1; i < n; i++) { const f = i / (n - 1), C = tp[i], S = ts[i]; if (this.fresh) { tw[i].copy(C); S.set(0, 0, 0); } U0.subVectors(tw[i], C).multiplyScalar(vk * f * f); const l = U0.length(), m = TAIL.max * f; if (l > m) U0.multiplyScalar(m / l); S.lerp(U0, kv); tw[i].copy(C); C.add(S); const inn = S.dot(tn[i]); if (inn < 0) C.addScaledVector(tn[i], -inn * .9); if (C.y < .01) C.y = .01; }
    const st = TAIL.len / (n - 1), a0 = TAIL.from;
    for (const b of bend) {
      const src = b.pos, sn = b.nor, dst = b.geo.attributes.position.array, dn = b.geo.attributes.normal.array;
      for (let i = 0; i < src.length; i += 3) {
        const x = src[i], y = src[i + 1], z = src[i + 2], ax = sn[i], ay = sn[i + 1], az = sn[i + 2]; let px = O.x + (X0.x * x + Y0.x * y + Z0.x * z) * k, py = O.y + (X0.y * x + Y0.y * y + Z0.y * z) * k, pz = O.z + (X0.z * x + Y0.z * y + Z0.z * z) * k, nx = X0.x * ax + Y0.x * ay + Z0.x * az, ny = X0.y * ax + Y0.y * ay + Z0.y * az, nz = X0.z * ax + Y0.z * ay + Z0.z * az;
        if (y < -a0 * .5) { const w = smooth(a0 * .5, a0 * 2.2, -y), f = Math.min(-y / st, n - 1.001), g = f | 0, t = f - g, A = tp[g], B = tp[g + 1], NA = tn[g], NB = tn[g + 1]; let tx = B.x - A.x, ty = B.y - A.y, tz = B.z - A.z; const l = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 1e-12); tx *= l; ty *= l; tz *= l; const mx = NA.x + (NB.x - NA.x) * t, my = NA.y + (NB.y - NA.y) * t, mz = NA.z + (NB.z - NA.z) * t; let ux = my * tz - mz * ty, uy = mz * tx - mx * tz, uz = mx * ty - my * tx; const ul = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz + 1e-12); ux *= ul; uy *= ul; uz *= ul; if (ux * X0.x + uy * X0.y + uz * X0.z < 0) { ux = -ux; uy = -uy; uz = -uz; }
          const qx = A.x + (B.x - A.x) * t + (ux * x + mx * z) * k, qy = A.y + (B.y - A.y) * t + (uy * x + my * z) * k, qz = A.z + (B.z - A.z) * t + (uz * x + mz * z) * k; px += (qx - px) * w; py += (qy - py) * w; pz += (qz - pz) * w; nx += (ux * ax - tx * ay + mx * az - nx) * w; ny += (uy * ax - ty * ay + my * az - ny) * w; nz += (uz * ax - tz * ay + mz * az - nz) * w; }
        dst[i] = px; dst[i + 1] = py; dst[i + 2] = pz; dn[i] = nx; dn[i + 1] = ny; dn[i + 2] = nz;
      }
      b.geo.attributes.position.needsUpdate = b.geo.attributes.normal.needsUpdate = true;
    }
  }
  dispose() { this.dead = true; this.mesh.removeFromParent(); for (const b of this.bend || []) b.geo.dispose(); }
}
