// garment.js — платье на живой фигуре: собирает лиф, рукава, юбку на физике, ярусы, распашной слой, отделку и декор в один объект.
// Форма меняется под пальцем плавно и без пересборки топологии; ткань и сшивание приходят волной. Платье живёт в мировых координатах.
import * as THREE from 'three';
import { FABRICS, byId } from './data.js';
import { clamp, lerp, smooth, damp, ease, mulberry32, log } from './util.js';
import { SHAPE0, SNAPS, FORM, hemOf, lenOf, neckHeight, shoulderOf, sleeveSpan, snapTo, overAt } from './garment-form.js';
import { cutPatterns, cutSeams } from './garment-cut.js';
import { Body } from './garment-body.js';
import { Surface } from './garment-surface.js';
import { Skirt, SKIRT } from './garment-skirt.js';
import { Tier, TIER, Frill, FRILL, shadeUnder, shadeFrill } from './garment-tier.js';
import { TOP, Bodice, Strap, Sleeve, neckWeights } from './garment-bodice.js';
import { LAY, makeTrim, Decor } from './garment-trim.js';
import { PIPE, Piping, Petticoat, rowRun, colRun } from './garment-pipe.js';

export const LOOK = {
  follow: 18,                    // форма догоняет палец: во сколько раз за секунду (0,15–0,25 с на весь ход)
  pinned: { hug: .0075, slack: 1.05, crease: .0046, loose: .006 }, sewn: { hug: FORM.hug.sewn, slack: 1, crease: .0020, loose: .001 },   // сколотое сидит свободнее и мятое
  gores: 6, seamAt: [12, 36, 60, 84, 108, 132], overSeam: [16, 32, 48, 64, 80],   // клинья юбки и столбцы, где идут швы; то же у распашной
  settle: 46,                    // шагов физики без рисования после новой формы: платье не падает на глазах
  occ: { reach: 4, depth: .052 },   // соседство и глубина складки для затенения
  wave: { soft: .055, glow: 1 }, // край бегущей ткани
  pins: 46,
  close: 1050,                   // точек экрана на метр: ближе — полная сетка, дальше — вдвое реже по высоте
  pause: .35,                    // с: пауза пальца, после которой накопленный ход щелчка сбрасывается
  neckStep: .050,                // доля высоты экрана на перелистывание выреза
  rim: .80,                      // у распашной v до этого числа — полотнище, дальше — оборки по его краю: так место на оборке помещается в (u, v) детали
};
const PARTS = ['bodice', 'skirt', 'sleeve', 'over'], NUM = ['neckDepth', 'sleeve', 'puff', 'drop', 'len', 'full', 'flareAt'];
const DEF = { v: 1, seed: 1, shape: SHAPE0, fabric: { bodice: 'satin_rose', skirt: 'satin_rose', sleeve: 'satin_rose', over: 'satin_rose' }, trims: [], decor: [], craft: { cut: 0, seam: 0 } };
const V = () => new THREE.Vector3(), clone = (o) => JSON.parse(JSON.stringify(o)), ms = () => performance.now(), partOf = (k) => (k.startsWith('sleeve') ? 'sleeve' : k);

export function createGarment({ stage, M, heroine }) {
  const group = new THREE.Group(); group.name = 'garment'; if (stage && stage.root) stage.root.add(group);
  let hero = heroine, body = new Body(heroine), dress = clone(DEF), state = 'none', nid = 1, pinnedK = 0, fitK = 1, needWarm = true, now = 0;
  // показанная форма догоняет заданную: числа плавно, вырез — весами видов
  const D = { ...clone(SHAPE0), w: [1, 0, 0, 0] }, dirty = { top: true, sleeve: true, skirt: true, over: true, tier: true, cover: true };

  // ───────────── детали ─────────────
  const bodice = new Bodice(body), strapL = new Strap(body, 1), strapR = new Strap(body, -1), sleeveL = new Sleeve(body, 'L'), sleeveR = new Sleeve(body, 'R');
  const skirt = new Skirt(body), over = new Skirt(body, { over: true }); over.base = skirt; over.support = skirt.sup;
  skirt.surf = new Surface({ nu: skirt.nu, nv: skirt.nv, su: 2, sv: 2, seams: LOOK.seamAt }); over.surf = new Surface({ nu: over.nu, nv: over.nv, su: 2, sv: 2, closed: false, seams: LOOK.overSeam }); over.cloth.under = { cloth: skirt.cloth, u: new Float32Array(over.nu * over.nv), v: new Float32Array(over.nu * over.nv), gaps: new Float32Array(over.nu * over.nv).fill(SKIRT.gap) };
  const tiers = [0, 1, 2].map((i) => new Tier(skirt, i)), frills = FRILL.layers.map((_, i) => new Frill(over, skirt, i));
  const piece = {}, add = (key, part, surf, order) => { const m = new THREE.Mesh(surf.geo), g = new THREE.Mesh(surf.geo); surf.ver = 0; for (const x of [m, g]) { x.frustumCulled = false; x.castShadow = x.receiveShadow = true; x.onBeforeRender = (r, sc, cam) => surf.use(!cam.isPerspectiveCamera || cam.name === 'mirror' ? 2 : stage && cam === stage.camera ? surf.near : 0); x.onBeforeShadow = () => surf.use(2); x.name = 'garment:' + key; group.add(x); } m.renderOrder = order + .5; g.renderOrder = order; g.visible = false; piece[key] = { key, part, surf, mesh: m, ghost: g, on: true }; };
  add('skirt', 'skirt', skirt.surf, 1); tiers.forEach((t, i) => add('tier' + (i + 1), 'skirt', t.surf, 2 + (3 - i) * .1)); frills.forEach((f, i) => add('frill' + (i + 1), 'over', f.surf, 3.9 - i * .1)); add('over', 'over', over.surf, 4); add('bodice', 'bodice', bodice.surf, 3); add('strapL', 'bodice', strapL.surf, 3); add('strapR', 'bodice', strapR.surf, 3); add('sleeveL', 'sleeve', sleeveL.surf, 3.2); add('sleeveR', 'sleeve', sleeveR.surf, 3.2);
  // за шов платье получает кант и бейку, а пышная юбка — кружево из-под подола
  const pipes = { bodice: new Piping(M, 'pipe'), skirt: new Piping(M, 'bind'), over: new Piping(M, 'bind-over') }, petti = new Petticoat(skirt, M); for (const k in pipes) group.add(pipes[k].mesh); group.add(petti.mesh);
  { const S = bodice.surf, a = 2 * S.sv, b = (bodice.nv - 2) * S.sv; pipes.bodice.lay([rowRun(S, a, { r: PIPE.neck }), rowRun(S, b, { r: PIPE.waist }), ...TOP.seams.map((c) => colRun(S, c, a, b, { r: PIPE.seam }))]); pipes.over.lay(frills.map((f) => rowRun(f.surf, f.surf.mv - 1, { r: PIPE.bind, flat: true }))); }
  const bindTiers = () => { const key = tiers.map((t) => +t.on).join(''); if (key === bindTiers.key) return; bindTiers.key = key; pipes.skirt.lay(tiers.filter((t) => t.on).map((t) => rowRun(t.surf, t.surf.mv - 1, { r: PIPE.bind, flat: true }))); };
  const all = Object.values(piece), pieceOn = () => { piece.strapL.on = strapL.on; piece.strapR.on = strapR.on; piece.sleeveL.on = sleeveL.on; piece.sleeveR.on = sleeveR.on; piece.over.on = overK > .001; frills.forEach((f, i) => { piece['frill' + (i + 1)].on = overK > .001; }); tiers.forEach((t, i) => { piece['tier' + (i + 1)].on = t.on; }); for (const p of all) { p.mesh.visible = p.on; p.ghost.visible = p.on && !!old[p.part]; } };
  let overK = 0;

  // ───────────── ткань ─────────────
  const cur = {}, old = {}, wave = (m, edge, dir, glow) => { const u = m && m.userData.u; if (u && u.wave) u.wave.set(edge, LOOK.wave.soft, dir, glow); };
  const makeFabric = (id) => { const m = M ? M.fabric(id) : new THREE.MeshStandardMaterial({ color: (byId(FABRICS, id) || FABRICS[0]).color, side: THREE.DoubleSide }); m.userData.fid = id; if (m.userData.u) m.userData.u.raw = pinnedK; return m; };
  const apply = (part) => { for (const p of all) if (p.part === part) { p.mesh.material = cur[part]; p.mesh.customDepthMaterial = cur[part].userData.depth || undefined; if (old[part]) { p.ghost.material = old[part]; p.ghost.customDepthMaterial = old[part].userData.depth || undefined; } } };
  const setMat = (part, id) => { if (cur[part] && cur[part].userData.fid === id) return false; cur[part] = makeFabric(id); apply(part); if (pipes[part]) pipes[part].paint(id); return true; };
  for (const p of PARTS) setMat(p, dress.fabric[p]);

  // ───────────── форма ─────────────
  const fam = (part) => (byId(FABRICS, dress.fabric[part]) || FABRICS[0]).family, st = { hug: 0, slack: 1, crease: 0, loose: 0 };
  const fitting = () => { for (const k in LOOK.sewn) st[k] = lerp(LOOK.pinned[k], LOOK.sewn[k], fitK); st.sewn = fitK; return st; };
  function follow(dt) {
    const S = dress.shape, k = dt == null ? 1 : 1 - Math.exp(-LOOK.follow * dt); let top = false, sl = false, sk = false; for (const n of NUM) { const d = S[n] - D[n]; if (d === 0) continue; D[n] = Math.abs(d) < 6e-4 ? S[n] : D[n] + d * k; if (n === 'len' || n === 'full' || n === 'flareAt') sk = true; else if (n === 'puff') sl = true; else top = sl = true; if (n === 'sleeve' || n === 'drop') sl = true; }
    const nw = neckWeights(S, W4); for (let i = 0; i < 4; i++) { const d = nw[i] - D.w[i]; if (d !== 0) { D.w[i] = Math.abs(d) < .004 ? nw[i] : D.w[i] + d * k; top = true; } } D.neck = S.neck; if (D.tiers !== S.tiers) { D.tiers = S.tiers; dirty.tier = dirty.skirt = true; } if (D.over !== S.over) { D.over = S.over; dirty.skirt = true; }
    const ow = S.over ? 1 : 0; if (overK !== ow) { overK = dt == null ? ow : Math.abs(ow - overK) < .02 ? ow : lerp(overK, ow, k * .4); wave(cur.over, overK >= 1 ? 2 : overK * 1.1, 1, overK >= 1 ? 0 : LOOK.wave.glow); }
    if (top) dirty.top = dirty.cover = true; if (sl) dirty.sleeve = dirty.cover = true; if (sk) dirty.skirt = dirty.over = dirty.tier = dirty.cover = true;
  }
  const W4 = [0, 0, 0, 0];
  function reshape() {
    const F = fitting(), seed = dress.seed || 1; formVer++;
    if (dirty.top) { dirty.top = false; bodice.shape(D, D.w, F); strapL.shape(D, bodice, F); strapR.shape(D, bodice, F); bodice.surf.ver++; }
    if (dirty.sleeve) { dirty.sleeve = false; sleeveL.shape(D, F); sleeveR.shape(D, F); sleeveL.surf.ver++; sleeveR.surf.ver++; }
    if (dirty.skirt) { dirty.skirt = false; skirt.setFamily(fam('skirt'), seed); skirt.shape(D, F.slack, F.hug); skirtUV(); skirt.surf.ver++; dirty.tier = true; }
    if (dirty.over && (D.over || overK > 0)) { dirty.over = false; over.setFamily(fam('over'), seed); over.shape(D, F.slack, F.hug); overUV(); for (const f of frills) { f.shape(D, seed); f.surf.ver++; } over.surf.ver++; dirty.tier = true; }
    if (dirty.tier) { dirty.tier = false; for (const t of tiers) { t.shape(D, seed); t.surf.ver++; } bindTiers(); petti.shape(D); const first = tiers[0].on ? tiers[0].v0 : 1; skirt.surf.showRows(0, first < 1 ? first + .05 : 1); skirt.shown = first < 1 ? first + .05 : 1; const H = skirt.cloth.th[(skirt.nv - 1) * skirt.nu], hems = tiers.filter((t) => t.on).map((t) => t.v1); shadeUnder(skirt.surf, 0, 1, H, first < 1 ? [first + .05] : []); tiers.forEach((t, i) => { if (t.on) shadeUnder(t.surf, t.v0, t.v1, H, i ? [hems[i - 1]] : []); }); if (D.over) { shadeFrill(skirt, over, frills); over.surf.dim.fill(1); } }
    if (dirty.cover) { dirty.cover = false; cover(); } pieceOn();
  }
  const COV = { top: new Float32Array(64), bottom: null, sleeve: 0 }, BARE = { top: null, bottom: null, sleeve: 0 };
  function cover() { if (hero && hero.cover) { if (state === 'none') hero.cover(BARE); else { const k = shoulderOf(D), R = (y, u) => bodice.r(y, u); for (let i = 0; i < 64; i++) COV.top[i] = neckHeight(i / 64, D.w, D.neckDepth, k, body.L, R) - .012; COV.bottom = hemOf(D.len, body.L).y; COV.sleeve = D.sleeve; hero.cover(COV); } } if (hero && hero.arms) hero.arms(state === 'none' ? 0 : smooth(.35, 1, D.full) * (1 - .6 * D.flareAt)); }

  // развёртка юбки: клинья с долевой посередине; x — метры поперёк ткани, y — метры вниз от талии
  const uvBuf = (nu, nv) => { const n = nu * nv; return { X: new Float32Array(n), Y: new Float32Array(n), gather: new Float32Array(n), edge: new Float32Array(n), layer: 1 }; }, U1 = uvBuf(skirt.nu + 1, skirt.nv), U2 = uvBuf(over.nu, over.nv); U2.layer = 2;
  function skirtUV() {
    const C = skirt.cloth, { nu, nv } = C, { X, Y, gather, edge } = U1, G = LOOK.gores, per = nu / G, a0 = LOOK.seamAt[0], ga = clamp(skirt.geo.gather - 1), H = C.th[(nv - 1) * nu]; for (let r = 0; r < nv; r++) { const w = C.girth[r] / G; for (let c = 0; c <= nu; c++) { const i = r * (nu + 1) + c, g = (c - a0 + nu) / per, f = g - Math.floor(g), y = C.th[r * nu + c % nu], e = C.th[(nv - 1) * nu + c % nu] - y; X[i] = c / nu * C.girth[r]; Y[i] = y; gather[i] = smooth(.20, 0, y) * (.22 + .78 * ga); edge[i] = Math.min(Math.min(f, 1 - f) * w, e, y + .004); } }
    skirt.surf.setUV1(skirt.us, null); U1.center = (q, r, t) => { const k = Math.floor((q.c + q.k / skirt.surf.su - a0 - (q.side < 0 ? .01 : 0)) / per) + .5, g = lerp(C.girth[r], C.girth[Math.min(nv - 1, r + 1)], t); return ((k * per + a0) / nu) * g - Math.floor(k) * .43; }; skirt.surf.paint(U1); void H;
  }
  function overUV() {
    const OG = LOOK.overSeam[0], C = over.cloth, { nu, nv } = C, { X, Y, gather, edge } = U2, ga = clamp(over.geo.gather - 1); for (let r = 0; r < nv; r++) for (let c = 0; c < nu; c++) { const i = r * nu + c, y = C.th[i], w = C.girth[r]; X[i] = c / (nu - 1) * w; Y[i] = y; gather[i] = smooth(.20, 0, y) * (.25 + .75 * ga); const f = c / OG - Math.floor(c / OG), m = Math.min(c, nu - 1 - c); edge[i] = Math.min(Math.min(m, c < OG || c > nu - 1 - OG ? m : 99, Math.min(f, 1 - f) * OG + (c < 4 || c > nu - 5 ? 99 : 0)) / (nu - 1) * w, C.th[(nv - 1) * nu + c] - y, y + .004); }
    U2.center = (q, r, t) => { const k = Math.min(LOOK.overSeam.length, Math.floor((q.c + q.k / over.surf.su - (q.side < 0 ? .01 : 0)) / OG)); return ((k + .5) * OG) / (nu - 1) * lerp(C.girth[r], C.girth[Math.min(nv - 1, r + 1)], t) - k * .43; }; over.surf.paint(U2);
    // какому месту нижней юбки соответствует каждый столбец и строка распашной
    const U = over.cloth.under, us = skirt.us, B = skirt.cloth; for (let r = 0; r < nv; r++) { let k = 0; for (let c = 0; c < nu; c++) { const i = r * nu + c, ang = overAt(SKIRT.over, c / (nu - 1), r / (nv - 1)); while (k < B.nu - 1 && us[k + 1] <= ang) k++; const n1 = k + 1 < B.nu ? us[k + 1] : 1; U.u[i] = k + clamp((ang - us[k]) / Math.max(1e-6, n1 - us[k])); U.v[i] = C.th[i] / Math.max(.05, B.th[(B.nv - 1) * B.nu + Math.min(B.nu - 1, Math.round(U.u[i]))]) * (B.nv - 1); U.gaps[i] = SKIRT.gap * smooth(0, .12, r / (nv - 1)) + .002 + skirt.crest(U.u[i], U.v[i]) + (D.tiers ? TIER.lift : 0); } }
  }

  // ───────────── пути ─────────────
  const O = V(), Q = V(), LL = {};
  const skirtLen = (u) => { const C = skirt.cloth, c = Math.round((u - Math.floor(u)) * C.nu) % C.nu; return C.th[(C.nv - 1) * C.nu + c]; }, bLen = (u) => bodice.len[Math.round((u - Math.floor(u)) * bodice.nu) % bodice.nu] || .3, cuffLen = (s) => () => Math.max(.04, s.Y[(s.nv - 2) * (s.nu + 1)]);
  const lastTier = () => { for (let i = 2; i >= 0; i--) if (tiers[i].on) return tiers[i]; return null; }, hemSurf = () => { const t = lastTier(); return t ? t.surf : skirt.surf; }, one = () => 1, nil = () => 0, yes = () => true, skirtVer = () => skirt.surf.ver + over.surf.ver + tiers[0].surf.ver + (overK > .5 ? .5 : 0);
  /** Верхняя из юбочных поверхностей в y метрах под талией: распашная, ярус или сама юбка. from — с какого яруса смотреть (−1 — с распашной). */
  function outer(t, y, out, from = -1) {
    const u = t - Math.floor(t); if (from < 0 && overK > .5) { const C = over.cloth, v = clamp(y / C.th[(C.nv - 1) * C.nu + (C.nu >> 2)]), op = overAt(SKIRT.over, 0, v); if (u > op && u < 1 - op) { over.surf.locate((u - op) / (1 - 2 * op), v, out); out.surf = over.surf; return out; } }
    const v = y / skirtLen(u); let s = skirt.surf; for (let i = Math.max(0, from); i < 3; i++) { const q = tiers[i]; if (q.on && v >= q.v0 && v <= q.v1) { s = q.surf; break; } } s.locate(u, v, out); out.surf = s; return out;
  }
  /** Линия отделки (стык с garment-trim.js): find(t, d, out) — место в d метрах от неё, + вниз, − вверх; v0 — где она на своей поверхности, below — что лежит ниже неё. */
  function row(id, kind, surf, v0, live, len, ver, below = null) {
    const L = { id, kind, v0, len, closed: true, grid: true, get live() { return live(); }, get surf() { return surf(); }, get ver() { return ver(); }, room: () => { const s = surf(); return Math.abs(v0() - (kind === 'neck' ? 1 : s.vRow[0])) * Math.min(len(0), len(.25), len(.5)); },
      find(t, d, out) { if (d > 0 && below) return below(t, d, out); const s = surf(); s.locate(t, v0() + d / len(t), out); out.surf = s; return out; }, at(t, pos, nor, tan) { L.find(t, 0, LL); LL.surf.sample(LL, pos, nor, tan); return LL; }, along(t, out) { L.find(t, 0, LL); return LL.surf.along(LL, out); } }; return L;
  }
  const lines = {
    neck: row('neck', 'neck', () => bodice.surf, nil, yes, bLen, () => bodice.surf.ver), waist: row('waist', 'waist', () => bodice.surf, one, yes, bLen, () => bodice.surf.ver + skirtVer(), (t, d, out) => outer(t, d, out)), hem: row('hem', 'hem', hemSurf, one, yes, skirtLen, skirtVer),
    cuffL: row('cuffL', 'cuff', () => sleeveL.surf, one, () => sleeveL.on, cuffLen(sleeveL), () => sleeveL.surf.ver), cuffR: row('cuffR', 'cuff', () => sleeveR.surf, one, () => sleeveR.on, cuffLen(sleeveR), () => sleeveR.surf.ver),
    // край распашной: от талии вниз по одному полотнищу, по низу и обратно к талии
    over: { id: 'over', kind: 'over', closed: false, get live() { return overK > .5; }, get surf() { return over.surf; }, get ver() { return skirtVer(); }, room: () => .5 * over.geo.H, find: (t, d, out) => frills[0].spot(t, d, out), at(t, pos, nor, tan) { frills[0].spot(t, 0, LL); LL.surf.sample(LL, pos, nor, tan); return LL; }, along(t, out) { this.at(clamp(t + .004), out); this.at(clamp(t - .004), Q); return out.sub(Q).normalize(); } },
    center: { id: 'center', kind: 'center', closed: false, live: true, get surf() { return bodice.surf; }, get ver() { return bodice.surf.ver; }, room: () => .5, find(t, d, out) { bodice.surf.locate(d / .84, clamp(t), out); out.surf = bodice.surf; return out; }, at(t, pos, nor, tan) { this.find(t, 0, LL); LL.surf.sample(LL, pos, nor, tan); return LL; }, along(t, out) { this.find(t, 0, LL); bodice.surf.sample(LL, null, null, out); return out; } },
  };
  tiers.forEach((q, i) => { lines['tier' + (i + 1)] = row('tier' + (i + 1), 'tier', () => q.surf, () => q.v1 || 1, () => q.on && q !== lastTier(), skirtLen, skirtVer, (t, d, out) => outer(t, (q.v1 || 1) * skirtLen(t) + d, out, i + 1)); });
  function at(id, t, out = {}) { const L = lines[id] || lines.waist, p = out.pos || (out.pos = V()), n = out.normal || (out.normal = V()), g = out.tangent || (out.tangent = V()); L.at(t, p, n, null); L.along(t, g); return out; }
  const lengthOf = (id) => { const L = lines[id]; let s = 0; for (let i = 0; i <= 96; i++) { L.at(i / 96, O); if (i) s += O.distanceTo(Q); Q.copy(O); } return s; };

  // ───────────── отделка и декор ─────────────
  let laced = false; const trims = new Map(), decor = new Map(), fabricOf = (path) => dress.fabric[path === 'neck' || path === 'center' ? 'bodice' : path.startsWith('cuff') ? 'sleeve' : path === 'over' ? 'over' : 'skirt'];
  function sync() {
    const seen = new Set(); for (const t of dress.trims) { if (!t.id) t.id = 't' + nid++; seen.add(t.id); let x = trims.get(t.id); if (x && x.spec.kind !== t.kind) { x.dispose(); trims.delete(t.id); x = null; } if (!x) { x = makeTrim(t, M, fabricOf); trims.set(t.id, x); group.add(x.mesh); } x.spec = t; x.dirty = true; x.paint(); } for (const [id, x] of trims) if (!seen.has(id)) { x.dispose(); trims.delete(id); }
    seen.clear(); for (const d of dress.decor) { if (!d.id) d.id = 'd' + nid++; seen.add(d.id); let x = decor.get(d.id); if (x && x.spec.kind !== d.kind) { x.dispose(); decor.delete(d.id); x = null; } if (!x) { x = new Decor(d, M); decor.set(d.id, x); group.add(x.mesh); } x.spec = d; x.dirty = true; x.paint(); } for (const [id, x] of decor) if (!seen.has(id)) { x.dispose(); decor.delete(id); }
    for (const a of [...dress.trims, ...dress.decor]) nid = Math.max(nid, (+String(a.id).slice(1) || 0) + 1); laced = dress.trims.some((t) => t.path === 'hem' && (LAY[t.kind] || {}).hang && Math.abs((t.t1 ?? 1) - (t.t0 || 0)) > .5);
  }
  const tierAt = (vv) => { let t = null; for (const x of tiers) if (x.on && vv >= x.v0 && vv <= x.v1) t = t && t.v1 > vv && t.i < x.i ? t : x; return t; };
  /** Поверхность, на которой сидит предмет: на ярусной юбке — верхний из ярусов в этом месте. */
  const surfFor = (part, vv) => { if (part === 'skirt') { const t = tierAt(vv); return t ? t.surf : skirt.surf; } return part === 'over' ? over.surf : part === 'sleeveR' ? sleeveR.surf : part.startsWith('sleeve') ? sleeveL.surf : bodice.surf; };
  /** Место на платье в dx м вбок и dy м вниз от точки (u, vv) детали; с лифа путь продолжается на юбку. out — L для sample плюс surf. */
  const around = (sk, vv) => { const o = Math.round(clamp(vv) * (sk.nv - 1)) * sk.nu; let s = 0; for (let c = 0; c < sk.nu; c += 8) s += Math.hypot(sk.local[(o + c) * 3], sk.local[(o + c) * 3 + 2]); return Math.max(.3, s / (sk.nu / 8) * 6.2832); };
  function spot(part, u, vv, dx, dy, out) {
    if (part === 'over') { const R = LOOK.rim; if (vv > R) { const q = (vv - R) / (1 - R) * 2, f = frills[q < 1 ? 0 : 1], c = Math.round(clamp(u) * (f.nu - 1)); out.surf = f.surf; return f.surf.locate(u + dx / f.len, q % 1 + (q >= 2 ? 1 : 0) + dy / Math.max(.03, f.w[c]), out); } const w = vv / R + dy / Math.max(.1, over.geo.H); out.surf = over.surf; return over.surf.locate(u + dx / Math.max(.3, around(over, w)), w, out); }
    let p = part, w = vv, g = .3; if (p === 'bodice') { const l = bLen(u), q = vv + dy / l; if (q > 1) { p = 'skirt'; w = (q - 1) * l / skirtLen(u); } else { w = q; g = bodice.X[Math.round(clamp(q) * (bodice.nv - 2)) * (bodice.nu + 1) + bodice.nu] || .8; } } else if (p.startsWith('sleeve')) { const sl = p === 'sleeveR' ? sleeveR : sleeveL, n1 = sl.nu + 1; w = vv + dy / Math.max(.05, sl.Y[(sl.nv - 2) * n1]); g = sl.X[(sl.nv >> 1) * n1 + sl.nu] || .3; } else w = vv + dy / skirtLen(u);
    if (p === 'skirt') g = around(skirt, w); out.surf = surfFor(p, clamp(w)); return out.surf.locate(u + dx / g, w, out);
  }
  let formVer = 0;
  const partLive = (part) => (part === 'over' ? overK > .5 : part.startsWith('sleeve') ? sleeveL.on : true);

  // ───────────── булавки ─────────────
  const pins = makePins(LOOK.pins); pins.visible = false; group.add(pins); const PIN = []; { const r = mulberry32(11); for (let i = 0; i < LOOK.pins; i++) { if (i < 20) PIN.push({ s: () => bodice.surf, u: [.083, .25, .417, .583, .75, .917][i % 6] + (r() - .5) * .006, v: .10 + .82 * ((i / 6 | 0) + r() * .5) / 3.6, a: 1.57 + (r() - .5) * .7 }); else if (i < 34) PIN.push({ s: () => bodice.surf, u: (i - 20) / 14 + r() * .02, v: .965, a: (r() - .5) * .6 }); else PIN.push({ s: hemSurf, u: (i - 34) / 12 + r() * .03, v: .97, a: 1.57 + (r() - .5) * .5 }); } }
  const pL = {}, pX = V(), pY = V();
  function stepPins() {
    pins.visible = pinnedK > .001; if (!pins.visible) return; const a = pins.instanceMatrix.array, pt = V.p || (V.p = V()), nn = V.n || (V.n = V()), tt = V.t || (V.t = V()); PIN.forEach((q, i) => { const s = q.s(); s.locate(q.u, q.v, pL); s.sample(pL, pt, nn, tt); s.along(pL, pX); const gone = clamp((1 - pinnedK) * 1.35 - i / PIN.length * .35), k = gone <= 0 ? 1 : (1 - gone) * (1 + gone * 1.5), c = Math.cos(q.a), z = Math.sin(q.a); pX.multiplyScalar(c).addScaledVector(tt, z).addScaledVector(nn, .16).normalize(); pY.crossVectors(nn, pX).normalize(); nn.crossVectors(pX, pY); const o = i * 16, up = .0035 + gone * .10; a[o] = pX.x * k; a[o + 1] = pX.y * k; a[o + 2] = pX.z * k; a[o + 4] = pY.x * k; a[o + 5] = pY.y * k; a[o + 6] = pY.z * k; a[o + 8] = nn.x * k; a[o + 9] = nn.y * k; a[o + 10] = nn.z * k; a[o + 12] = pt.x + nn.x * up; a[o + 13] = pt.y + nn.y * up - gone * gone * .12; a[o + 14] = pt.z + nn.z * up; a[o + 15] = 1; }); pins.instanceMatrix.needsUpdate = true;
  }

  // ───────────── переходы: ткань волной, сшивание ─────────────
  const anims = []; const run = (key, dur, fn) => { for (const a of anims) if (a.key === key) a.end(); return new Promise((res) => { const a = { key, t: 0, dur: Math.max(1e-3, dur), fn, end() { if (a.over) return; a.over = true; fn(1); clearTimeout(a.safe); res(); } }; if (dur <= 0) { a.end(); return; } fn(0); a.safe = setTimeout(() => a.end(), dur * 1000 + 900); anims.push(a); }); };
  const stepAnims = (dt) => { for (let i = anims.length - 1; i >= 0; i--) { const a = anims[i]; if (!a.over) { a.t += dt; if (a.t >= a.dur) a.end(); else a.fn(a.t / a.dur); } if (a.over) anims.splice(i, 1); } };
  /** Край волны для детали: [доля пути 0..1, сторона]. Сторона +1 — ткань появляется сверху вниз. */
  function front(part, k, from) { const e = ease.inOut3(k); if (from === 'hem') return part === 'bodice' ? [1 - clamp(e * 2.2 - 1.2), -1] : part === 'sleeve' ? [clamp(e * 2.4 - 1.4), 1] : [1 - clamp(e * 1.6), -1]; if (from === 'top') return part === 'bodice' ? [clamp(e * 2.6), 1] : part === 'sleeve' ? [clamp(e * 2.2 - .15), 1] : [clamp(e * 1.55 - .55), 1]; return part === 'bodice' ? [1 - clamp(e * 1.5), -1] : part === 'sleeve' ? [clamp(e * 1.8 - .8), 1] : [clamp(e), 1]; }

  // ───────────── щелчки пальца ─────────────
  const acc = {}, mps = () => { const c = stage && stage.camera; if (!c || !c.isPerspectiveCamera) return 2.6; O.set(0, 1, 0); return 2 * c.position.distanceTo(O) * Math.tan(c.fov * Math.PI / 360); };
  const roll = (key, was, d) => { const a = acc[key] || (acc[key] = { at: -9, out: NaN }); if (now - a.at > LOOK.pause || a.out !== was) a.raw = null; a.at = now; return a; };
  const H4 = ['hem', 'side', 'neck', 'sleeve'].map((id) => ({ id, pos: V() }));

  const g = {
    group, get dress() { return dress; }, get state() { return state; }, stats: { particles: skirt.nu * skirt.nv, verts: 0, msSim: 0, msMesh: 0 }, flare: 0, rustle: 0, parts: { bodice, skirt, over, tiers, sleeveL, sleeveR, body: () => body },
    setHeroine(h) { hero = h; body = new Body(h); for (const p of [bodice, strapL, strapR, sleeveL, sleeveR]) p.body = body; sleeveL.fresh = sleeveR.fresh = true; skirt.setBody(body); over.setBody(body); for (const k in dirty) dirty[k] = true; needWarm = true; reshape(); },
    setDress(d) { const a = clone(DEF), b = clone(d || {}); dress = { ...a, ...b, shape: { ...SHAPE0, ...(b.shape || {}) }, fabric: { ...a.fabric, ...(b.fabric || {}) }, craft: { ...a.craft, ...(b.craft || {}) } }; for (const a2 of anims) a2.end(); for (const p of PARTS) { old[p] = null; setMat(p, dress.fabric[p]); wave(cur[p], 2, 1, 0); } follow(null); dirty.skirt = dirty.over = dirty.tier = dirty.top = dirty.sleeve = dirty.cover = true; skirt.fresh = over.fresh = true; needWarm = true; sync(); reshape(); },
    setShape(p) { for (const k in p) dress.shape[k] = p[k]; },
    setFabric(part, id, { dur = 1.1, from = 'waist' } = {}) {
      const list = part === 'all' ? PARTS : [part.startsWith('sleeve') ? 'sleeve' : part]; log('event', 'fabric', part + '=' + id); const go = []; for (const p of list) { const was = cur[p], change = dress.fabric[p] !== id; dress.fabric[p] = id; if (!change && was.userData.fid === id) continue; for (const a of anims) if (a.key === 'fab:' + p) a.end(); if (dur > 0) old[p] = was; setMat(p, id); go.push(p); if (p === 'skirt') dirty.skirt = true; if (p === 'over') dirty.over = true; } for (const t of trims.values()) t.paint(); pieceOn();
      return Promise.all(go.map((p) => run('fab:' + p, dur, (k) => { if (k >= 1) { wave(cur[p], 2, 1, 0); old[p] = null; pieceOn(); return; } const [e, dir] = front(p, k, from); wave(cur[p], dir > 0 ? e * 1.1 - .04 : e * 1.1 - .06, dir, LOOK.wave.glow); if (old[p]) wave(old[p], (dir > 0 ? e * 1.1 - .04 : e * 1.1 - .06) - dir * LOOK.wave.soft * .8, -dir, 0); }))).then(() => {});
    },
    setState(s, { dur = .9 } = {}) {
      const was = state; state = s; group.visible = s !== 'none'; if (was === 'none' && s !== 'none') needWarm = true; dirty.cover = true; if (s === 'none') { cover(); return Promise.resolve(); }
      const raw = (k) => { pinnedK = k; for (const p of PARTS) for (const m of [cur[p], old[p]]) if (m && m.userData.u) m.userData.u.raw = k; }, f0 = fitK, p0 = pinnedK, f1 = s === 'pinned' ? 0 : 1, p1 = s === 'pinned' ? 1 : 0; if (was === 'none') dur = 0;
      return run('state', f0 === f1 && p0 === p1 ? 0 : dur, (k) => { raw(lerp(p0, p1, k)); const f = lerp(f0, f1, ease.inOut3(k)); if (f !== fitK) { fitK = f; dirty.top = dirty.sleeve = dirty.skirt = dirty.over = true; } });
    },
    handles() { const [a, b, c, d] = H4; at('hem', 0, HO); a.pos.copy(HO.pos); surfFor('skirt', .62).locate(.25, .62, LL); surfFor('skirt', .62).sample(LL, b.pos); at('neck', 0, HO); c.pos.copy(HO.pos); if (sleeveL.on) { at('cuffL', .25, HO); d.pos.copy(HO.pos); } else { const A = body.ix.armL * 12, R = body.fit.bones.armL, m = body.M, x = R[0] + .035, y = R[1] - .01, z = R[2] + .03; d.pos.set(m[A] * x + m[A + 3] * y + m[A + 6] * z + m[A + 9], m[A + 1] * x + m[A + 4] * y + m[A + 7] * z + m[A + 10], m[A + 2] * x + m[A + 5] * y + m[A + 8] * z + m[A + 11]); } return H4; },
    drag(id, dx, dy) {
      const S = dress.shape, L = body.L, k = mps(); let snap = null; const put = (n, a, x, kind) => { const was = S[n], [v, name] = kind ? snapTo(kind, clamp(x)) : [clamp(x), null]; S[n] = a.out = v; if (name && was !== v) { snap = name; log('event', 'snap', n + ':' + name); } };
      if (id === 'hem') { const a = roll('len', S.len, dy); if (a.raw == null) a.raw = S.len >= .85 ? FORM.floorGap - (S.len - .85) / .15 * .34 : hemOf(S.len, L).y; a.raw = clamp(a.raw - dy * k, FORM.floorGap - .36, hemOf(0, L).y + .02); put('len', a, a.raw >= FORM.floorGap ? lenOf(a.raw, L) : .85 + .15 * (FORM.floorGap - a.raw) / .34, 'len'); const b = roll('full', S.full, dx); if (b.raw == null) b.raw = S.full; b.raw = clamp(b.raw + dx * k / Math.max(.25, .41 * skirt.geo.H)); put('full', b, b.raw, 'full'); }
      else if (id === 'side') { const b = roll('full', S.full, dx); if (b.raw == null) b.raw = S.full; b.raw = clamp(b.raw + dx * k / Math.max(.20, .30 * skirt.geo.H)); put('full', b, b.raw, 'full'); const f = roll('flareAt', S.flareAt, dy); if (f.raw == null) f.raw = S.flareAt; f.raw = clamp(f.raw + dy * k / .60); put('flareAt', f, f.raw < .06 ? 0 : f.raw, null); }
      else if (id === 'neck') { const a = roll('neckDepth', S.neckDepth, dy); if (a.raw == null) a.raw = S.neckDepth; a.raw = clamp(a.raw + dy * k / .13); put('neckDepth', a, a.raw, null); const n = acc.nk || (acc.nk = { x: 0, at: -9 }); if (now - n.at > LOOK.pause) n.x = 0; n.at = now; n.x += dx; if (Math.abs(n.x) > LOOK.neckStep) { const N = SNAPS.neck; S.neck = N[(N.indexOf(S.neck) + (n.x > 0 ? 1 : N.length - 1)) % N.length]; n.x = 0; snap = S.neck; log('event', 'snap', 'neck:' + S.neck); } }
      else if (id === 'sleeve') { const len = body.arms.L.len, el = len * .53, end = (x) => (x < .15 ? -.01 - (.15 - x) * .4 : sleeveSpan({ ...S, sleeve: x, drop: 0 }, len, el).b), a = roll('sleeve', S.sleeve, dy); if (a.raw == null) a.raw = end(S.sleeve); a.raw = clamp(a.raw + dy * k, end(0), end(1)); let lo = 0, hi = 1; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (end(m) < a.raw) lo = m; else hi = m; } put('sleeve', a, (lo + hi) / 2, 'sleeve'); const p = roll('puff', S.puff, dx); if (p.raw == null) p.raw = S.puff; p.raw = clamp(p.raw + dx * k / .16); put('puff', p, p.raw, null); }
      return { snap };
    },
    paths() { return Object.keys(lines).filter((id) => lines[id].live).map((id) => ({ id, length: lengthOf(id), closed: !!lines[id].closed })); }, at,
    nearestPath(ray, max = .12) { const r = ray.ray || ray; let best = null, bs = 1e9; for (const id in lines) { const L = lines[id]; if (!L.live) continue; const n = L.closed || id === 'over' ? 120 : 60; for (let i = 0; i < n; i++) { const t = i / (L.closed ? n : n - 1); L.at(t, O, Q); const d = r.distanceToPoint(O), away = Q.dot(r.direction) > .25 ? .08 : 0; if (d < max && d + away < bs) { bs = d + away; best = best || {}; best.id = id; best.t = t; best.dist = d; } } } return best; },
    pick(ray) { const r = ray.ray || ray; let best = null; for (const p of all) { if (!p.on || p.key.startsWith('strap')) continue; const h = p.surf.raycast(r.origin, r.direction, p.key === 'skirt' ? skirt.shown || 1 : 1); if (h && (!best || h.dist < best.dist)) best = { ...h, key: p.key, surf: p.surf }; } if (!best) return null; const pos = V(), normal = V(), R = LOOK.rim, k = best.key; let { v } = best; best.surf.locate(best.u, v, LL); best.surf.sample(LL, pos, normal); if (normal.dot(r.direction) > 0) normal.negate(); if (k === 'over') v *= R; else if (k.startsWith('frill')) v = R + (1 - R) * (+k[5] - 1 + clamp(v, .002, .998)) / 2; return { part: k.startsWith('tier') ? 'skirt' : k.startsWith('frill') ? 'over' : k, u: best.u, v, pos, normal }; },
    pickDecor(ray) { const r = ray.ray || ray; let id = null, near = 1e9; for (const [k, d] of decor) { if (!d.mesh.visible) continue; O.copy(d.pos); if (r.distanceToPoint(O) < Math.max(.022, d.def.size * .55 * (d.spec.scale || 1)) && O.distanceTo(r.origin) < near) { near = O.distanceTo(r.origin); id = k; } } return id; },
    addTrim(t) { const id = 't' + nid++; dress.trims.push({ t0: 0, t1: 1, color: null, ...t, id }); sync(); return id; }, setTrim(id, p) { const t = dress.trims.find((x) => x.id === id); if (!t) return; const c = p.color !== undefined && p.color !== t.color || p.kind && p.kind !== t.kind || p.path && p.path !== t.path; Object.assign(t, p, { id }); const x = trims.get(id); if (c || !x) sync(); else x.dirty = true; }, removeTrim(id) { dress.trims = dress.trims.filter((t) => t.id !== id); sync(); },
    addDecor(d) { const id = 'd' + nid++; dress.decor.push({ scale: 1, rot: 0, color: null, ...d, id }); sync(); return id; }, setDecor(id, p) { const t = dress.decor.find((x) => x.id === id); if (!t) return; const c = p.color !== undefined && p.color !== t.color || p.kind && p.kind !== t.kind; Object.assign(t, p, { id }); const x = decor.get(id); if (c || !x) sync(); else x.dirty = true; }, removeDecor(id) { dress.decor = dress.decor.filter((t) => t.id !== id); sync(); },
    patterns: () => cutPatterns(dress.shape, body.fit), seams: () => cutSeams(dress.shape, body.fit),
    wind(v3, gust = 0) { for (const c of [skirt.cloth, over.cloth]) { c.wind[0] = v3 ? v3.x : 0; c.wind[1] = v3 ? v3.y : 0; c.wind[2] = v3 ? v3.z : 0; } skirt.cloth.gust = over.cloth.gust = gust || 0; },
    /** Кадр. dt — секунды (с замедлением), t — абсолютное время. */
    step(dt, t) {
      now = t == null ? now + dt : t; stepAnims(dt); if (state === 'none') { g.flare = damp(g.flare, 0, 6, dt); g.rustle = damp(g.rustle, 0, 6, dt); return; } if (!(dt > 0)) dt = 1e-4; const h = Math.min(dt, .05), a = ms();
      body.update(); follow(h); if (dirty.top || dirty.sleeve || dirty.skirt || dirty.over || dirty.tier || dirty.cover) reshape();
      if (needWarm) { needWarm = false; skirt.fresh = over.fresh = true; for (let i = 0; i < LOOK.settle; i++) { skirt.step(1 / 60, now); if (overK > 0) over.step(1 / 60, now); skirt.settle(); } g.flare = 0; for (const x of trims.values()) x.fresh = true; for (const x of decor.values()) x.fresh = true; for (const x of [...tiers, ...frills]) x.fresh = true; sleeveL.fresh = sleeveR.fresh = true; skirt.surf.occlude(skirt.cloth.p, LOOK.occ.reach, LOOK.occ.depth, 1); if (overK > 0) over.surf.occlude(over.cloth.p, 3, LOOK.occ.depth, 1); }
      const b = ms(); skirt.step(h, now); if (overK > 0) over.step(h, now); skirt.settle(); const c = ms();
      skirt.surf.occlude(skirt.cloth.p, LOOK.occ.reach, LOOK.occ.depth); skirt.surf.update(skirt.cloth.p); for (const x of tiers) x.step(h); if (overK > 0) { over.surf.occlude(over.cloth.p, 3, LOOK.occ.depth); over.surf.update(over.cloth.p); for (const f of frills) f.step(h); }
      { const C = stage && stage.camera; if (C && C.isPerspectiveCamera) { const m = body.hip * 12, d = Math.hypot(C.position.x - body.M[m + 9], C.position.y - 1, C.position.z - body.M[m + 11]), far = stage.h * (stage.q ? stage.q.dpr : 2) / (2 * d * Math.tan(C.fov * Math.PI / 360)) < LOOK.close ? 1 : 0; for (const p of all) p.surf.near = far; } }
      const BM = body.M; bodice.step(BM); strapL.step(BM); strapR.step(BM); sleeveL.step(BM, h); sleeveR.step(BM, h);
      { const k = state === 'sewn' ? 1 - pinnedK : 0; pipes.bodice.step(true, k); pipes.skirt.step(tiers[0].on, k); pipes.over.step(overK > .5, k); petti.step(!laced, k); } for (const x of trims.values()) x.step(lines[x.spec.path], h, bodice.surf.near); for (const x of decor.values()) x.step(spot, formVer, partLive(x.spec.part), h); stepPins(); const e = ms();
      g.flare = damp(g.flare, skirt.flare, 10, h); g.rustle = damp(g.rustle, clamp((skirt.cloth.speed - .30) / 2.2), 9, h); const s = g.stats; s.msSim = lerp(s.msSim || c - b, c - b, .08); s.msMesh = lerp(s.msMesh || e - c, e - c, .08); s.msShape = b - a; s.rawSim = c - b; s.rawMesh = e - c; s.particles = skirt.nu * skirt.nv + (overK > 0 ? over.nu * over.nv : 0); s.verts = 0; for (const p of all) if (p.on) s.verts += p.surf.count;
    },
    dispose() { for (const x of trims.values()) x.dispose(); for (const x of decor.values()) x.dispose(); for (const p of all) p.surf.geo.dispose(); for (const k in pipes) pipes[k].dispose(); petti.dispose(); group.removeFromParent(); },
  };
  const HO = {}; follow(null); reshape(); group.visible = false; return g;
}

/** Булавки: иголка и цветная головка одним мешем; живут, пока платье сколото. */
function makePins(n) {
  const need = new THREE.CylinderGeometry(.00055, .00035, .030, 5, 1).rotateZ(Math.PI / 2), head = new THREE.SphereGeometry(.0034, 8, 6).translate(-.0155, 0, 0), parts = [need.toNonIndexed(), head.toNonIndexed()], pos = [], nor = [], col = []; parts.forEach((q, i) => { pos.push(...q.attributes.position.array); nor.push(...q.attributes.normal.array); for (let k = 0; k < q.attributes.position.count; k++) col.push(...(i ? [1, 1, 1] : [.78, .80, .84])); }); const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .25, metalness: .1 }), n), c = new THREE.Color(), tones = ['#ffffff', '#ff5d7a', '#ffd35c', '#5ec7e8', '#fff3e2']; for (let i = 0; i < n; i++) m.setColorAt(i, c.set(tones[i % tones.length])); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.name = 'garment:pins'; return m;
}
