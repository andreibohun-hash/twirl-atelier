// garment-skirt.js — юбка на физике: целевая форма → длины покоя, опора под складками, память формы, качание колокола.
// Форма меняет длины и цели, а не топологию: 144 столбца × 32 строки у юбки, 96 × 24 у распашной.
import { TAU, clamp, lerp, smooth, damp } from './util.js';
import { FAMILIES } from './data.js';
import { Cloth, Support, CLOTH, LEG_LEVELS } from './cloth.js';
import { PLEATS, skirtGeo, skirtTarget, pleatNoise, skirtRow, bodyUnder } from './garment-form.js';

export const SKIRT = {
  nu: 144, nv: 32, overU: 96, overV: 24,
  shrink: .985,                            // нить короче цели на полтора процента: столько ткань вытягивается под своим весом, и подол встаёт ровно в цель
  gap: .012,                               // просвет между слоями, м
  over: { k: .90, train: .62, open: .085, gap: .020 },
  drive: 150, driveMove: .42, driveHem: .62, tight: 1200, tightLeg: 420, waist: 260, slimBend: .26,   // память формы: 1/с²; скорость (м/с), при которой она слабеет вдвое; доля у подола;
                                           // добавка там, где ткань по фигуре: на бёдрах, вдоль ног, у пояса; изгиб узкой юбки не слабее этого — без него на атласе видна рябь
  sway: { f: 1.05, z: .26, k: .55 },       // колокол подъюбника: частота качания, затухание, доля от хода таза
  gust: .13,                               // сквозняк в покое, м/с
  swirl: .85, swirlLag: 3.4,               // какую долю вращения юбка передаёт воздуху и как быстро (1/с): сразу после рывка ткань отстаёт, потом едет вместе
  lag: [.10, .75], lagK: 70, lagD: 5,      // свободное отставание подола (рад) у узкой и пышной юбки; дальше тянет пружина, 1/с² и 1/с
  give: 1.02, giveMax: 1.9,                // узкая юбка на шаге: запас к обхвату ног и предел растяжения (квадрат длины)
  untwist: [.55, .90],                     // какую часть закрутки память формы прощает: у узкой и у пышной юбки
  cut: 12,                                 // клиньев в крое (швы на каждом втором — см. SEAM)
};
/** Свойства ткани в физике из FAMILIES: податливость → жёсткость связей за подшаг, масса → сколько весит воздух. */
export function clothParams(fam) {
  const F = FAMILIES[fam] || FAMILIES.satin, P = PLEATS[fam] || PLEATS.satin;
  return { stretch: 1 - F.stretch * 1.2, warp: 1 - F.stretch * .6, shear: lerp(.05, .30, F.bend), bendU: lerp(.02, .30, F.bend ** 1.4), bendV: lerp(.015, .35, F.bend ** 1.3), drive: SKIRT.drive * P.crisp, air: CLOTH.air * (.45 + F.drag) / F.mass * .5, damp: .15 + F.damp * 2.2, gust: SKIRT.gust * clamp(.16 / F.mass, .45, 2.4), layer: 0 };
}

export class Skirt {
  constructor(body, { over = false } = {}) {
    this.over = over; this.nu = over ? SKIRT.overU : SKIRT.nu; this.nv = over ? SKIRT.overV : SKIRT.nv; const n = this.nu * this.nv;
    this.cloth = new Cloth(this.nu, this.nv, { closed: !over }); this.sup = over ? null : new Support(); this.local = new Float32Array(n * 3); this.next = new Float32Array(n * 3); this.us = new Float32Array(this.nu); this.world = new Float32Array(n * 3);
    this.pinI = new Int32Array(this.nu * 4); this.pinW = new Float32Array(this.nu * 4); this.pinP = new Float32Array(this.nu * 3); this.frame = new Float32Array(12); this.offs = new Float32Array(this.nv * 2); this.tw0 = new Float32Array(this.nv); this.soft = new Float32Array(this.nv); this.firm = new Float32Array(this.nv);
    this.dep = new Float32Array(this.nv); this.depOk = false; this.flare = 0; this.fresh = true; this.vx = 0; this.vz = 0; this.hip = [0, 0, 0]; this.spinW = 0; this.yaw = null; this.setBody(body);
  }
  setBody(body) { this.body = body; this.fresh = true; this.skin = (y, u) => body.radius(y, u, true); this.skin.leg = (y, u) => body.legHull(y, u, this.axis(y)); const o = [0, 0]; this.axis = (y) => body.axis(Math.max(y, body.L.crotch), o)[1] * smooth(.2, body.L.crotch, y); this.noise = null; }
  /** Ткань меняется — меняется и рисунок складок; число складок другое, поэтому неровность пересчитываем. */
  setFamily(fam, seed) { if (this.fam === fam && this.seed === seed && this.noise) return; this.fam = fam; this.seed = seed; const P = PLEATS[fam] || PLEATS.satin; this.P = P; this.noise = pleatNoise(this.over ? Math.max(8, Math.round(P.n * .75)) : P.n, seed + (this.over ? 5 : 0), P.jit); this.want = clothParams(fam); if (this.over) this.want.layer = SKIRT.gap; if (this.fresh) Object.assign(this.cloth.k, this.want); }

  /** Новая форма: цель, длины покоя, опора. Точки едут вместе с целью сразу, скорости не трогаем — без рывка и без ожидания. */
  shape(S, slack, hug) {
    const { nu, nv, cloth, body, next, local, us } = this, L = body.L, opt = this.over ? SKIRT.over : null, geo = this.geo = skirtGeo(S, L, this.skin, hug + (this.over ? .004 : 0), opt); this.S = S;
    this.depOk = false; const A = skirtTarget(next, nu, nv, S, L, this.P, this.noise, this.skin, this.axis, geo, us, opt); cloth.setRest(next, slack, SKIRT.shrink); cloth.setU(us); cloth.k.squeeze = lerp(.60, CLOTH.squeeze, smooth(.05, .45, S.full)); this.slim = 1 - smooth(.05, .40, S.full); if (!this.over) this.supportTable(S, L, geo);
    if (!this.fresh && this.frame) { const m = body.frame(body.hip, this.frame), p = cloth.p, tw = cloth.twist; for (let r = 1; r < nv; r++) { const c = Math.cos(tw[r]), s = Math.sin(tw[r]); for (let k = r * nu, e = k + nu; k < e; k++) { const i = k * 3, dx0 = next[i] - local[i], dy = next[i + 1] - local[i + 1], dz0 = next[i + 2] - local[i + 2], dx = dx0 * c + dz0 * s, dz = dz0 * c - dx0 * s; p[i] += m[0] * dx + m[3] * dy + m[6] * dz; p[i + 1] = Math.max(CLOTH.floorY, p[i + 1] + m[1] * dx + m[4] * dy + m[7] * dz); p[i + 2] += m[2] * dx + m[5] * dy + m[8] * dz; } } }
    { const F = cloth.floor = cloth.floor || new Float32Array(nu * nv), on = geo.train > .01; for (let i = 0; i < nu * nv; i++) F[i] = on && next[i * 3 + 1] < .05 ? Math.max(0, next[i * 3 + 1] - .006) : 0; for (let r = 0; r < nv; r++) { const h = geo.H * r / (nv - 1); this.soft[r] = lerp(1, SKIRT.driveHem, r / (nv - 1)); this.firm[r] = lerp(SKIRT.tightLeg, SKIRT.tight, smooth(L.crotch - .06, L.crotch + .06, L.waist - h)) * (1 - smooth(.0025, .013, A[r])) * smooth(0, .1, h) + SKIRT.waist * (1 - smooth(0, .11, h)); } }
    local.set(next); this.pins(); this.rHem = 0; for (let c = 0; c < nu; c++) { const i = ((nv - 1) * nu + c) * 3; this.rHem += Math.hypot(local[i], local[i + 2]); } this.rHem /= nu; this.rMax = Math.max(this.rHem * 1.15, cloth.girth[nv - 1] / TAU);
  }
  /** Талия едет по коже: точки покоя верхней строки и веса костей. */
  pins() { const { nu, body, local, pinI, pinW, pinP } = this, y = body.L.waist; for (let c = 0; c < nu; c++) { const i = c * 3, u = Math.atan2(local[i], local[i + 2] - this.axis(y)) / TAU; pinP[i] = local[i]; pinP[i + 1] = y; pinP[i + 2] = local[i + 2]; body.weights(y, u, pinI, pinW, c * 4); } }
  pinWorld(out) { const { nu, body, pinI, pinW, pinP } = this, M = body.M; for (let c = 0; c < nu; c++) { const i = c * 3, x = pinP[i], y = pinP[i + 1], z = pinP[i + 2]; let X = 0, Y = 0, Z = 0; for (let j = 0; j < 4; j++) { const w = pinW[c * 4 + j]; if (w === 0) continue; const o = pinI[c * 4 + j] * 12; X += w * (M[o] * x + M[o + 3] * y + M[o + 6] * z + M[o + 9]); Y += w * (M[o + 1] * x + M[o + 4] * y + M[o + 7] * z + M[o + 10]); Z += w * (M[o + 2] * x + M[o + 5] * y + M[o + 8] * z + M[o + 11]); } out[i] = X; out[i + 1] = Y; out[i + 2] = Z; } }

  /** Опора: внутренний край складок по высоте — радиус рядом Фурье (cos kθ), тело внутри него. */
  supportTable(S, L, geo) {
    const T = this.sup, K = 32, o = { R: 0, girth: 0, hull: 0 }, rr = new Float64Array(K), { nv } = this; T.y0 = 0; T.y1 = L.waist + .02;
    for (let i = 0; i < T.n; i++) {
      const y = T.y0 + (T.y1 - T.y0) * i / (T.n - 1), h = clamp(L.waist - y, 0, geo.H * 1.2), v = clamp(h / geo.H) * (nv - 1), r0 = Math.min(nv - 2, v | 0), t = v - r0, cz = this.axis(y); let mx = 0;
      for (let k = 0; k < K; k++) { const u = k / K; skirtRow(Math.min(h, geo.H), S, L, geo, u, this.skin, o); const under = bodyUnder(this.skin, L, y, u) + geo.hug * .6, slim = y < L.crotch ? .86 : 1; let R = Math.max(under * slim, o.R - this.depth(r0, t) * 2 - .004); rr[k] = R; mx = Math.max(mx, R); }
      const a = [0, 0, 0, 0, 0, 0]; for (let q = 0; q < 6; q++) { let s = 0; for (let k = 0; k < K; k++) s += rr[k] * Math.cos(q * k / K * TAU); a[q] = s / K * (q ? 2 : 1); }
      let lack = 0; for (let k = 0; k < K; k++) { let f = 0; for (let q = 0; q < 6; q++) f += a[q] * Math.cos(q * k / K * TAU); lack = Math.max(lack, bodyUnder(this.skin, L, y, k / K) * (y < L.crotch ? .8 : 1) - .001 - f); } a[0] += Math.max(0, lack);   // ряд нигде не должен зайти под кожу
      for (let q = 0; q < 6; q++) T.f[i * 6 + q] = a[q]; T.cz[i] = cz; T.rm[i] = mx + .012; T.k[i] = lerp(1, .5, smooth(.02, .16, h) * smooth(.15, .6, S.full));
    }
    for (let i = 0; i < T.n - 1; i++) T.sl[i] = clamp((T.f[i * 6] - T.f[i * 6 + 6]) / ((T.y1 - T.y0) / (T.n - 1)), -.5, 3); T.sl[T.n - 1] = 0;
  }
  depth(r, t) { const { nu, nv, next } = this; if (!this.depOk) { this.depOk = true; for (let q = 0; q < nv; q++) { let a = 9, b = 0; for (let c = 0; c < nu; c++) { const i = (q * nu + c) * 3, R = Math.hypot(next[i], next[i + 2]); if (Math.abs(this.us[c] - .25) < .16) { a = Math.min(a, R); b = Math.max(b, R); } } this.dep[q] = Math.max(0, b - a) * .42; } } return lerp(this.dep[r], this.dep[Math.min(nv - 1, r + 1)], t); }

  /** Кадр: положение тела, отставание строк, цели памяти формы, такты физики. */
  step(dt, now) {
    const { cloth, body, sup, nu, nv, local } = this, m = body.frame(body.hip, this.frame), K = cloth.k, W = this.want; const mix = 1 - Math.exp(-5 * dt); for (const k in W) K[k] += (W[k] - K[k]) * mix; K.bendU = Math.max(K.bendU, SKIRT.slimBend * this.slim);
    const S = this.support = sup || this.support; if (this.fresh) { S.m0.set(m); S.m1.set(m); }
    if (!this.over) { S.m0.set(S.m1); S.m1.set(m); const top = body.L.crotch + .10; S.legTop = top; if (this.fresh) { body.legTable(S.legs1, top, m); } S.legs0.set(S.legs1); body.legTable(S.legs1, top, m); S.legsOn = this.needLegs(S); S.hb0.set(S.hb1); const hb = body.hipShift(S, S.hb1, m); S.hbMax = Math.max(hb, this.hbWas || 0); this.hbWas = hb; if (this.fresh) S.hb0.set(S.hb1); this.yields(S, dt); }
    // прыжок тела (новая сцена, долгая пауза): ткань переносится вместе с ним, а не летит вдогонку
    const jump = Math.hypot(S.m1[9] - S.m0[9], S.m1[10] - S.m0[10], S.m1[11] - S.m0[11]), turn = 1 - (S.m0[0] * S.m1[0] + S.m0[1] * S.m1[1] + S.m0[2] * S.m1[2]);
    if (!this.fresh && !this.over && (jump > .35 || turn > .6)) { this.jumped = S.m0.slice(); }
    const J = this.over ? this.base && this.base.jumped : this.jumped; if (J && !this.fresh) cloth.carry(J, m); if (J && !this.over) S.m0.set(m);
    this.pinWorld(cloth.pin1); if (this.fresh) { this.goals(m, true); cloth.support = S; cloth.reset(cloth.goal); this.fresh = false; } if (J) cloth.pin0.set(cloth.pin1);
    // угловая скорость тела — для воздуха, который юбка тащит с собой, и для раздутого колокола
    const yaw = Math.atan2(m[6], m[8]); if (this.yaw == null || J) this.yaw = yaw; let dy = yaw - this.yaw; if (dy > Math.PI) dy -= TAU; if (dy < -Math.PI) dy += TAU; this.yaw = yaw; this.spinW = damp(this.spinW, dy / Math.max(dt, 1e-3), 14, dt); this.airW = J ? 0 : damp(this.airW || 0, this.spinW * SKIRT.swirl, SKIRT.swirlLag, dt); cloth.swirl = this.airW;
    if (!this.over) this.swing(m, dt);
    this.goals(m, false, dt); const mv = cloth.speed / SKIRT.driveMove; { const k = K.drive / (1 + mv * mv) ** 1.25; for (let r = 0; r < nv; r++) cloth.hold[r] = k * this.soft[r] + this.firm[r]; } cloth.support = S; cloth.step(dt, now); this.bad = cloth.heal(); if (!this.over) this.jumpedOut = J; this.measure(m);
  }
  /** После шага всех слоёв снять отметку прыжка. */
  settle() { this.jumped = null; }

  /** Ноги нужны физике, только если могут достать до ткани: под бальным колоколом их не считаем. */
  needLegs(S) { const L = S.legs1, n = LEG_LEVELS, iy = (S.n - 1) / (S.y1 - S.y0); for (let l = 0; l < n; l += 3) { const i = l * 8, g = clamp(l / (n - 1) * S.legTop * iy, 0, S.n - 1) | 0, R = S.f[g * 6] - .02, x = (L[i] + L[i + 3]) / 2, z = (L[i + 1] + L[i + 4]) / 2, half = Math.hypot(L[i] - L[i + 3], L[i + 1] - L[i + 4]) / 2 + Math.max(L[i + 2], L[i + 5]) / L[i + 6]; if (Math.hypot(x, z) + half > R) return true; } return false; }

  /** Узкая юбка на широком шаге: ткань поддаётся ровно настолько, чтобы обойти ноги, и делит растяжение на всю строку. Иначе оно собирается дырой у колена. */
  yields(S, dt) { const { cloth, body, local, nu, nv } = this, G = cloth.give, k = 1 - Math.exp(-9 * dt), gap = TAU * (CLOTH.skin + .003); for (let r = 1; r < nv; r++) { const y = local[r * nu * 3 + 1]; let w = 1; if (S.legsOn && y < S.legTop) { const P = body.legGirth(S.legs1, S.legTop, y), more = Math.max(0, P - body.legGirth(body.legRest, S.legTop, y)), g = cloth.girth[r], q = Math.min((P + gap) * SKIRT.give, g + more * SKIRT.give) / g; w = clamp(q * q, 1, SKIRT.giveMax); } G[r] = w > G[r] ? w : G[r] + (w - G[r]) * k; } }

  /** Качание колокола: подъюбник — маятник под тазом, подол отстаёт от шага и доезжает. */
  swing(m, dt) {
    const S = this.sup, W = SKIRT.sway, w = TAU * W.f, k = W.k * smooth(.15, .8, this.S ? this.S.full : 0), st = Math.min(dt, .05); const vx = (S.m1[9] - S.m0[9]) / Math.max(dt, 1e-3), vz = (S.m1[11] - S.m0[11]) / Math.max(dt, 1e-3), ax = clamp((vx - this.vx) / Math.max(dt, 1e-3), -12, 12), az = clamp((vz - this.vz) / Math.max(dt, 1e-3), -12, 12); this.vx = vx; this.vz = vz;
    const lx = m[0] * ax + m[2] * az, lz = m[6] * ax + m[8] * az, s = S.sway; s[2] += (-lx * k - w * w * s[0] - 2 * W.z * w * s[2]) * st; s[3] += (-lz * k - w * w * s[1] - 2 * W.z * w * s[3]) * st; s[0] = clamp(s[0] + s[2] * st, -.10, .10); s[1] = clamp(s[1] + s[3] * st, -.10, .10); if (!(Math.abs(s[2]) < 9)) s[2] = 0; if (!(Math.abs(s[3]) < 9)) s[3] = 0;
  }

  /** Цели памяти формы: каждая строка повёрнута и сдвинута туда, куда ткань уже ушла, — держим складки, а не место. */
  goals(m, init, dt = 0) {
    const { cloth, local, nu, nv, offs, tw0 } = this, spin = cloth.spin, free = lerp(SKIRT.lag[0], SKIRT.lag[1], smooth(0, .5, this.S.full)) * lerp(.15, 1, smooth(.4, 4, Math.abs(this.spinW))), p = cloth.p, g = cloth.goal, tw = cloth.twist, keep = lerp(SKIRT.untwist[0], SKIRT.untwist[1], smooth(0, .5, this.S.full));
    for (let r = 0; r < nv; r++) {
      const b = r * nu * 3, e = b + nu * 3; let S = 0, C = 0, mx = 0, mz = 0, lx = 0, lz = 0;
      if (!init) { for (let i = b; i < e; i += 6) { const X = p[i] - m[9], Y = p[i + 1] - m[10], Z = p[i + 2] - m[11], x = m[0] * X + m[1] * Y + m[2] * Z, z = m[6] * X + m[7] * Y + m[8] * Z, tx = local[i], tz = local[i + 2]; mx += x; mz += z; lx += tx; lz += tz; S += tz * x - tx * z; C += tx * x + tz * z; } const n = nu / 2; mx /= n; mz /= n; lx /= n; lz /= n; S -= n * (lz * mx - lx * mz); C -= n * (lx * mx + lz * mz); let a = Math.atan2(S, C); if (!(a === a)) a = 0; const near = r ? tw[r - 1] : 0; a += Math.round((near - a) / TAU) * TAU; tw[r] += clamp(a - tw[r], -1, 1) * .7; }   // угол разворачиваем от строки выше: закрутка больше половины оборота не путается
      else { tw[r] = 0; offs[r * 2] = offs[r * 2 + 1] = 0; }
      { const f = r / (nv - 1), lim = free * f, ex = tw[r] > lim ? tw[r] - lim : tw[r] < -lim ? tw[r] + lim : 0, rate = dt > 0 ? clamp((tw[r] - tw0[r]) / dt, -12, 12) : 0; tw0[r] = tw[r]; spin[r] = -SKIRT.lagK * clamp(ex, -1.5, 1.5) - (ex ? SKIRT.lagD * rate : 0); }
      const ga = tw[r] * keep, c = Math.cos(ga), s = Math.sin(ga), f = r / (nv - 1), ox = init ? 0 : (mx - (lx * c + lz * s)) * .72 * f, oz = init ? 0 : (mz - (lz * c - lx * s)) * .72 * f;
      for (let i = b; i < e; i += 3) { const x = local[i] * c + local[i + 2] * s + ox, y = local[i + 1], z = local[i + 2] * c - local[i] * s + oz; g[i] = m[0] * x + m[3] * y + m[6] * z + m[9]; const wy = m[1] * x + m[4] * y + m[7] * z + m[10]; g[i + 1] = wy < CLOTH.floorY ? CLOTH.floorY : wy; g[i + 2] = m[2] * x + m[5] * y + m[8] * z + m[11]; }
    }
  }
  /** Разлёт подола 0..1 — для звука, камеры и правил твирла. */
  measure(m) { const { cloth, nu, nv } = this, p = cloth.p; let R = 0; for (let c = 0; c < nu; c += 3) { const i = ((nv - 1) * nu + c) * 3; R += Math.hypot(p[i] - m[9], p[i + 2] - m[11]); } R /= nu / 3; this.flare = clamp((R - this.rHem * 1.04) / Math.max(.05, this.rMax - this.rHem)); }
}
