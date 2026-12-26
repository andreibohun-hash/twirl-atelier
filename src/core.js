/* ЯДРО */
import { FAMILIES, FABRICS, TRIMS, DECOR, CLIENTS, SCENES, WISHES, ORDERS } from './data.js';
import { clamp, mulberry32 } from './util.js';
import { hasSleeve } from './garment-form.js'; // Общая с выкройкой проверка видимости без геометрии и рендера.

export const CFG = {
  saveKey: 'twirl-atelier.v1',   // Хранилище читает и пишет main.js.
  albumLimit: 24,                // Свежие карточки в конце, снимки хранятся отдельно.
  steps: ['fabric', 'shape', 'cut', 'sew', 'decor', 'reveal'], // Порядок шагов.
  shape: { neck: 'heart', neckDepth: .45, sleeve: .15, puff: .3, drop: 0,
    len: .6, full: .52, flareAt: .1, tiers: 0, over: 0 }, // Первая примерка.
  fabric: 'satin_rose',          // При старте все детали из одного рулона.
  cuts: { // Полное и частичное попадание, включая границы.
    short: ['len', .3, .42], floor: ['len', .8, .68], train: ['len', .95, .88],
    full: ['full', .7, .5], slim: ['full', .25, .4], sleeves: ['sleeve', .5, .28],
  },
  bare: .05, strap: .28, drop: .6, // Открытые плечи, бретель, спущенное плечо.
  flowers: 2, lace: .5,          // Число цветов и непрерывная или суммарная доля одного пути.
  area: {
    bodice: .38, neck: .06,     // Относительная высота лифа и поправка на вырез.
    mini: .31, length: .72,     // Длина мини и прибавка при вытягивании до шлейфа.
    flare: .85, tail: .65,      // Пышность и уменьшение площади у «русалки».
    sleeve: .22, over: .28,     // Веса дополнительных тканей в палитре.
    pin: .045, trim: .08,       // Веса одного украшения и полной ленты.
    accent: .12,                // Минимальная площадь для полного контраста фактур.
  },
  palette: {
    neutral: .05, contrast: .35, // Порог цветности и заметная разница светлоты OKLCH.
    dark: .44, light: .82,       // Светлота тонированной отделки.
    hues: [['red', 5, 39], ['gold', 64, 111], ['blue', 210, 285]], // Диапазоны тона в градусах.
    near: 95, opposite: 60,     // Спад бонуса при удалении от своего и дополнительного тона.
    mono: .75, texture: .55,    // Оценка однотонного и заметная разница жёсткости тканей.
    min: 2, ideal: 5, max: 11,  // Украшения и полные ленты: оптимум 2–5, перегруз с 11.
    color: .44, fabric: .22, decor: .34, // Веса трёх составляющих wow.
  },
  stars: [.55, .85],             // За вторую и третью звезду.
  tips: 12, wowBonus: 6,         // Максимальные чаевые и премия за сочетание.
  freeCoins: 40,                 // Потолок за сердце в мастерской. До финала — ставка последнего заказа.
};
export const SAVE_KEY = CFG.saveKey;
const items = new Map([...FABRICS, ...TRIMS, ...DECOR].map(item => [item.id, item]));
const initial = [...items.values()].filter(item => item.price === 0).map(item => item.id);
const places = SCENES.filter(s => s.id !== 'atelier');
// Гарантированный набор к началу заказа, включая мастерскую после финала.
const stock = [initial];
for (const o of ORDERS) stock.push([...stock.at(-1), ...o.opens]);
const guaranteed = save => stock[save.order - 1];

export function newDress(seed = 1) {
  const { fabric } = CFG;
  return { v: 1, seed: seed >>> 0, shape: { ...CFG.shape },
    fabric: { bodice: fabric, skirt: fabric, sleeve: fabric, over: fabric },
    trims: [], decor: [], craft: { cut: 0, seam: 0 } };
}

// order — номер следующего сюжетного заказа с 1. В черновике и карточке order — id.
// seed меняется один раз при сдаче. Его же достаточно для восстановления свободного заказа.
export function newSave(seed = 1) {
  return { v: 1, seed: seed >>> 0, order: 1, draft: null, opened: [...initial], coins: 0, album: [],
    settings: { sound: true, music: true, haptic: true }, unlockAll: false };
}

const inUnit = x => Number.isFinite(x) && x >= 0 && x <= 1;
const uint = x => Number.isSafeInteger(x) && x >= 0;
const isSeed = x => uint(x) && x <= 0xffffffff;
const isId = x => uint(x) || (typeof x === 'string' && /^[\w.-]{1,96}$/.test(x));
const isColor = x => x == null || (uint(x) && x <= 0xffffff) ||
  (typeof x === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(x));
const parts = ['bodice', 'skirt', 'sleeve', 'over'];
const shapeKeys = Object.keys(CFG.shape);
const orderIds = new Set(ORDERS.map(o => o.id));

// Снимок по белому списку полей. Геометрия, временные поля и фотографии не попадают в сейв.
function snapshot(d) {
  const shape = {}, fabric = {};
  for (const key of shapeKeys) shape[key] = d.shape[key];
  for (const key of parts) fabric[key] = d.fabric[key];
  return { v: d.v, seed: d.seed, shape, fabric,
    trims: d.trims.map(({ id, kind, path, t0, t1, color }) => ({ id, kind, path, t0, t1, color: color ?? null })),
    decor: d.decor.map(({ id, kind, part, u, v, scale, rot, color }) => ({ id, kind, part, u, v, scale, rot, color: color ?? null })),
    craft: { cut: d.craft.cut, seam: d.craft.seam } };
}

function validDress(d) {
  if (d?.v !== 1 || !isSeed(d.seed) || !inUnit(d.craft?.cut) || !inUnit(d.craft?.seam)) return false;
  const s = d.shape;
  if (!s || !['heart', 'vee', 'round', 'boat'].includes(s.neck) || ![0, 1].includes(s.over) ||
      ![0, 1, 2, 3].includes(s.tiers) || !shapeKeys.every(k => k === 'neck' || k === 'tiers' || inUnit(s[k]))) return false;
  if (!parts.every(k => items.get(d.fabric?.[k])?.family)) return false;
  const valid = x => isId(x?.id) && isColor(x.color);
  const distinct = list => new Set(list.map(x => x.id)).size === list.length;
  return Array.isArray(d.trims) && d.trims.every(t => valid(t) && TRIMS.some(x => x.id === t.kind) &&
      typeof t.path === 'string' && /^(neck|waist|hem|cuff[LR]|center|over|tier[1-3])$/.test(t.path) &&
      Number.isFinite(t.t0) && Number.isFinite(t.t1)) && distinct(d.trims) &&
    Array.isArray(d.decor) && d.decor.every(p => valid(p) && DECOR.some(x => x.id === p.kind) &&
      ['bodice', 'skirt', 'sleeveL', 'sleeveR', 'over'].includes(p.part) && inUnit(p.u) && inUnit(p.v) &&
      Number.isFinite(p.scale) && p.scale > 0 && Number.isFinite(p.rot)) && distinct(d.decor);
}

function validCard(a) {
  return isId(a?.id) && typeof a.order === 'string' && (orderIds.has(a.order) || /^free-\d+$/.test(a.order)) &&
    CLIENTS.some(x => x.id === a.client) && places.some(x => x.id === a.scene) &&
    Number.isFinite(a.hearts) && uint(a.hearts * 2) && a.hearts <= 3 && [1, 2, 3].includes(a.stars) &&
    inUnit(a.wow) && uint(a.coins) && validDress(a.dress);
}

function card(id, order, client, scene, dress, { hearts, stars, wow, coins }) {
  return { id, order, client, scene, dress: snapshot(dress), hearts, stars, wow, coins };
}

export function migrate(raw) {
  try {
    const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const fresh = newSave();
    // Старый скаффолд на том же ключе. Прогресс головоломки к платьям не относится.
    if (s && Object.keys(s).sort().join() === 'best,level,muted,unlockAll' && uint(s.level) &&
        typeof s.muted === 'boolean' && typeof s.unlockAll === 'boolean' && s.best && typeof s.best === 'object' && !Array.isArray(s.best)) {
      fresh.settings.sound = fresh.settings.music = !s.muted;
      fresh.unlockAll = s.unlockAll;
      return fresh;
    }
    if (s?.v !== 1 || (s.game != null && s.game !== 'twirl-atelier') || !isSeed(s.seed) ||
        !uint(s.order) || s.order < 1 || s.order > ORDERS.length + 1 || !uint(s.coins) ||
        !Array.isArray(s.opened) || !s.opened.every(id => items.has(id)) || !Array.isArray(s.album) ||
        typeof s.unlockAll !== 'boolean' || !Object.keys(fresh.settings).every(k => typeof s.settings?.[k] === 'boolean')) return fresh;
    const album = s.album.slice(-CFG.albumLimit);
    if (!album.every(validCard) || new Set(album.map(a => a.id)).size !== album.length) return fresh;
    const draft = s.draft;
    if (draft !== null && (!uint(draft?.step) || draft.step >= CFG.steps.length || !draftOrder(s) || !validDress(draft.dress))) return fresh;
    const { sound, music, haptic } = s.settings;
    return { v: 1, seed: s.seed, order: s.order, coins: s.coins, unlockAll: s.unlockAll,
      draft: draft && { order: draft.order, step: draft.step, dress: snapshot(draft.dress) },
      opened: [...new Set([...s.opened, ...guaranteed(s)])], settings: { sound, music, haptic },
      album: album.map(a => card(a.id, a.order, a.client, a.scene, a.dress, a)) };
  } catch { return newSave(); }
}

export function unlocked(save) {
  return new Set(save.unlockAll ? items.keys() : [...save.opened, ...guaranteed(save)]);
}

export function buy(save, id) {
  const item = items.get(id);
  if (!item || unlocked(save).has(id) || save.coins < item.price) return { ok: false, save };
  return { ok: true, save: { ...save, coins: save.coins - item.price, opened: [...save.opened, id] } };
}

export function nextOrder(save) {
  return ORDERS[save.order - 1] ?? null;
}

export function setDraft(save, order, step, dress) {
  return { ...save, draft: { order: order.id, step, dress: snapshot(dress) } };
}

export function draftOrder(save) {
  const id = save.draft?.order;
  if (!id) return null;
  if (id === 'free-' + save.seed) return freeOrder(save);
  return ORDERS.find(o => o.id === id) || null;
}

export function finish(save, order, dress, res = evaluate(dress, order)) {
  const { id, n, client, scene } = order;
  // Повторная сдача той же карточки не даёт денег. Явный повтор через setDraft допустим.
  const expected = save.draft?.order ?? (n ? nextOrder(save)?.id : 'free-' + save.seed);
  if (id !== expected) return save;
  const entry = card(id + '-' + save.seed, id, client, scene, dress, res);
  return { ...save, seed: (save.seed + 1) >>> 0, order: n === save.order ? n + 1 : save.order,
    draft: null, coins: save.coins + res.coins, opened: [...new Set([...save.opened, ...order.opens])],
    album: [...save.album, entry].slice(-CFG.albumLimit) };
}

// Ткани в порядке бесплатного открытия. Покупка в середине заказа не меняет его пожеланий.
const swatches = stock.at(-1).map(id => items.get(id)).filter(item => item?.family);
const materialWishes = new Set(['airy', 'shine', 'dark', 'light', 'red', 'blue', 'gold']);
const alternatives = [['short', 'floor', 'train'], ['full', 'slim'], ['open', 'sleeves']];

function matchingFabric(wishes, fabrics) {
  const needs = wishes.filter(w => materialWishes.has(w));
  return fabrics.find(f => needs.every(w => f.hue === w || f.tags.includes(w)));
}

export function freeOrder(save) {
  const rand = mulberry32(save.seed);
  const pick = a => a[Math.floor(rand() * a.length)];
  const client = pick(CLIENTS).id, scene = pick(places).id;
  const count = rand() < .5 ? 2 : 3, wishes = [];
  const available = new Set(guaranteed(save));
  const fabrics = swatches.filter(f => available.has(f.id));
  const options = Object.keys(WISHES).filter(w => w !== 'pearls' || available.has('pearls'));
  // Без повторных бросков. На каждом шаге оставляем только совместимые варианты.
  while (wishes.length < count) {
    const choices = options.filter(w => !wishes.includes(w) &&
      !alternatives.some(group => group.includes(w) && wishes.some(x => group.includes(x))) &&
      matchingFabric([...wishes, w], fabrics));
    wishes.push(pick(choices));
  }
  const coins = Math.min(CFG.freeCoins, ORDERS[Math.max(0, save.order - 2)].coins);
  return { n: 0, id: 'free-' + save.seed, client, scene, wishes, coins, opens: [],
    line: { ru: 'Удиви меня!', en: 'Surprise me!' } };
}

// Образы витрины. У каждого есть все нужные детали до сдачи, без похода в магазин.
const samples = {
  roses:    ['chiffon_blush', { len: .56, full: .66, sleeve: .3, puff: .68, tiers: 1 }],
  tea:      ['cotton_dots', { len: .26, full: .62, neck: 'round', sleeve: .28, puff: .76 }],
  premiere: ['cotton_dots', { len: .89, full: .38, neck: 'vee', sleeve: 0, flareAt: .62 }],
  moon:     ['satin_rose', { len: .8, full: .72, flareAt: .12, neckDepth: .5, sleeve: .44, puff: .68, drop: .8, tiers: 2, over: 1 }],
  box:      ['velvet_wine', { len: .74, full: .16, neck: 'boat', sleeve: .57, flareAt: .84 }],
  lanterns: ['satin_midnight', { len: .96, full: .52, sleeve: 0, flareAt: .15, tiers: 2, over: 1 }],
  snow:     ['satin_ivory', { len: .83, full: .64, sleeve: .96, puff: .58, neck: 'round' }],
  crown:    ['brocade_gold', { len: .96, full: .7, flareAt: .52, sleeve: .33, neckDepth: .22, puff: .5, tiers: 2, over: 1 }],
};

// Только на титуле можно примерить дорогую отделку. Игровой образец обходится подарками.
export function sampleDress(order, { showcase = false } = {}) {
  const id = order.id;
  const [fabric, shape] = order.n ? samples[id] : [matchingFabric(order.wishes, swatches).id, {}];
  const d = newDress(order.n ? 1 + order.n * 101 : Number(id.slice(5)));
  Object.assign(d.shape, shape);
  for (const key of Object.keys(d.fabric)) d.fabric[key] = fabric;
  const trim = (kind, path, color) => d.trims.push({ id: 'look-t' + d.trims.length, kind, path, t0: 0, t1: 1, color: color ?? items.get(kind).color });
  const pin = (kind, u, v, color, scale = 1, rot = 0) => d.decor.push({ id: 'look-d' + d.decor.length, kind, part: 'bodice', u, v, scale, rot, color });
  if (!order.n) {
    const has = w => order.wishes.includes(w);
    if (has('short')) d.shape.len = .26;
    if (has('floor')) d.shape.len = .85;
    if (has('train')) d.shape.len = 1;
    if (has('full')) d.shape.full = .82;
    if (has('slim')) d.shape.full = .16;
    if (has('open')) d.shape.sleeve = 0;
    if (has('sleeves')) d.shape.sleeve = .55;
    if (has('lace')) trim('lace_scallop', 'hem');
    if (has('pearls')) trim('pearls', 'neck');
    if (has('bow')) pin('bow_silk', .11, .9, '#ffe4be');
    if (has('flowers')) {
      pin('rose_silk', .9, .8, '#d4567d');
      pin('rose_silk', .95, .88, '#ffdccf', .78);
    }
  } else if (id === 'roses') {
    d.fabric.bodice = 'cotton_meadow';
    trim('lace_scallop', 'hem');
    pin('rose_silk', .89, .78, '#ca4760');
    pin('rose_silk', .94, .88, '#ffdccf', .78);
  } else if (id === 'tea') {
    trim('ribbon_satin', 'waist', '#fff3d4');
    pin('bow_silk', 0, .94, '#fff3d4', 1.12);
  } else if (id === 'premiere') {
    d.fabric.bodice = 'satin_ivory';
    trim('ribbon_satin', 'waist', '#9c2135');
    pin('gem_drop', 0, .23, '#a61830');
  } else if (id === 'moon') {
    d.fabric.bodice = d.fabric.over = d.fabric.sleeve = 'velvet_wine';
    trim('pearls', 'neck');
    trim(showcase ? 'garland_pearl' : 'lace_scallop', 'over', '#ffe7da');
    trim('lace_scallop', 'tier1', '#ffe7da');
    trim(showcase ? 'applique_rose' : 'lace_scallop', 'hem', '#ffe7da');
    pin('bow_silk', .12, .91, '#a11e45', 1.2, -.2);
    pin('gem_drop', 0, .18, '#ffe4be');
  } else if (id === 'box') {
    trim('pearls', 'neck');
    trim('pearls', 'waist');
    pin('gem_drop', 0, .16, '#ebbb73');
  } else if (id === 'lanterns') {
    trim(showcase ? 'applique_rose' : 'lace_flora', 'hem', '#d2eaff');
    trim(showcase ? 'garland_pearl' : 'pearls', 'tier1', '#f3f5ff');
    trim('lace_scallop', 'over', '#bfd8ff');
    trim('pearls', 'waist');
    pin('gem_drop', 0, .16, '#bfd8ff');
    pin('bow_long', .5, .92, '#334579');
  } else if (id === 'snow') {
    d.fabric.sleeve = 'chiffon_sky';
    trim('lace_flora', 'hem');
    trim('lace_scallop', 'neck');
    pin('butterfly', .9, .3, '#92b8ea');
  } else if (id === 'crown') {
    d.fabric.over = d.fabric.sleeve = 'satin_ivory';
    trim('pearls', 'neck');
    trim(showcase ? 'garland_pearl' : 'pearls', 'over', '#ffe9b8');
    trim('pearls', 'tier1', '#ffd67e');
    trim(showcase ? 'applique_rose' : 'lace_flora', 'hem', '#fff4cf');
    pin('gem_drop', 0, .2, '#4e72ba');
  }
  d.craft = { cut: .96, seam: .94 };
  return d;
}

// sRGB → линейный RGB → OKLab → OKLCH. Угол в градусах, светлота от 0 до 1.
function linear(byte) {
  const x = byte / 255;
  return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
}

function oklch(color) {
  if (typeof color === 'string') {
    const hex = color.slice(1);
    color = parseInt(hex.length === 3 ? hex.replace(/./g, c => c + c) : hex, 16);
  }
  const r = linear((color >> 16) & 255), g = linear((color >> 8) & 255), b = linear(color & 255);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const L = .2104542553 * l + .793617785 * m - .0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  const B = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return { L, C: Math.hypot(a, B), h: (Math.atan2(B, a) * 180 / Math.PI + 360) % 360 };
}
const colors = new Map([...items.values()].filter(x => x.color).map(x => [x.color, oklch(x.color)]));

// Родственные и дополнительные тона. У почти серого цветовой угол ненадёжен.
function harmony(a, b) {
  const { neutral, near, opposite } = CFG.palette;
  const angle = Math.abs(a.h - b.h), dh = Math.min(angle, 360 - angle);
  const tones = Math.max(1 - dh / near, 1 - (180 - dh) / opposite, 0);
  const tint = clamp(Math.min(a.C, b.C) / neutral);
  const contrast = clamp(Math.abs(a.L - b.L) / CFG.palette.contrast);
  return .8 * (1 - tint + tint * tones) + .2 * contrast;
}

// Доля конкретного пути без двойного счёта наложенных лент и с разрезом на шве t = 0.
function laceCoverage(runs) {
  let best = 0;
  for (const intervals of runs.values()) {
    intervals.sort((a, b) => a[0] - b[0]);
    let end = 0, sum = 0;
    for (const [a, b] of intervals) {
      sum += Math.max(0, b - Math.max(a, end));
      end = Math.max(end, b);
    }
    best = Math.max(best, sum);
  }
  return clamp(best);
}

// Относительная видимая площадь, без зависимости от сетки, камеры и позы клиентки.
function skirtShare(s) {
  const a = CFG.area;
  const bodice = a.bodice - a.neck * s.neckDepth;
  const skirt = (a.mini + a.length * s.len) * (1 + a.flare * s.full * (1 - a.tail * s.flareAt));
  return skirt / (bodice + skirt);
}

export function traits(dress) {
  const { shape: s, fabric, decor, trims } = dress;
  const tags = {}, hue = {}, runs = new Map();
  const share = skirtShare(s), skirt = items.get(fabric.skirt), bodice = items.get(fabric.bodice);
  const main = share >= .5 ? skirt : bodice, base = colors.get(main.color);
  let balance = 0, weight = 0, texture = 0, density = 0, flowers = 0;

  function add(item, score, area, color = item.color) {
    for (const tag of item.tags) tags[tag] = Math.max(tags[tag] || 0, score);
    if (item.hue) hue[item.hue] = Math.max(hue[item.hue] || 0, score);
    if (item.family && item.family !== main.family) {
      const shine = main.tags.includes('shine') !== item.tags.includes('shine');
      const bend = Math.abs(FAMILIES[main.family].bend - FAMILIES[item.family].bend);
      texture = Math.max(texture, (shine ? 1 : clamp(bend / CFG.palette.texture)) * clamp(area / CFG.area.accent));
    }
    if (color == null) return;
    const c = colors.get(color) || oklch(color);
    // Ткань оценивается по словарю художника. Отдельно окрашенная отделка даёт только половину.
    if (!item.family) {
      const p = CFG.palette;
      if (c.L <= p.dark) tags.dark = Math.max(tags.dark || 0, .5);
      if (c.L >= p.light) tags.light = Math.max(tags.light || 0, .5);
      if (c.C >= p.neutral) {
        for (const [id, lo, hi] of p.hues) {
          if (c.h >= lo && c.h <= hi) hue[id] = Math.max(hue[id] || 0, .5);
        }
      }
    }
    if (item !== main) {
      balance += harmony(base, c) * area;
      weight += area;
    }
  }

  add(skirt, share >= .5 ? 1 : .5, share);
  add(bodice, share < .5 ? 1 : .5, 1 - share);
  const sleeves = hasSleeve(s);
  if (sleeves) add(items.get(fabric.sleeve), .5, CFG.area.sleeve * s.sleeve);
  if (s.over) add(items.get(fabric.over), .5, CFG.area.over);
  for (const d of decor) {
    const item = items.get(d.kind);
    if (!item || (d.part === 'over' && !s.over) || (!sleeves && (d.part === 'sleeveL' || d.part === 'sleeveR'))) continue;
    const size = d.scale ?? 1;
    add(item, .5, CFG.area.pin * size, item.tint ? d.color : item.color);
    density += size;
    if (item.tags.includes('flowers')) flowers++;
  }
  for (const t of trims) {
    const item = items.get(t.kind), path = t.path;
    if (!item || (path === 'over' && !s.over) || (!sleeves && (path === 'cuffL' || path === 'cuffR')) ||
        (path.startsWith('tier') && Number(path.slice(4)) >= s.tiers)) continue; // Край последнего яруса — hem.
    // У распашного края и середины лифа есть концы. На кольце жест может уйти за t = 1.
    const open = path === 'center' || path === 'over';
    const from = open ? clamp(t.t0) : t.t0, to = open ? clamp(t.t1) : t.t1;
    const width = clamp(Math.abs(to - from));
    if (!width) continue;
    add(item, .5, CFG.area.trim * width, t.color ?? item.color);
    density += width;
    if (item.tags.includes('lace')) {
      const start = Math.min(from, to), a = start - Math.floor(start), end = a + width;
      if (!runs.has(path)) runs.set(path, []);
      const row = runs.get(path);
      row.push([a, Math.min(end, 1)]);
      if (end > 1) row.push([0, end - 1]);
    }
  }
  const lace = laceCoverage(runs);
  if (flowers >= CFG.flowers) tags.flowers = 1;
  if (tags.bow) tags.bow = 1;
  if (tags.pearls) tags.pearls = 1;
  tags.lace = lace >= CFG.lace - 1e-12 ? 1 : lace > 0 ? .5 : 0;

  const p = CFG.palette;
  const color = weight > 0 ? balance / weight : p.mono;
  const ornaments = clamp(density / p.min) * clamp((p.max - density) / (p.max - p.ideal));
  // Тригонометрия в браузере и Node различается в последних битах. Округляем до начисления.
  const wow = Math.round(clamp(color * p.color + texture * p.fabric + ornaments * p.decor) * 1e6) / 1e6;
  return { tags, hue, lace, flowers, skirtShare: share, wow };
}

function grade(id, shape, t) {
  if (id === 'open') return shape.sleeve <= CFG.bare || shape.drop >= CFG.drop ? 1 : shape.sleeve < CFG.strap ? .5 : 0;
  if (Object.hasOwn(CFG.cuts, id)) {
    const [key, full, half] = CFG.cuts[id], v = shape[key];
    return full > half ? (v >= full ? 1 : v >= half ? .5 : 0) : (v <= full ? 1 : v <= half ? .5 : 0);
  }
  return Object.hasOwn(WISHES, id) ? Math.max(t.tags[id] || 0, t.hue[id] || 0) : 0;
}

export function evaluate(dress, order) {
  const t = traits(dress);
  const wishes = order.wishes.map(id => ({ id, got: grade(id, dress.shape, t) }));
  const hearts = Math.round(6 * wishes.reduce((s, w) => s + w.got, 0) / (wishes.length || 1)) / 2;
  const craft = (clamp(dress.craft.cut) + clamp(dress.craft.seam)) / 2;
  const stars = craft >= CFG.stars[1] ? 3 : craft >= CFG.stars[0] ? 2 : 1;
  const wow = t.wow;
  const coins = Math.round(order.coins * hearts + CFG.tips * craft + CFG.wowBonus * wow);
  return { wishes, hearts, craft, stars, wow, coins };
}

// При параллельной разработке аудит допускает только отсутствие самого craft.js.
// Любая ошибка внутри него (включая пропавшую зависимость) должна остановить проверку.
let craft;
try {
  craft = await import('./craft.js');
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || error.url !== new URL('./craft.js', import.meta.url).href) throw error;
  craft = {};
}
export const { FEEL, cutNew, cutStep, sewNew, sewStep, handsBot } = craft;
/* КОНЕЦ ЯДРА */
