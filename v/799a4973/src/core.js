/* ЯДРО */
import { FAMILIES, FABRICS, TRIMS, DECOR, CLIENTS, SCENES, WISHES, ORDERS, ITEM_MOODS, THREADS } from './data.js';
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
  mood: {
    // Дерзость, роскошь, тепло. В сотых за полный ход ручки от 0 до 1.
    base: [16, -10, 4],
    cut: { len: [-10, 36, 44], full: [-35, 42, 4], flareAt: [32, 6, 0],
      neckDepth: [40, 0, -14], sleeve: [-36, 2, 66], puff: [-31, 16, 12], drop: [54, 0, -16],
      tiers: [-24, 44, 3], over: [0, 35, 10] }, // Даже простая накидка поверх парчи даёт хотя бы 25 сотых.
    neck: { heart: -5, vee: 18, round: -14, boat: 2 }, // Форма выреза двигает дерзость.
    tint: 4,                     // Максимальная поправка за выбранный цвет украшения.
    arrow: 22,                   // Вклад в сотых, при котором стрелка лотка самая сильная.
    near: .12,                   // В этом зазоре до золотой зоны даём половину.
  },
  thread: { same: .08, contrast: .38, bonus: .15 }, // Расстояние цветов в OKLab и премия за контраст.
  motif: { radius: 2.5, bonus: .12 }, // Метка лифа попала в центр мотива, расстояние в см.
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
  hand: { cut: [.60, .95], seam: [.45, .93] }, // От небрежной работы до ровной по шкале каждого шага.
  words: [.30, .85],             // Пороги «почти» и «ровно» на общей шкале качества.
  weights: { wish: .5, cut: .25, seam: .25 }, // Доля каждой части в сердечках.
  stars: [.55, .85],             // Для совместимости с карточками первой версии.
  tips: 12, hardTip: 3, wowBonus: 6, // Чаевые за руки, надбавка за трудную ткань и премия за сочетание.
  freeCoins: 60,                 // Потолок за сердце в мастерской. До финала — ставка последнего заказа.
  show: {
    every: 4,                   // Через сколько новых платьев снова открывается подиум.
    first: { fee: 115, bonus: 40 }, // Первый гонорар покрывает дорогую отделку, не заменяя заказы.
    later: { fee: 170, bonus: 60 }, // После восьмого платья действует полная ставка.
    fit: .6,                    // Остальные 40% — яркость образа.
    wow: [.33, .8],             // От гладкой однотонной ткани до выразительного сочетания.
    // В каждой строке по слову с каждой оси. После пары показов меняем оси у клиенток.
    themes: [
      ['tender', 'modest', 'cozy'], ['daring', 'lavish', 'summery'],
      ['tender', 'lavish', 'cozy'], ['daring', 'modest', 'summery'],
      ['daring', 'lavish', 'cozy'], ['tender', 'modest', 'summery'],
      ['daring', 'modest', 'cozy'], ['tender', 'lavish', 'summery'],
    ],
  },
};
export const SAVE_KEY = CFG.saveKey;
const items = new Map([...FABRICS, ...TRIMS, ...DECOR].map(item => [item.id, item]));
const threads = new Map(THREADS.map(t => [t.id, t]));
const initial = [...items.values()].filter(item => item.price === 0).map(item => item.id);
const places = SCENES.filter(s => s.id !== 'atelier');
// Второе письмо можно выбрать несколько раз подряд. Учитываем только полученные подарки.
const guaranteed = save => [...initial, ...ORDERS.filter(o => save.done.includes(o.id)).flatMap(o => o.opens)];
const pending = save => ORDERS.filter(o => !save.done.includes(o.id));

// В v1 до писем в сейве оставался только id свободного заказа. Его пожелания зависели
// от того, какие ткани и жемчуг уже выдали. Это старый порядок рулонов для такого черновика.
const legacyRolls = [
  ['satin_rose', 'cotton_meadow', 'chiffon_blush', 'satin_ivory', 'brocade_gold'],
  ['cotton_dots'], [], ['velvet_wine'], ['satin_emerald'], ['satin_midnight'],
  ['chiffon_sky'], ['sequin_night'], ['sequin_champagne'],
];
const oldFabrics = n => legacyRolls.slice(0, n + 1).flat().map(id => items.get(id));
// Младшие 32 бита — сид. 0 — старый заказ, 1 и 2 — письма, 3 — заказ к показу.
const seedRange = 0x100000000;
const freeId = (save, slot) => 'free-' + (slot * seedRange + save.seed);

export function newDress(seed = 1) {
  const { fabric } = CFG;
  return { v: 1, seed: seed >>> 0, shape: { ...CFG.shape },
    fabric: { bodice: fabric, skirt: fabric, sleeve: fabric, over: fabric },
    thread: null, trims: [], decor: [], craft: { cut: 0, seam: 0 } };
}

// done хранит только линию. Счётчик всех сдач не зависит от сида и вместимости альбома.
export function newSave(seed = 1) {
  return { v: 1, seed: seed >>> 0, done: [], count: 0, shows: 0, lastShow: 0,
    draft: null, opened: [...initial], coins: 0, album: [],
    settings: { sound: true, music: true, haptic: true }, unlockAll: false };
}

export function count(save) {
  return save.count;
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
const lineKeys = ['cutLine', 'seamLine'];
function validLine(line) {
  if (!Array.isArray(line) || line.length !== 32) return false;
  for (const x of line) if (!Number.isInteger(x) || Math.abs(x) > 9) return false;
  return true;
}

// Снимок по белому списку полей. Геометрия, временные поля и фотографии не попадают в сейв.
function snapshot(d) {
  const shape = {}, fabric = {};
  for (const key of shapeKeys) shape[key] = d.shape[key];
  for (const key of parts) fabric[key] = d.fabric[key];
  const craft = { cut: d.craft.cut, seam: d.craft.seam };
  for (const k of lineKeys) if (validLine(d.craft[k])) craft[k] = d.craft[k].slice();
  return { v: d.v, seed: d.seed, shape, fabric, thread: d.thread ?? null,
    ...(d.motif ? { motif: [...d.motif] } : {}),
    trims: d.trims.map(({ id, kind, path, t0, t1, color }) => ({ id, kind, path, t0, t1, color: color ?? null })),
    decor: d.decor.map(({ id, kind, part, u, v, scale, rot, color }) => ({ id, kind, part, u, v, scale, rot, color: color ?? null })),
    craft };
}

function validDress(d) {
  if (d?.v !== 1 || !isSeed(d.seed) || !inUnit(d.craft?.cut) || !inUnit(d.craft?.seam)) return false;
  if (Object.hasOwn(d, 'thread') && d.thread !== null && !threads.has(d.thread)) return false;
  if (Object.hasOwn(d, 'motif') && (!Array.isArray(d.motif) || d.motif.length !== 2 ||
      !Number.isSafeInteger(d.motif[0]) || !Number.isSafeInteger(d.motif[1]))) return false;
  for (const k of lineKeys) if (Object.hasOwn(d.craft, k) && !validLine(d.craft[k])) return false;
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
        !uint(s.coins) ||
        !Array.isArray(s.opened) || !s.opened.every(id => items.has(id)) || !Array.isArray(s.album) ||
        typeof s.unlockAll !== 'boolean' || !Object.keys(fresh.settings).every(k => typeof s.settings?.[k] === 'boolean')) return fresh;
    const album = s.album.slice(-CFG.albumLimit);
    if (!album.every(validCard) || new Set(album.map(a => a.id)).size !== album.length) return fresh;
    let done, total;
    if (Object.hasOwn(s, 'order')) {
      if (Object.hasOwn(s, 'done') || !uint(s.order) || s.order < 1 || s.order > ORDERS.length + 1) return fresh;
      done = ORDERS.slice(0, s.order - 1).map(o => o.id);
      // Прежняя игра начинала с seed=1. Только при переполненном альбоме он нужен для старых сдач.
      total = Math.max(done.length, s.album.length, album.length === CFG.albumLimit ? s.seed - 1 : 0);
    } else {
      if (!Array.isArray(s.done) || !s.done.every(id => orderIds.has(id)) || new Set(s.done).size !== s.done.length ||
          !uint(s.count) || s.count < Math.max(s.done.length, album.length)) return fresh;
      done = [...s.done];
      total = s.count;
    }
    // До появления подиума этих полей не было. При четырёх сдачах приглашение уже сегодня.
    const { shows = 0, lastShow = 0 } = s;
    if (!uint(shows) || !uint(lastShow) || lastShow > total) return fresh;
    if (!shows && lastShow !== 0) return fresh;
    if (lastShow < shows * CFG.show.every) return fresh;
    const progress = { seed: s.seed, done, count: total, shows, lastShow };
    const draft = s.draft;
    if (draft !== null && (!uint(draft?.step) || draft.step >= CFG.steps.length ||
        !draftOrder({ ...progress, album, draft }) || !validDress(draft.dress))) return fresh;
    const { sound, music, haptic } = s.settings;
    return { v: 1, ...progress, coins: s.coins, unlockAll: s.unlockAll,
      draft: draft && { order: draft.order, step: draft.step, dress: snapshot(draft.dress) },
      opened: [...new Set([...s.opened, ...guaranteed(progress)])], settings: { sound, music, haptic },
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
  return pending(save)[0] ?? null;
}

export function letters(save) {
  const pair = pending(save).slice(0, 2);
  if (pair.length === 2) return pair;
  if (pair.length) return [pair[0], freeOrder(save)];
  const [first, second] = showTargets(save);
  const a = makeFree(save, null, { target: first });
  return [a, makeFree(save, a, { target: second })];
}

export function setDraft(save, order, step, dress) {
  return { ...save, draft: { order: order.id, step, dress: snapshot(dress) } };
}

export function draftOrder(save) {
  const id = save.draft?.order;
  if (!id) return null;
  if (id === freeId(save, 0)) return makeFree(save, null, { legacy: true });
  if (id === freeId(save, 1)) {
    // Черновик был начат до первого показа. Оставляем его исходное случайное пожелание.
    const left = pending(save);
    return makeFree(save, left.length === 1 ? left[0] : null);
  }
  if (id === freeId(save, 3)) {
    const o = freeOrder(save);
    return o.id === id ? o : null;
  }
  if (id === freeId(save, 2) && !nextOrder(save)) return letters(save)[1];
  return ORDERS.find(o => o.id === id) || null;
}

export function finish(save, order, dress, res = evaluate(dress, order)) {
  const { id, n, client, scene } = order;
  // Повторная сдача той же карточки не даёт денег. Явный повтор через setDraft допустим.
  if (save.draft) {
    if (save.draft.order !== id) return save;
  } else {
    // Мастерскую можно открыть с титула, когда оба письма ещё сюжетные.
    const workshop = !n && pending(save).length > 1;
    if (workshop ? id !== freeOrder(save).id : !letters(save).some(o => o.id === id)) return save;
  }
  const entry = card(id + '-' + save.seed, id, client, scene, dress, res);
  const done = n && !save.done.includes(id) ? [...save.done, id] : save.done;
  return { ...save, seed: (save.seed + 1) >>> 0, done, count: count(save) + 1,
    draft: null, coins: save.coins + res.coins, opened: [...new Set([...save.opened, ...order.opens])],
    album: [...save.album, entry].slice(-CFG.albumLimit) };
}

// Все выдаваемые сочетания можно сшить из начальных тканей. Покупка не меняет письмо.
const swatches = initial.map(id => items.get(id)).filter(item => item?.family);
const materialWishes = new Set(['airy', 'shine', 'dark', 'light', 'red', 'blue', 'gold']);
const alternatives = [['short', 'floor', 'train'], ['full', 'slim'], ['open', 'sleeves']];

function matchingFabric(wishes, fabrics) {
  const needs = wishes.filter(w => materialWishes.has(w));
  return fabrics.find(f => needs.every(w => f.hue === w || f.tags.includes(w)));
}

export function freeOrder(save) {
  const left = pending(save);
  const other = left.length === 1 ? left[0] : null;
  const target = showTargets(save).find(e => !other?.wishes.includes(e.wish));
  return makeFree(save, other, { target });
}

function makeFree(save, other, { legacy = false, target } = {}) {
  const second = other?.n === 0;
  // В прогнозе следующего утра может быть id свободного или уже сданного заказа.
  // Ставку повышают только разные заказы линии.
  const completed = ORDERS.length - pending(save).length;
  const fabrics = legacy ? oldFabrics(completed) : swatches;
  const rand = mulberry32(second ? save.seed ^ 0x9e3779b9 : save.seed);
  const pick = a => a[Math.floor(rand() * a.length)];
  const draw = a => a.splice(Math.floor(rand() * a.length), 1)[0];
  const client = target && target.client !== other?.client ? target.client : pick(CLIENTS.filter(x => x.id !== other?.client)).id;
  const scene = pick(places.filter(x => x.id !== other?.scene)).id;
  const wishes = [];
  const allowed = w => !other?.wishes.includes(w) && !(legacy && w === 'pearls' && completed < 3);
  const coins = Math.min(CFG.freeCoins, ORDERS[Math.max(0, completed - 1)].coins);
  const slot = legacy ? 0 : second ? 2 : target ? 3 : 1;
  const order = { n: 0, id: freeId(save, slot), client, scene, wishes, coins, opens: [],
    line: { ru: 'Удиви меня!', en: 'Surprise me!' } };
  // Перебор без повторов. Если характер задан показом, меняем второе пожелание,
  // затем первое. Обычным письмам оставляем прежнюю последовательность бросков.
  const options = Object.keys(WISHES).filter(w => !WISHES[w].axis && allowed(w) && matchingFabric([w], fabrics));
  while (options.length) {
    const a = wishes[0] = draw(options);
    const rest = options.filter(b => !alternatives.some(g => g.includes(a) && g.includes(b)) && matchingFabric([a, b], fabrics));
    while (rest.length) {
      wishes[1] = draw(rest);
      const choices = target ? [target.wish] : Object.keys(styles).filter(allowed);
      while (choices.length) {
        wishes[2] = draw(choices);
        if (wishes[2] === 'cozy' && wishes.includes('airy')) continue;
        if (evaluate(sampleDress(order), order).wish === 1) return order;
      }
    }
  }
  throw new Error('Для ' + order.id + ' нет подходящего характера');
}

// Образы витрины. У каждого есть все нужные детали до сдачи, без похода в магазин.
const samples = {
  roses:    ['chiffon_blush', { len: .56, full: .66, sleeve: .3, puff: .68, tiers: 1 }],
  tea:      ['satin_rose', { len: .25, full: .5, neck: 'round', neckDepth: .35, sleeve: .55, puff: .6, flareAt: 0, tiers: 3 }],
  premiere: ['velvet_wine', { len: .97, full: .84, neck: 'vee', sleeve: .33, puff: .68, flareAt: .62, over: 1, tiers: 2 }],
  moon:     ['satin_rose', { len: .8, full: .72, flareAt: .12, neckDepth: .5, sleeve: .44, puff: .68, drop: .8, tiers: 2, over: 1 }],
  box:      ['velvet_wine', { len: .8, full: .2, neck: 'boat', sleeve: .57, flareAt: .84 }],
  lanterns: ['satin_midnight', { len: .96, full: .46, neck: 'vee', neckDepth: .94, sleeve: 0, puff: 0, flareAt: .96, tiers: 2, over: 1 }],
  snow:     ['satin_ivory', { len: .83, full: .64, flareAt: .45, sleeve: .96, puff: .58, neck: 'boat', neckDepth: .5 }],
  crown:    ['brocade_gold', { len: .96, full: .7, flareAt: .39, sleeve: .33, neckDepth: .22, puff: .25, tiers: 2, over: 1 }],
};

// Начинаем со стиля, затем уточняем силуэт и отделку по остальным двум ярлыкам.
const styles = {
  tender:  { neck: 'round', neckDepth: .24, full: .85, puff: .85, sleeve: .55 },
  daring:  { neck: 'vee', neckDepth: .78, full: .12, flareAt: .82, sleeve: 0, puff: 0 },
  modest:  { neck: 'boat', len: .72, full: .64, sleeve: .44, tiers: 1 },
  lavish:  { len: .97, full: .86, sleeve: .48, puff: .82, tiers: 3, over: 1 },
  summery: { len: .25, sleeve: 0, neckDepth: .75, drop: .66, puff: 0 },
  cozy:    { len: .9, sleeve: .98, neckDepth: .23, puff: .8, over: 1 },
};

// Только на титуле можно примерить дорогую отделку. Игровой образец обходится подарками.
export function sampleDress(order, { showcase = false } = {}) {
  const id = order.id;
  const seed = order.n ? 1 + order.n * 101 : Number(id.slice(5));
  const rolls = !order.n && seed < seedRange ? oldFabrics(ORDERS.length) : swatches;
  const [fabric, shape] = order.n ? samples[id] : [matchingFabric(order.wishes, rolls).id, {}];
  const d = newDress(seed);
  Object.assign(d.shape, shape);
  for (const key of Object.keys(d.fabric)) d.fabric[key] = fabric;
  const trim = (kind, path, color) => d.trims.push({ id: 'look-t' + d.trims.length, kind, path, t0: 0, t1: 1, color: color ?? items.get(kind).color });
  const pin = (kind, u, v, color, scale = 1, rot = 0) => d.decor.push({ id: 'look-d' + d.decor.length, kind, part: 'bodice', u, v, scale, rot, color });
  if (!order.n) {
    const has = w => order.wishes.includes(w);
    Object.assign(d.shape, styles[order.wishes.find(w => WISHES[w].axis)]);
    if (has('tender') && !has('lace')) trim('lace_scallop', 'hem');
    if (has('lavish')) {
      trim('lace_scallop', 'neck');
      trim('ribbon_satin', 'waist', '#ffe4be');
    }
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
    d.fabric.bodice = d.fabric.sleeve = 'satin_ivory';
    trim('ribbon_satin', 'waist', '#9c2135');
    trim('lace_scallop', 'over', '#ffe7c0');
    trim('lace_scallop', 'hem');
    pin('gem_drop', 0, .23, '#a61830');
  } else if (id === 'moon') {
    d.fabric.bodice = d.fabric.sleeve = 'velvet_wine';
    if (showcase) d.fabric.over = 'velvet_wine';
    trim('pearls', 'neck');
    trim(showcase ? 'garland_pearl' : 'lace_scallop', 'over', '#ffe7da');
    trim('lace_scallop', 'tier1', '#ffe7da');
    trim(showcase ? 'applique_rose' : 'lace_scallop', 'hem', '#ffe7da');
    pin('bow_silk', .095, .79, '#ec90ac', 1.04, -.12);
    pin('gem_drop', 0, .18, '#ffe4be');
  } else if (id === 'box') {
    trim('pearls', 'neck');
    trim('pearls', 'waist');
    pin('gem_drop', 0, .16, '#ebbb73');
  } else if (id === 'lanterns') {
    trim(showcase ? 'lace_flora' : 'lace_scallop', 'hem', '#d2eaff');
    trim(showcase ? 'garland_pearl' : 'pearls', 'tier1', '#f3f5ff');
    trim(showcase ? 'applique_rose' : 'lace_scallop', 'over', '#bfd8ff');
    trim('pearls', 'neck');
    pin('gem_drop', 0, .16, '#bfd8ff');
    pin(showcase ? 'bow_long' : 'bow_silk', .5, .92, '#334579');
  } else if (id === 'snow') {
    d.fabric.sleeve = 'chiffon_blush';
    trim('lace_scallop', 'hem');
    trim('lace_scallop', 'neck');
    pin('rose_silk', .9, .3, '#92b8ea');
  } else if (id === 'crown') {
    d.fabric.sleeve = 'satin_ivory';
    if (showcase) d.fabric.over = 'satin_ivory';
    trim('pearls', 'neck');
    trim(showcase ? 'applique_rose' : 'lace_scallop', 'over', '#ffe9b8');
    trim(showcase ? 'garland_pearl' : 'pearls', 'tier1', '#ffd67e');
    trim(showcase ? 'lace_flora' : 'lace_scallop', 'hem', '#fff4cf');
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
  return { L, a, b: B, C: Math.hypot(a, B), h: (Math.atan2(B, a) * 180 / Math.PI + 360) % 360 };
}
const colors = new Map([...items.values(), ...THREADS].filter(x => x.color).map(x => [x.color, oklch(x.color)]));

// Нитка в тон не участвует. С ростом контраста заметнее и аккуратность, и неровности.
function stitching(dress, base) {
  const thread = threads.get(dress.thread);
  if (!thread) return 0;
  const t = colors.get(thread.color), { same, contrast, bonus } = CFG.thread;
  const distance = Math.hypot(t.L - base.L, t.a - base.a, t.b - base.b);
  const visible = clamp((distance - same) / (contrast - same));
  return bonus * visible * (2 * handsGrade('seam', dress.craft.seam).q - 1);
}

// Родственные и дополнительные тона. У почти серого цветовой угол ненадёжен.
function harmony(a, b) {
  const { neutral, near, opposite } = CFG.palette;
  const angle = Math.abs(a.h - b.h), dh = Math.min(angle, 360 - angle);
  const tones = Math.max(1 - dh / near, 1 - (180 - dh) / opposite, 0);
  const tint = clamp(Math.min(a.C, b.C) / neutral);
  const contrast = clamp(Math.abs(a.L - b.L) / CFG.palette.contrast);
  return .8 * (1 - tint + tint * tones) + .2 * contrast;
}

function addRun(runs, path, start, width) {
  const a = start - Math.floor(start), end = a + width;
  if (!runs.has(path)) runs.set(path, []);
  const row = runs.get(path);
  row.push([a, Math.min(end, 1)]);
  if (end > 1) row.push([0, end - 1]);
}

// Доля конкретного пути без двойного счёта наложенных лент и с разрезом на шве t = 0.
function coverage(runs) {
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

// Характер в сотых долях. Нуль каждой ручки — середина диапазона.
const controls = Object.entries(CFG.mood.cut);
function shapeMood(s) {
  const m = [...CFG.mood.base];
  m[0] += CFG.mood.neck[s.neck];
  for (const [key, values] of controls) {
    const v = (key === 'tiers' ? s.tiers / 3 : s[key]) - .5;
    for (let i = 0; i < 3; i++) m[i] += v * values[i];
  }
  return m;
}

const axisIndex = { bold: 0, rich: 1, warm: 2 };
// Стрелки в лотке сравнивают предметы до выбора цвета или длины ленты.
export function lean(id, axis) {
  const n = ITEM_MOODS[id]?.[axisIndex[axis]] ?? 0;
  return clamp(n / CFG.mood.arrow, -1, 1);
}

export function mood(dress) {
  return traits(dress).mood;
}

export function traits(dress) {
  const { shape: s, fabric, decor, trims } = dress;
  const tags = {}, hue = {}, runs = new Map(), floral = new Map();
  const share = skirtShare(s), skirt = items.get(fabric.skirt), bodice = items.get(fabric.bodice);
  const main = share >= .5 ? skirt : bodice, base = colors.get(main.color);
  const sleeves = hasSleeve(s);
  const sleeveArea = sleeves ? CFG.area.sleeve * s.sleeve : 0;
  const areaSum = 1 + sleeveArea + CFG.area.over * s.over;
  const m = shapeMood(s);
  let balance = 0, weight = 0, texture = 0, density = 0, flowers = 0;

  function add(item, score, area, color = item.color, amount = area / areaSum) {
    const profile = ITEM_MOODS[item.id];
    for (let i = 0; i < 3; i++) m[i] += profile[i] * amount;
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
      // Тёмная или насыщенно-красная отделка смелее, светлая нежнее.
      m[0] += CFG.mood.tint * amount * clamp((.65 - c.L + c.a) * 2, -1, 1);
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
  if (sleeves) add(items.get(fabric.sleeve), .5, sleeveArea);
  if (s.over) add(items.get(fabric.over), .5, CFG.area.over);
  for (const d of decor) {
    const item = items.get(d.kind);
    if (!item || (d.part === 'over' && !s.over) || (!sleeves && (d.part === 'sleeveL' || d.part === 'sleeveR'))) continue;
    const size = d.scale ?? 1;
    add(item, .5, CFG.area.pin * size, item.tint ? d.color : item.color, clamp(size, 0, 1.5));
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
    add(item, .5, CFG.area.trim * width, t.color ?? item.color, width);
    density += width;
    if (item.tags.includes('lace')) addRun(runs, path, Math.min(from, to), width);
    if (item.tags.includes('flowers')) addRun(floral, path, Math.min(from, to), width);
  }
  const lace = coverage(runs);
  if (flowers >= CFG.flowers || coverage(floral) >= CFG.lace - 1e-12) tags.flowers = 1;
  if (tags.bow) tags.bow = 1;
  if (tags.pearls) tags.pearls = 1;
  tags.lace = lace >= CFG.lace - 1e-12 ? 1 : lace > 0 ? .5 : 0;

  const p = CFG.palette;
  const color = weight > 0 ? balance / weight : p.mono;
  const ornaments = clamp(density / p.min) * clamp((p.max - density) / (p.max - p.ideal));
  // Тригонометрия в браузере и Node различается в последних битах. Округляем до начисления.
  const style = color * p.color + texture * p.fabric + ornaments * p.decor;
  const motif = bodice.map && dress.motif && Math.hypot(...dress.motif) <= CFG.motif.radius ? CFG.motif.bonus : 0;
  const wow = Math.round(clamp(style + stitching(dress, base) + motif) * 1e6) / 1e6;
  const axis = x => Math.round(clamp(x, -100, 100)) / 100 || 0;
  return { tags, hue, lace, flowers, skirtShare: share, wow, mood: { bold: axis(m[0]), rich: axis(m[1]), warm: axis(m[2]) } };
}

function grade(id, shape, t) {
  if (id === 'open') return shape.sleeve <= CFG.bare || shape.drop >= CFG.drop ? 1 : shape.sleeve < CFG.strap ? .5 : 0;
  if (Object.hasOwn(CFG.cuts, id)) {
    const [key, full, half] = CFG.cuts[id], v = shape[key];
    return full > half ? (v >= full ? 1 : v >= half ? .5 : 0) : (v <= full ? 1 : v <= half ? .5 : 0);
  }
  return Object.hasOwn(WISHES, id) ? Math.max(t.tags[id] || 0, t.hue[id] || 0) : 0;
}

// .594 даёт q = .2999999999999999. Убираем только машинную погрешность у порога.
const atBoundary = (x, edge) => Math.abs(x - edge) <= 4 * Number.EPSILON ? edge : x;

// На ходе, в реплике клиентки и на итоговой карточке слово означает одно и то же.
export function handsGrade(kind, acc) {
  const [lo, hi] = CFG.hand[kind];
  const [almost, even] = CFG.words;
  const q = atBoundary(atBoundary(clamp((acc - lo) / (hi - lo)), almost), even);
  const word = q >= even ? 2 : q >= almost ? 1 : 0;
  return { q, word };
}

// У примерочной и заказа одна и та же золотая зона, включая допуск на полбалла.
function fitMood(m, wish) {
  const at = m[wish.axis], [lo, hi] = wish.zone;
  const gap = Math.max(lo - at, at - hi);
  return { got: gap <= 0 ? 1 : gap <= CFG.mood.near + 1e-12 ? .5 : 0, at };
}

export function fits(dress, wish) {
  return fitMood(mood(dress), WISHES[wish]);
}

export function evaluate(dress, order) {
  const t = traits(dress);
  const wishes = order.wishes.map(id => {
    const wish = WISHES[id];
    if (!wish?.axis) return { id, got: grade(id, dress.shape, t) };
    return { id, ...fitMood(t.mood, wish) };
  });
  const wish = wishes.reduce((s, w) => s + w.got, 0) / (wishes.length || 1);
  const cut = handsGrade('cut', dress.craft.cut), seam = handsGrade('seam', dress.craft.seam);
  const w = CFG.weights;
  const score = w.wish * wish + w.cut * cut.q + w.seam * seam.q;
  const total = atBoundary(score, Math.round(12 * score) / 12); // Границы округления между половинами сердца.
  const hearts = Math.round(6 * total) / 2;
  const craft = (clamp(dress.craft.cut) + clamp(dress.craft.seam)) / 2;
  const stars = craft >= CFG.stars[1] ? 3 : craft >= CFG.stars[0] ? 2 : 1;
  const wow = t.wow;
  // Рельеф лифа и бок юбки — два шва под иглой. Сложность определяет тот же модуль, что и ход иглы.
  const hard = part => FEEL?.hand?.[items.get(dress.fabric[part]).family]?.hard ?? 0;
  const difficulty = seam.word === 2 ? hard('bodice') * (1 - t.skirtShare) + hard('skirt') * t.skirtShare : 0;
  const coins = Math.round(order.coins * hearts + CFG.tips * craft + CFG.hardTip * difficulty + CFG.wowBonus * wow);
  return { wishes, wish, cut, seam, total, hearts, craft, stars, wow, coins };
}

// Любая сдача приближает показ. Если приглашение ждали несколько дней, отсчёт
// следующих четырёх платьев начинается в день состоявшегося показа.
export function show(save) {
  const { every, themes } = CFG.show;
  const { shows = 0, lastShow = 0 } = save, theme = themes[shows % themes.length];
  const left = Math.max(0, every - (count(save) - lastShow));
  const shift = Math.floor(shows / 2);
  const exits = CLIENTS.map(({ id }, i) => ({ client: id, wish: theme[(i + shift) % theme.length] }));
  return { n: shows + 1, left, exits };
}

// До показа самые старые карточки могут выбыть. В оставшемся альбоме ищем
// разные платья для трёх выходов, начиная с наименьшего выбора.
function showTargets(save) {
  const { exits, left } = show(save);
  if (!left) return [];
  const album = save.album.slice(left - CFG.albumLimit).map(a => mood(a.dress));
  const slots = exits.map(exit => ({
    exit, options: album.filter(m => fitMood(m, WISHES[exit.wish]).got === 1),
  })).sort((a, b) => a.options.length - b.options.length);
  const taken = new Map();
  function assign(slot, seen) {
    for (const card of slot.options) {
      if (seen.has(card)) continue;
      seen.add(card);
      // Занятую карточку можно отдать, если предыдущему выходу найдётся замена.
      if (!taken.has(card) || assign(taken.get(card), seen)) {
        taken.set(card, slot);
        return true;
      }
    }
    return false;
  }
  const missing = slots.filter(slot => !assign(slot, new Set()));
  return missing.map(slot => slot.exit);
}

// Примерочная может вернуть как платья самих карточек, так и их копии.
function albumCard(album, dress) {
  const match = album.find(a => a.dress === dress);
  if (match || !validDress(dress)) return match;
  const key = JSON.stringify(snapshot(dress));
  return album.find(a => a.dress.seed === dress.seed && JSON.stringify(snapshot(a.dress)) === key);
}

export function finishShow(save, dresses) {
  const { n, left, exits } = show(save);
  const skip = { save, got: exits.map(() => 0), total: 0, coins: 0, opened: [] };
  if (left || !Array.isArray(dresses) || dresses.length !== exits.length) return skip;
  const cards = exits.map((_, i) => albumCard(save.album, dresses[i]));
  if (cards.includes(undefined) || new Set(cards).size !== cards.length) return skip;

  const cfg = CFG.show, [lo, hi] = cfg.wow;
  const looks = cards.map(a => traits(a.dress));
  const got = exits.map(({ wish }, i) => fitMood(looks[i].mood, WISHES[wish]).got);
  const total = looks.reduce((sum, t, i) =>
    sum + cfg.fit * got[i] + (1 - cfg.fit) * clamp((t.wow - lo) / (hi - lo)), 0) / looks.length;
  const { fee, bonus } = n === 1 ? cfg.first : cfg.later;
  const coins = fee + Math.round(bonus * total);
  const have = unlocked(save);
  const gift = n === 1 && FABRICS.filter(f => !have.has(f.id) && !ORDERS.some(o => o.opens.includes(f.id)))
    .sort((a, b) => b.price - a.price)[0];
  const opened = gift ? [gift.id] : [];
  const next = { ...save, shows: n, lastShow: count(save), coins: save.coins + coins, opened: [...save.opened, ...opened] };
  return { save: next, got, total, coins, opened };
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
export const { FEEL, cutNew, cutStep, sewNew, sewStep, handsBot, handTrace } = craft;
/* КОНЕЦ ЯДРА */
