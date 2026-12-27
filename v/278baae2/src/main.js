// main.js — связывает модули в игру: загрузка, экраны, порядок шагов заказа, цикл кадра, ввод, сейв, дебаг-хук.
// Правил и картинки здесь нет: правила — core.js, картинка — stage/materials/garment/heroine, шаги — steps/*.
import { file, later, hurry } from './load.js';   // первым: дальше все файлы игры идут через него
import { createStage } from './stage.js';
import { createMaterials } from './materials.js';
import { loadHeroine } from './heroine.js';
import { createGarment } from './garment.js';
import { createUI } from './ui.js';
import { createAudio, haptic } from './audio.js';
import { createFabric } from './steps/fabric.js';
import { createShape } from './steps/shape.js';
import { createCut } from './steps/cut.js';
import { createSew } from './steps/sew.js';
import { createDecor } from './steps/decor.js';
import { createReveal } from './steps/reveal.js';
import { createTwirl } from './steps/twirl.js';
import { createFitting, createShow } from './steps/show.js';
import * as core from './core.js';
import { gazette, post, showPage } from './gazette.js';
import { ORDERS, SCENES, CLIENTS, FABRICS, TRIMS, DECOR, byId } from './data.js';
import { log, T, clamp, damp } from './util.js';

const MAIN = {
  dtMax: 0.05,        // с: длиннее кадр не бывает — физика и анимация не прыгают после паузы
  watchdog: 40,       // мс: запасной тик, если requestAnimationFrame не пришёл
  refit: 800,         // мс: период сверки размера (адресная строка телефона меняет высоту без события)
  dprMax: 2,
  slow: 21,           // мс: средний кадр длиннее — понизить уровень качества
  slowFor: 2.5,       // с: столько подряд должно быть медленно
  settle: 3,          // с: после смены экрана не измерять — идёт прогрев
  autoWait: 0.7,      // с: пауза бота перед ответом на экран
  photo: [600, 800],  // px: снимок в альбом
  before: [360, 480], // px: снимок «было» у переделки: он всегда маленький
  photoKeep: 24,      // сколько снимков хранить
  titleLift: -.17,    // м: на титуле с третьей кнопкой кадр ниже — фигура выше, подол не ложится на логотип
  freeAfter: 1,       // сдано заказов — и открыта свободная мастерская
  stockWait: 6,       // с: дольше первый шаг не ждёт тканей с сети — рисунок ляжет, когда придёт
  show: true,         // показ ателье каждые четыре платья; false — письма приходят всегда
};
const SAVE_KEY = core.CFG.saveKey, PHOTO_KEY = 'twirl-atelier.photo.';
const STEPS = ['fabric', 'shape', 'cut', 'sew', 'decor', 'reveal'];
const MAKERS = { fabric: createFabric, shape: createShape, cut: createCut, sew: createSew, decor: createDecor, reveal: createReveal };
/** Платье титула, пока своего нет: образец из этого заказа (лунный бал — пышное и сияет). */
const TITLE_ORDER = 3;

const frame = document.getElementById('frame'), cv = document.getElementById('cv');
const query = new URLSearchParams(location.search), hash = new Set(location.hash.slice(1).split(/[&,]/).filter(Boolean));

// ───────────────────────────── хранилище ─────────────────────────────
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* нет хранилища */ } },
};
function readSave() { let raw = null; try { raw = JSON.parse(store.get(SAVE_KEY) || 'null'); } catch { /* битый сейв */ } return core.migrate(raw); }
function persist() { if (G.save) store.set(SAVE_KEY, JSON.stringify(G.save)); }
/** Черновик заказа — платье ровно таким, какое оно сейчас: перед уходом со страницы, сворачиванием и выходом на титул. */
function saveDraft() {
  if (!G.save?.draft || !G.stepId || !G.order || !ctx.garment) return;
  ctx.save = core.setDraft(G.save, G.order, STEPS.indexOf(G.stepId), structuredClone(ctx.garment.dress));
}
function keepPhoto(id, url) {
  if (!url) return;
  const keys = (G.save.album || []).slice(-MAIN.photoKeep).map((a) => PHOTO_KEY + a.id);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PHOTO_KEY) && !keys.includes(k)) localStorage.removeItem(k); } catch { /* нет хранилища */ }
  if (!store.set(PHOTO_KEY + id, url) && keys.length) { store.del(keys[0]); store.set(PHOTO_KEY + id, url); }
}

// ───────────────────────────── состояние ─────────────────────────────
const G = { save: null, slow: null, warp: 1, screen: 'boot', order: null, stepId: null, res: null, auto: hash.has('auto'), run: 0, ready: false, shift: 0, speed: 1, ms: 16.6 };
const ctx = {
  stage: null, M: null, core, audio: null, haptic, ui: null, garment: null, heroine: null,
  get save() { return G.save; }, set save(v) { G.save = v; persist(); },   // шаг купил ткань — записал ctx.save, сейв на диске
  /** Другая девушка в другом платье. Звать в темноте или за занавесом: ткань кроится заново. */
  async swap(client, dress) { const h = await useHeroine(client); await ctx.M.preload(wear(dress)); ctx.garment.setDress(structuredClone(dress)); ctx.garment.setState('sewn', { dur: 0 }); return h; },
  /** Замедление времени: k — скорость, dur — сколько секунд настоящего времени держать; возврат плавный. */
  slow(k, dur) { G.slow = { k, until: performance.now() / 1000 + dur }; },
};
const steps = {}, heroines = new Map();
let titleStep = null;
let step = null;                                    // шаг, который сейчас получает ввод и время
const clock = () => performance.now() / 1000 + G.shift;   // абсолютное время; drive() сдвигает его вперёд

const wait = (s) => new Promise((r) => { const end = clock() + s; waits.push({ end, r }); });
const waits = [];
function screenLog(name, info = '') { G.screen = name; G.quiet = clock() + MAIN.settle; log('screen', name, info); }

// ───────────────────────────── героини ─────────────────────────────
function fetchHeroine(id) {
  if (!heroines.has(id)) heroines.set(id, loadHeroine(id, { stage: ctx.stage }).catch((e) => { heroines.delete(id); throw e; }));
  return heroines.get(id);
}
/** Только файлы: разбирать модель посреди шага — рывок, это подождёт занавеса. */
function fetchFiles(id) { if (!heroines.has(id)) for (const f of ['fit.json', 'model.glb', 'portrait.webp']) later(() => file('heroines/' + id + '/' + f)); }
async function useHeroine(id) {
  const h = await fetchHeroine(id);
  if (ctx.heroine === h) return h;
  if (ctx.heroine) ctx.stage.root.remove(ctx.heroine.group);
  h.group.position.set(0, 0, 0); h.group.rotation.y = 0; ctx.stage.root.add(h.group); ctx.heroine = h;
  if (ctx.garment) ctx.garment.setHeroine(h);
  return h;
}

// ───────────────────────────── экраны ─────────────────────────────
/** Экран интерфейса; у бота — ответ по умолчанию через паузу. */
async function ask(name, props, botAnswer) {
  screenLog(name, props?.order?.id || '');
  const answer = ctx.ui.screen(name, props);
  if (!G.auto) return answer;
  const a = await Promise.race([answer, wait(MAIN.autoWait).then(() => botAnswer)]); ctx.ui.screen(null); return a;
}
const albumItems = () => (G.save.album || []).slice().reverse().map((a) => ({ ...a, photo: store.get(PHOTO_KEY + a.id), name: T(byId(CLIENTS, a.client)?.name) }));

async function settings(inOrder) {
  for (;;) {
    const a = await ask('settings', { save: G.save, inOrder }, 'back');
    if (a === 'unlock' || a === 'lock') { G.save.unlockAll = a === 'unlock'; persist(); log('event', 'unlockAll', G.save.unlockAll); continue; }
    if (a === 'reset') { restart(); return 'reset'; }
    persist(); return a;
  }
}
function wipe() { store.del(SAVE_KEY); try { for (const k of Object.keys(localStorage)) if (k.startsWith(PHOTO_KEY)) localStorage.removeItem(k); } catch { /* нет хранилища */ } log('event', 'reset'); }
/** Стереть всё и начать заново. Сейв в памяти гасим до перезагрузки: уходящая страница иначе запишет его обратно. */
function restart() { wipe(); G.save = null; G.ready = false; location.reload(); }

function dressForTitle() {
  const last = (G.save.album || []).filter((a) => a.dress).at(-1);
  return last ? structuredClone(last.dress) : core.sampleDress(ORDERS[TITLE_ORDER], { showcase: true });
}
/** Чьё платье на титуле, та его и носит. */
const host = () => (G.save.album || []).at(-1)?.client || 'iris';
/** Файлы, из которых сделано платье: рисунки тканей, кружево, украшения. */
const wear = (d) => [...new Set([...Object.values(d.fabric || {}), ...(d.trims || []).map((x) => x.kind), ...(d.decor || []).map((x) => x.kind)])];
const artOf = (id) => { const f = byId(FABRICS, id), t = byId(TRIMS, id); return f ? f.map && 'fabrics/' + f.map + '.webp' : t ? t.art && 'trims/' + t.art + '.webp' : byId(DECOR, id) ? 'props/' + id + '.glb' : null; };
let worn = false;                                   // платье титула надела загрузка: второй раз ткань не кроим
async function wearTitle() { const d = dressForTitle(); await ctx.M.preload(wear(d)); ctx.garment.setDress(d); ctx.garment.setState('sewn', { dur: 0 }); }

async function title() {
  saveDraft(); const run = ++G.run; leaveStep();
  const { stage, audio, ui } = ctx, next = core.nextOrder(G.save), free = !next || G.save.unlockAll || G.save.album.length >= MAIN.freeAfter;
  ui.menu(null); ui.steps(null); ui.wishes(null);
  await useHeroine(host()); await stage.setScene('atelier', { dur: stage.sceneId === 'atelier' ? 0 : .8 }); stage.root.visible = true; if (!worn) await wearTitle(); worn = false; if (run !== G.run) return;
  ctx.heroine.play('idle'); ctx.heroine.face('smile', .4); stage.rig.shot('full', { dur: 0, y: free ? MAIN.titleLift : 0 }); audio.music('atelier');
  step = titleStep; // на титуле свайп уже кружит героиню: первое касание игры — её главное удовольствие
  while (run === G.run) {
    const a = await ask('title', { canContinue: !!G.save.draft, free }, 'play');
    if (run !== G.run) return;
    if (a === 'album') { await ask('album', { items: albumItems() }, 'back'); continue; }
    if (a === 'settings') { if (await settings(false) === 'reset') return; continue; }
    if (a === 'free') return playOrder(core.freeOrder(G.save));
    const paused = core.draftOrder(G.save); if (paused) return playOrder(paused, G.save.draft);
    return G.save.album.length ? morning(() => run === G.run) : playOrder(next || core.freeOrder(G.save));   // самое первое платье — сразу, без почты
  }
}

// ───────────────────────────── утро ─────────────────────────────
/** Утро в ателье: газета о платье, которое только что сдали, и два письма. Кому шить первой, решает игрок. С титула — без газеты. */
async function morning(alive, props = { page: null }) {
  const show = MAIN.show ? core.show(G.save) : { left: 9, exits: [] };
  if (show.left <= 1) { later(() => ctx.stage.fetch('runway')); show.exits.forEach((e) => fetchFiles(e.client)); }   // показ сегодня или завтра — подиум и все трое уже в пути
  if (!show.left) { await ask('morning', { ...props, letters: [], invite: { exits: show.exits } }, 'show'); return alive() ? playShow(show) : undefined; }
  const letters = post(core.letters(G.save), G.save.album || [], core.count(G.save), core.handsGrade); letters.forEach((l) => fetchFiles(l.order.client));
  const k = await ask('morning', { ...props, letters, soon: goal(show) }, 0); if (!alive()) return;
  playOrder((letters[k] || letters[0]).order);
}

// ───────────────────────────── показ ─────────────────────────────
/** Цель под письмами: сколько платьев до показа и какие слова нужны. has — лучшее попадание среди платьев альбома, остальное ещё предстоит сшить. */
function goal({ left, exits }) {
  const album = (G.save.album || []).filter((a) => a.dress); return exits.length ? { left, exits: exits.map((e) => ({ ...e, has: Math.max(0, ...album.map((a) => core.fits(a.dress, e.wish).got)) })) } : null;
}
/** Показ ателье: примерка платьев из альбома, подиум, афиша. Сейв меняется один раз, после последнего выхода: ушёл с полпути — приглашение дождётся. */
async function playShow({ n, exits }) {
  const run = ++G.run, alive = () => run === G.run; leaveStep(); G.order = G.res = null; const { ui } = ctx;
  const play = async (id, make, props) => {
    const s = step = steps[id] ||= make(ctx); G.stepId = id; screenLog(id, 'show ' + n); const p = s.enter(props); ui.screen(null);      // сперва темнота на сцене, потом уходит стол
    if (G.auto) wait(MAIN.autoWait).then(() => { if (alive() && G.stepId === id) s.auto(); });
    const r = await p; if (!alive()) return null; log('event', 'step.done', id); leaveStep(); return r || {};
  };
  ui.menu(async () => { const a = await settings(true); if (a === 'home') title(); else if (a !== 'reset' && G.stepId) screenLog(G.stepId); });
  const fit = await play('fitting', createFitting, { exits, album: albumItems().filter((a) => a.dress).map(({ id, dress, photo, client }) => ({ id, dress, photo, client })) }); if (!fit) return;
  const cards = fit.picks.map((id) => G.save.album.find((a) => a.id === id)), dresses = cards.map((c) => c.dress), got = dresses.map((d, i) => core.fits(d, exits[i].wish).got);
  const walk = await play('show', createShow, { exits, dresses, got }); if (!walk) return;
  const r = core.finishShow(G.save, dresses); ctx.save = r.save; ui.menu(null); log('event', 'show.done', n + ' total=' + r.total.toFixed(2) + ' coins=' + r.coins);
  await ask('poster', { photos: walk.photos, exits, dresses, page: showPage({ n, exits, dresses, got: r.got, total: r.total }, core.count(G.save)), coins: r.coins, opened: r.opened }, 'next'); if (!alive()) return;
  ctx.audio.music('atelier'); return morning(alive);
}

// ───────────────────────────── заказ ─────────────────────────────
function leaveStep() { if (!step) return; const s = step; step = null; G.stepId = null; ctx.ui?.tag?.(null); try { s.leave(); } catch (e) { console.error(e); } pointer = null; }

async function playOrder(order, draft) {
  const run = ++G.run, alive = () => run === G.run; leaveStep();
  const { ui, garment, stage, audio } = ctx; G.order = order;
  wait(6).then(() => core.letters({ ...G.save, done: [...(G.save.done || []), order.id] }).forEach((o) => fetchFiles(o.client)));   // кто напишет завтра — та уже в пути
  const seed = 1 + (order.n || 0) * 101 + G.save.album.length, first = () => (core.startDress ? core.startDress(order, seed) : core.newDress(seed)); let from = 0, dress = first(), before = null;
  if (draft && draft.dress) { from = clamp(draft.step | 0, 0, STEPS.length - 1); dress = structuredClone(draft.dress); }
  // Клиентка и платье меняются за занавесом: подмену на глазах игрок видеть не должен.
  const enter = async () => {
    if (from) await ready(); const h = await useHeroine(order.client); if (!alive()) return; await stage.setScene('atelier', { dur: 0 }); stage.root.visible = true; stage.rig.shot('full', { dur: 0 });
    h.play('idle', { fade: 0 }); h.face('smile', 0); if (order.turn === 'old') before = await snapBefore(first()); if (!alive()) return;
    garment.setDress(dress); garment.setState(from === 0 ? (dress.old ? 'sewn' : 'none') : from < 4 ? 'pinned' : 'sewn', { dur: 0 }); audio.music('atelier');
  };
  if (G.screen === 'boot') await enter(); else { ui.screen(null); await ui.curtain(enter); } if (!alive()) return;
  if (!from) { const h = ctx.heroine; h.play('curtsy', { fade: .3 }).then(() => { if (alive() && ctx.heroine === h && !G.stepId) h.play('idle'); }); await ask('order', { order }, 'start'); if (!alive()) return; }
  await ready(); if (!alive()) return;   // нажал «Играть» раньше, чем доехали ткани: карточка заказа ещё на экране
  const told = from ? core.evaluate(garment.dress, order).wishes : []; ui.screen(null); ui.wishes(order, order.wishes.map((_, i) => told[i]?.got ?? 0), told.map((w) => w.at), undefined, order.turn === 'guess' ? core.hunch?.(garment.dress, order) : undefined);   // продолжили с черновика — и булавка характера стоит, где стояла
  ui.menu(async () => { const a = await settings(true); if (a === 'home') title(); else if (a !== 'reset' && G.stepId) screenLog(G.stepId); });
  let photo = null;
  for (let k = from; k < STEPS.length; k++) {
    const id = STEPS[k]; ctx.save = core.setDraft(G.save, order, k, structuredClone(garment.dress));
    ui.steps(k, STEPS.length); step = steps[id]; G.stepId = id; screenLog(id, order.id);
    const p = step.enter({ dress: garment.dress, order, tutorial: order.n === 1 && !G.save.album.length }); if (G.auto) wait(MAIN.autoWait).then(() => { if (alive() && G.stepId === id) steps[id].auto(); });
    const r = (await p) || {}; if (!alive()) return;
    if (id === 'cut' || id === 'sew') { // точность и след руки уходят в платье: их читают оценка, карточка и сама ткань
      const key = id === 'cut' ? 'cut' : 'seam', craft = garment.dress.craft; craft[key] = clamp(r.acc ?? 0); if (r.line) craft[key + 'Line'] = Array.from(r.line); else delete craft[key + 'Line'];
      garment.setCraft?.(craft);
    }
    if (r.photo) photo = r.photo;
    log('event', 'step.done', id + (r.acc != null ? ' acc=' + r.acc.toFixed(2) : '')); leaveStep();
  }
  await result(order, structuredClone(garment.dress), photo, alive, before);
}
/** Переделка: снимок «было». За занавесом и всегда заново — поэтому он есть и после перезагрузки посреди заказа. */
async function snapBefore(old) {
  const { garment, heroine, stage } = ctx; await ctx.M.preload(wear(old), { old: true }); garment.setDress(old); garment.setState('sewn', { dur: 0 });
  for (let i = 0; i < 45; i++) { G.shift += 1 / 60; heroine.update(1 / 60, clock()); garment.step(1 / 60, clock()); }   // ткань успевает лечь
  return stage.photo(...MAIN.before, { shot: 'photo' }).catch(() => null);
}

async function result(order, dress, photo, alive, before = null) {
  const { ui } = ctx, res = core.evaluate(dress, order), had = core.unlocked(G.save), past = (G.save.album || []).slice();
  G.res = res; ctx.save = { ...core.finish(G.save, order, dress, res), draft: null };
  const card = (G.save.album || []).at(-1); if (card && photo) keepPhoto(card.id, photo); persist();
  const opened = [...core.unlocked(G.save)].filter((id) => !had.has(id));
  log('event', 'order.done', order.id + ' hearts=' + res.hearts + ' coins=' + res.coins); ui.menu(null); ui.steps(null); ui.wishes(null);
  for (;;) {
    const a = await ask('result', { order, res, dress, photo, before, coins: G.save.coins, opened }, 'next'); if (!alive()) return;
    if (a !== 'again') break;
    ui.screen(null); step = steps.reveal; G.stepId = 'reveal'; screenLog('reveal', 'again'); const r = await step.enter({ dress, order, tutorial: false, again: true, retake: true }); if (!alive()) return; leaveStep();
    if (r?.photo) { photo = r.photo; if (card) { keepPhoto(card.id, photo); persist(); } }   // поймал удачнее — в альбом, газету и на карточку уходит новый
  }
  // Наутро — газета и письма, а после них сразу платье: заставка между заказами только рвала ход. На главную ведут настройки.
  return morning(alive, { order, page: { ...gazette(order, dress, res, past), no: core.count(G.save) }, photo, before, dress });
}

// ───────────────────────────── ввод ─────────────────────────────
let pointer = null;                                 // активен один палец; остальные не слышим
const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener('pointerdown', (e) => {
  ctx.audio?.unlock(); if (pointer != null || !step) return;
  pointer = e.pointerId; try { cv.setPointerCapture(e.pointerId); } catch { /* палец уже ушёл */ } step.pointer('down', ...at(e), clock());
});
cv.addEventListener('pointermove', (e) => { if (e.pointerId === pointer && step) step.pointer('move', ...at(e), clock()); });
const release = (e) => { if (e.pointerId !== pointer) return; pointer = null; if (step) step.pointer('up', ...at(e), clock()); };
cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release); cv.addEventListener('lostpointercapture', release);
frame.addEventListener('contextmenu', (e) => e.preventDefault());
frame.addEventListener('pointerdown', () => ctx.audio?.unlock(), { capture: true });

// ───────────────────────────── кадр ─────────────────────────────
let last = 0, lastRaf = 0;
function tick(t, render = true) {
  const raw = clamp(t - last, 0, MAIN.dtMax); last = t;
  if (G.slow && performance.now() / 1000 > G.slow.until) G.slow = null;
  G.warp = damp(G.warp, G.slow ? G.slow.k : 1, 9, raw); const dt = raw * G.speed * G.warp;
  for (let i = waits.length; i--;) if (t >= waits[i].end) waits.splice(i, 1)[0].r();
  const { stage, garment, heroine } = ctx;
  if (step) step.update(dt, t);
  if (stage.root.visible) { heroine.update(dt, t); garment.step(dt, t); }
  stage.update(dt, t); if (render && !ctx.ui.covered) stage.render();   // стол с газетой закрывает весь кадр — рисовать под ним нечего
}
function loop(ms) {
  requestAnimationFrame(loop); lastRaf = performance.now(); if (!G.ready || document.hidden) return;
  const t = clock(), real = t - last; tick(t); pace(real);
}
/** Медленно дольше slowFor подряд — уровень качества вниз. Вверх сам не возвращается: скачки заметнее, чем простой кадр. */
let slowSince = 0;
function pace(real) {
  G.ms += (Math.min(real * 1000, 100) - G.ms) * .06; const t = clock();
  if (!G.calm || G.ms < MAIN.slow || t < (G.quiet || 0) || real > .25) { slowSince = 0; return; }   // пока едет и проявляется остальное, кадр длиннее обычного: по нему качество не судят
  if (!slowSince) { slowSince = t; return; }
  if (t - slowSince < MAIN.slowFor) return; slowSince = 0; G.quiet = t + MAIN.settle;
  const next = { high: 'mid', mid: 'low' }[ctx.stage.q.tier]; if (next) { ctx.stage.setTier(next); log('event', 'tier', next + ' (' + G.ms.toFixed(1) + ' мс)'); }
}
setInterval(() => { if (G.ready && !document.hidden && performance.now() - lastRaf > 200) tick(clock()); }, MAIN.watchdog);
document.addEventListener('visibilitychange', () => { last = clock(); if (document.hidden) saveDraft(); log('event', document.hidden ? 'pause' : 'resume'); });
addEventListener('pagehide', saveDraft);

let size = '';
function fit() {
  const w = frame.clientWidth, h = frame.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, MAIN.dprMax), key = w + 'x' + h + '@' + dpr;
  if (key === size || !w || !h) return; size = key; ctx.stage?.resize(w, h, dpr);
}
new ResizeObserver(fit).observe(frame); addEventListener('orientationchange', () => setTimeout(fit, 140)); setInterval(fit, MAIN.refit);

// ───────────────────────────── запуск ─────────────────────────────
/** Программы шагов. Титулу не нужны: собираются, пока на него смотрят. */
let benched = null;
function bench() {
  return benched ||= (async () => {
    const open = core.unlocked(G.save), all = [...FABRICS, ...TRIMS, ...DECOR].map((x) => x.id);
    await ctx.stage.warm('rest', { ids: [...all.filter((id) => open.has(id)), ...all.filter((id) => !open.has(id))], hurry: () => !!G.waiting });
  })();
}
/** Всё, чего нет на титуле, — пока игрок на него смотрит: сперва то, до чего он дойдёт первым. Обещание исполняется, когда можно начинать первый шаг. */
let stocking = null;
const POST = ['envelope', 'seal', 'seal_broken'].map((x) => 'ui/' + x + '.webp');
/** Можно ли начинать шаг. Игрок уже ждёт, поэтому остальное едет и собирается без оглядки на плавность титула. */
async function ready() { if (G.stocked) return; G.waiting = true; hurry(); await Promise.race([stock(), wait(MAIN.stockWait)]); await bench(); }
function stock() {
  return stocking ||= (async () => {
    const open = core.unlocked(G.save), { M, stage } = ctx, T0 = performance.now(), order = core.draftOrder(G.save) || core.nextOrder(G.save);
    const who = CLIENTS.map((c) => c.id).sort((a, b) => (b === order?.client) - (a === order?.client)), page = (list) => list.map((f) => later(() => file(f)));
    page(['ui/curtain.webp', 'heroines/' + who[0] + '/portrait.webp', ...(order ? [...order.wishes.map((id) => 'ui/wish_' + id + '.webp'), 'plates/' + order.scene + '.webp'] : []), ...(G.save.album.length ? POST : [])]);   // занавес, портрет, медали и марка письма, почта — первое, что откроет «Играть»
    const first = Promise.all([...open].filter(artOf).map((id) => later(() => M.preload([id]))));            // открытые ткани, кружево, украшения
    const tail = [() => file('plates/table.webp'), ...[order?.scene, ...SCENES.map((x) => x.id)].filter((id, i, a) => id && a.indexOf(id) === i).map((id) => () => stage.fetch(id))].map(later);   // стол, место выхода, остальные места
    tail.push(...page([...who.slice(1).map((id) => 'heroines/' + id + '/portrait.webp'), 'ui/gazette.webp', ...POST]));
    await first; await bench(); G.stocked = true; G.waiting = false; M.thumbsReady().then(() => { G.calm = true; G.quiet = clock() + MAIN.settle; }); log('event', 'stocked', Math.round(performance.now() - T0) + ' мс после титула'); Promise.all(tail).then(() => log('event', 'all.loaded', Math.round(performance.now() - T0) + ' мс после титула'));
  })();
}
async function boot() {
  const T0 = performance.now(), marks = []; let prev = T0; const mark = (name) => { const n = performance.now(); marks.push(name + ' ' + Math.round(n - prev)); prev = n; };
  const w = frame.clientWidth, h = frame.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, MAIN.dprMax);
  G.save = readSave(); if (hash.has('reset')) { wipe(); G.save = core.newSave(); } if (hash.has('unlock')) G.save.unlockAll = true;
  const audio = ctx.audio = createAudio(), ui = ctx.ui = createUI({ root: document.getElementById('ui'), audio, haptic, M: null, core, save: G.save });
  ui.onTag = (id) => { try { step?.wish?.(id); } catch (e) { console.error(e); } };   // открыт ярлык пожелания — шаг показывает, где оно исполняется
  ui.worn = () => ({ dress: ctx.garment.state === 'none' ? null : ctx.garment.dress, open: core.unlocked(G.save, G.order) });      // что на ней и что открыто — по этому ядро считает совет
  const load = (k) => ui.loading?.(k); load(.04);
  // Титул ждёт только своё: клиентку, её платье и мастерскую. Всё остальное едет после него — stock().
  const jumpTo = jumpOrder(), who = jumpTo?.client || host();
  for (const f of ['plates/plates.json', 'plates/atelier.webp', ...['fit.json', 'model.glb'].map((x) => 'heroines/' + who + '/' + x), ...(jumpTo ? [] : wear(dressForTitle()).map(artOf).filter(Boolean))]) file(f); mark('ui');
  const stage = ctx.stage = await createStage({ canvas: cv, w, h, dpr }); size = ''; fit(); load(.3); mark('stage');
  const M = ctx.M = await createMaterials(stage); ui.M = M; load(.4); mark('materials');
  await useHeroine(who); load(.75); mark('heroine');
  const garment = ctx.garment = createGarment({ stage, M, heroine: ctx.heroine }); stage.root.add(garment.group); if (garment.ready) await garment.ready; load(.85); mark('garment');
  const twirl = createTwirl(ctx); titleStep = { pointer: twirl.pointer, update: twirl.update, auto() {}, leave() { twirl.stop?.(); } };
  if (jumpTo) { await M.preload([...core.unlocked(G.save)]); for (const id of STEPS) steps[id] = MAKERS[id](ctx); benched = stocking = Promise.resolve(); G.stocked = G.calm = true; } else { await wearTitle(); worn = true; for (const id of STEPS) steps[id] = MAKERS[id](ctx); } mark('dress');   // шаги — здесь, под заставкой: на титуле их сборка рвала бы кадр
  await stage.setScene('atelier', { dur: 0 }); load(.95); mark('scene'); await stage.warm(jumpTo ? undefined : 'title'); mark('warm');
  last = clock(); G.ready = true; tick(clock(), false); mark('step'); stage.render(); load(1); mark('frame'); requestAnimationFrame(loop);
  await new Promise((r) => setTimeout(r, 60)); load(null); window.__ready = true; log('event', 'ready', size + ', ' + Math.round(performance.now() - T0) + ' мс: ' + marks.join(', '));
  if (jumpTo) return jump(); if (hash.has('show')) { stockShow(); await ready(); return playShow(core.show(G.save)); } title(); stock();
}
/** Заказ из отладочного хеша: #order=3 или #step=decor. */
function jumpOrder() { const val = (k) => [...hash].find((x) => x.startsWith(k + '='))?.slice(k.length + 1); return val('order') || val('step') ? ORDERS[clamp((+val('order') || 1) - 1, 0, ORDERS.length - 1)] : null; }
/** Отладка показа: дошиваем образцы, пока до него не останется ноль платьев. */
function stockShow() { while (core.show(G.save).left) { const o = core.nextOrder(G.save) || core.freeOrder(G.save), d = core.sampleDress(o); ctx.save = { ...core.finish(G.save, o, d, core.evaluate(d, o)), draft: null }; } }
/** Хеши для отладки: #order=3, #step=decor, #show, #auto, #unlock, #reset — вместе через запятую. */
function jump() {
  const order = jumpOrder(), s = [...hash].find((x) => x.startsWith('step='))?.slice(5);
  playOrder(order, s ? { step: Math.max(0, STEPS.indexOf(s)), dress: core.sampleDress(order) } : null);
}

window.__ready = false;
window.TWIRL_ATELIER = {
  G, ctx, steps,
  state() { return { screen: G.screen, order: G.order?.id || null, step: G.stepId, dress: ctx.garment ? structuredClone(ctx.garment.dress) : null, res: G.res, coins: G.save?.coins, done: G.save?.album.length, tier: ctx.stage?.q.tier, ms: +G.ms.toFixed(1), size, unlockAll: !!G.save?.unlockAll }; },
  play(n = 1) { return playOrder(ORDERS[clamp(n - 1, 0, ORDERS.length - 1)]); },
  goto(name, n) {
    if (STEPS.includes(name)) { const o = ORDERS[clamp((n || G.order?.n || 1) - 1, 0, ORDERS.length - 1)]; return playOrder(o, { step: STEPS.indexOf(name), dress: name === STEPS[0] ? null : core.sampleDress(o) }); }
    if (name === 'title') return title(); if (name === 'settings') return settings(false); if (name === 'album') return ask('album', { items: albumItems() }, 'back');
    if (name === 'order') return playOrder(ORDERS[clamp((n || 1) - 1, 0, ORDERS.length - 1)]);
    if (name === 'show') { stockShow(); return playShow(core.show(G.save)); } if (name === 'morning') return morning(() => true);
    if (name === 'result') { const o = ORDERS[clamp((n || 1) - 1, 0, ORDERS.length - 1)], d = core.sampleDress(o); return ask('result', { order: o, res: core.evaluate(d, o), dress: d, photo: null, coins: G.save.coins, opened: o.opens }, 'next'); }
    return 'экраны: title order result album settings morning show ' + STEPS.join(' ');
  },
  drive(sec = 1) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { G.shift += 1 / 60; tick(clock(), i === n - 1); } return G.screen; },
  auto(on = true) { G.auto = on; if (on && step) step.auto(); return G.auto; },
  /** Сколько процентов кадра занимает ткань: тот же кадр рисуем без юбки и без лифа и считаем, где стало иначе. Сетка бывает включена и при этом не рисуется — это видно только так. */
  drawn() {
    const c = Object.assign(document.createElement('canvas'), { width: 98, height: 212 }), g = c.getContext('2d', { willReadFrequently: true }), take = () => { ctx.stage.render(true); g.drawImage(cv, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height).data; }, full = take();
    const part = (re) => { const off = []; ctx.garment.group.traverse((o) => { if (o.visible && re.test(o.name)) off.push(o); }); off.forEach((o) => { o.visible = false; }); const a = take(); off.forEach((o) => { o.visible = true; }); let n = 0; for (let i = 0; i < a.length; i += 4) n += Math.abs(a[i] - full[i]) + Math.abs(a[i + 1] - full[i + 1]) + Math.abs(a[i + 2] - full[i + 2]) > 24; return +(400 * n / a.length).toFixed(1); };
    const r = { skirt: part(/:(skirt|tier|frill|over)/), bodice: part(/:bodice/) }; ctx.stage.render(true); return r;
  },
  scene(id) { return ctx.stage.setScene(id); }, scenes: SCENES.map((s) => s.id),
  speed(x) { G.speed = clamp(x, 0, 4); return G.speed; }, tier(t) { ctx.stage.setTier(t); return t; },
  unlockAll(on = true) { G.save.unlockAll = on; persist(); return on; }, reset() { restart(); },
};
addEventListener('keydown', (e) => { const n = +e.key; if (n >= 1 && n <= 6) window.TWIRL_ATELIER.goto(STEPS[n - 1]); else if (e.key === 'm') title(); else if (e.key === 'a') window.TWIRL_ATELIER.auto(!G.auto); });
boot().catch((e) => {
  console.error(e); const f = document.getElementById('fail'); f.style.display = 'grid'; window.__ready = true;
  f.textContent = T({ ru: 'Не удалось открыть мастерскую: ', en: 'The atelier could not open: ' }) + (e?.message || e);
});
if (query.get('speed')) G.speed = clamp(+query.get('speed') || 1, 0, 4);
