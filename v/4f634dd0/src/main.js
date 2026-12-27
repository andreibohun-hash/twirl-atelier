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
import { createFrame } from './frame.js';
import { createMeter, createStrip } from './meter.js';
import { createRescue } from './rescue.js';
import { createCoach } from './coach.js';
import { ORDERS, SCENES, CLIENTS, FABRICS, TRIMS, DECOR, byId } from './data.js';
import { log, T, clamp, damp } from './util.js';

const MAIN = {
  refit: 800,         // мс: период сверки размера (адресная строка телефона меняет высоту без события)
  dprMax: 2,
  settle: 3,          // с: после смены экрана плавность не измерять — он ещё въезжает
  patience: 5,        // с: и ещё столько — если вещи других шагов до сих пор собираются в фоне; дальше измеряем как есть: играет-то он сейчас
  prime: 4.5,         // с: дольше рука на титуле первый шаг не ждёт
  autoWait: 0.7,      // с: пауза бота перед ответом на экран
  photo: [600, 800],  // px: снимок в альбом
  before: [540, 720], // px: снимок «было» у переделки: на карточке и в газете он вдвое меньше нового
  photoKeep: 24,      // сколько снимков хранить
  titleLift: -.17,    // м: на титуле с третьей кнопкой кадр ниже — фигура выше, подол не ложится на логотип
  freeAfter: 1,       // сдано заказов — и открыта свободная мастерская
  stockWait: 6,       // с: дольше первый шаг не ждёт тканей с сети — рисунок ляжет, когда придёт
  show: true,         // показ ателье каждые четыре платья; false — письма приходят всегда
};
const SAVE_KEY = core.CFG.saveKey, PHOTO_KEY = 'twirl-atelier.photo.', BAG = 'twirl-atelier:';   // BAG — сейв в имени вкладки: туда, если хранилище не пишет
const STEPS = core.CFG.steps, route = (order) => order.steps || STEPS;   // в первых заказах шагов меньше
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
function readSave() {
  let raw = null; try { raw = JSON.parse(store.get(SAVE_KEY) || (window.name.startsWith(BAG) ? window.name.slice(BAG.length) : 'null')); } catch { /* битый сейв */ } return core.migrate(raw);
}
function persist() { if (G.save) store.set(SAVE_KEY, JSON.stringify(G.save)); }
/** Перед перезагрузкой: записать и прочитать обратно. Хранилище молчит (приватное окно, нет места) — прогресс едет в имени вкладки. */
function secure() { if (!G.save) return; saveDraft(); persist(); const text = JSON.stringify(G.save), ok = store.get(SAVE_KEY) === text; window.name = ok ? '' : BAG + text; log('event', 'secure', ok ? 'хранилище' : 'имя вкладки'); }
/** Черновик заказа — платье ровно таким, какое оно сейчас: перед уходом со страницы, сворачиванием и выходом на титул. */
function saveDraft() {
  if (!G.save?.draft || !G.stepId || !G.order || !ctx.garment) return;
  ctx.save = core.setDraft(G.save, G.order, STEPS.indexOf(G.stepId), structuredClone(ctx.garment.dress));
}
/** Снимок в альбом; WAS — «было» у переделки. Храним последние photoKeep платьев; нет места — уходит самое старое. */
const WAS = '.was';
function keepPhoto(id, url) {
  if (!url) return; const keys = (G.save.album || []).slice(-MAIN.photoKeep).flatMap((a) => [PHOTO_KEY + a.id + WAS, PHOTO_KEY + a.id]), key = PHOTO_KEY + id;
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PHOTO_KEY) && !keys.includes(k)) localStorage.removeItem(k); } catch { /* нет хранилища */ }
  for (const old of ['', ...keys.filter((k) => k !== key && store.get(k))]) { if (old) store.del(old); if (store.set(key, url)) return; }
}

// ───────────────────────────── состояние ─────────────────────────────
const G = { save: null, slow: null, warp: 1, screen: 'boot', order: null, stepId: null, res: null, auto: hash.has('auto'), run: 0, ready: false, speed: 1, mute: false };
const ctx = {
  stage: null, M: null, core, audio: null, haptic, ui: null, garment: null, heroine: null,
  get save() { return G.save; }, set save(v) { G.save = v; persist(); },   // шаг купил ткань — записал ctx.save, сейв на диске
  /** Другая девушка в другом платье. Звать в темноте или за занавесом: ткань кроится заново, порциями между кадрами. */
  async swap(client, dress) { const h = await useHeroine(client), d = structuredClone(dress), g = ctx.garment; await ctx.M.preload(wear(d)); await g.prepare?.(d, { state: 'sewn' }); g.setDress(d); g.setState('sewn', { dur: 0 }); return h; },
  /** Замедление времени: k — скорость, dur — сколько секунд настоящего времени держать; возврат плавный. */
  slow(k, dur) { G.slow = { k, until: clock() + dur }; },
  /** Рука и камера стоят: можно готовить то, что понадобится потом. Игрок уже ждёт — готовим не спрашивая. */
  calm: () => !!G.waiting || !fingers.size && ctx.stage?.still !== false,
  /** Первый шаг готов. До этого рука на титуле молчит: пока героиня стоит, подготовка идёт в полную силу, а кружилась бы — рвала бы кадр. */
  primed: () => !!G.primed || clock() > MAIN.prime + (G.readyAt || 0),
  coach: null,                                        // рука, сумерки и слова уроков — coach.js; касания кадра слышит сама
  /** Уроки (FTUE.md): каждый — раз в жизни сейва. Боту и отладочным входам не показываем. */
  learn: { need: (id) => !G.auto && !G.mute && !!G.save && !(G.save.learned || []).includes(id), done(id) { if (!core.learn || !G.save || G.save.learned?.includes(id)) return; ctx.save = core.learn(G.save, id); log('event', 'learned', id); } },
};
const steps = {}, heroines = new Map();
let titleStep = null;
let step = null;                                    // шаг, который сейчас получает ввод и время
// ───────────────────────────── кадр ─────────────────────────────
// Когда рисовать, который час и какое качество держать — frame.js. Здесь только то, что в кадре происходит.
const meter = createMeter(), F = createFrame({
  logic, draw, meter, live: (t) => !!step && !ctx.ui.covered && t >= (G.quiet || 0) + (G.calm ? 0 : MAIN.patience) && (!!G.calm || !!G.stepId), heavy: () => ctx.stage.root.visible, free: () => (fingers.size ? false : ctx.stage.still === false ? 'hand' : true),
  onStop(why, first) { if (first) { drop(); saveDraft(); ctx.audio?.sleep?.(true); } log('event', 'pause', why); if (why === 'lost') rescue.lost(); },
  onGo(why, run) { if (run) ctx.audio?.sleep?.(false); log('event', 'resume', why); G.quiet = clock() + MAIN.settle; if (why === 'lost') rescue.back(); },   // после возврата плавность меряем заново
}), clock = F.clock;                                 // часы игры стоят, пока вкладка спрятана или картинка потеряна; drive() двигает их сам
const rescue = createRescue({ el: document.getElementById('lost'), secure, retry: () => ctx.stage?.revive?.() });
function logic(raw, t) {
  if (G.slow && t > G.slow.until) G.slow = null; G.warp = damp(G.warp, G.slow ? G.slow.k : 1, 9, raw); const dt = raw * G.speed * G.warp;
  for (let i = waits.length; i--;) if (t >= waits[i].end) waits.splice(i, 1)[0].r();
  const { stage, garment, heroine } = ctx; if (step) step.update(dt, t);
  if (stage.root.visible && !ctx.ui.covered) { heroine.update(dt, t); garment.step(dt, t); }   // под газетой и на столе её не видно — и считать нечего
  stage.update(dt, t);
}
function draw() { if (!ctx.ui.covered) ctx.stage.render(); }                                     // стол с газетой закрывает весь кадр — рисовать под ним нечего

const wait = (s) => new Promise((r) => { const end = clock() + s; waits.push({ end, r }); });
const waits = [];
function screenLog(name, info = '') { G.screen = name; G.quiet = clock() + MAIN.settle; meter.screen(name); log('screen', name, info); }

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
const albumItems = () => (G.save.album || []).slice().reverse().map((a) => ({ ...a, photo: store.get(PHOTO_KEY + a.id), before: store.get(PHOTO_KEY + a.id + WAS), name: T(byId(CLIENTS, a.client)?.name) }));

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
async function wearTitle() { const d = dressForTitle(); await ctx.M.preload(wear(d)); await ctx.garment.prepare?.(d); ctx.garment.setDress(d); ctx.garment.setState('sewn', { dur: 0 }); }

async function title() {
  saveDraft(); const run = ++G.run; leaveStep();
  const { stage, audio, ui } = ctx, next = core.nextOrder(G.save), free = !next || G.save.unlockAll || G.save.album.length >= MAIN.freeAfter;
  ui.menu(null); ui.steps(null); ui.wishes(null);
  await useHeroine(host()); await stage.setScene('atelier', { dur: stage.sceneId === 'atelier' ? 0 : .8 }); stage.root.visible = true; if (!worn) await wearTitle(); worn = false; if (run !== G.run) return;
  ctx.heroine.play('idle'); ctx.heroine.face('smile', .4); stage.rig.shot('full', { dur: 0, y: free ? MAIN.titleLift : 0 }); audio.music('atelier');
  step = titleStep; // на титуле свайп уже кружит героиню: первое касание игры — её главное удовольствие
  while (run === G.run) {
    const a = await ask('title', { canContinue: !!G.save.draft, free, first: !G.save.album.length && !G.save.draft }, 'play');
    if (run !== G.run) return; meter.mark('play'); meter.done();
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
  const pair = core.letters(G.save), letters = post(core.tools?.(G.save).pick2 === false ? pair.slice(0, 1) : pair, G.save.album || [], core.count(G.save), core.handsGrade); letters.forEach((l) => fetchFiles(l.order.client));   // первые утра — одно письмо: сперва научиться шить, потом выбирать
  if (!props.page) for (const l of letters) if (l.order.n === 2) l.clip = albumItems()[0]?.photo;      // с титула газеты нет — вырезка с первым платьем едет в самом письме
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
    const r = await p; if (!alive()) return null; stepDone(id); leaveStep(); return r || {};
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
function leaveStep() { if (!step) return; const s = step; step = null; G.stepId = null; ctx.ui?.tag?.(null); ctx.coach?.stop?.(); try { s.leave(); } catch (e) { console.error(e); } pointer = null; }   // палец ещё на экране — его жест остался прошлому шагу
function stepDone(id, info = '') { log('event', 'step.done', id + info); meter.mark(id); meter.done(); }

async function playOrder(order, draft) {
  const run = ++G.run, alive = () => run === G.run; leaveStep();
  const { ui, garment, stage, audio } = ctx; G.order = order;
  wait(6).then(() => core.letters({ ...G.save, done: [...(G.save.done || []), order.id] }).forEach((o) => fetchFiles(o.client)));   // кто напишет завтра — та уже в пути
  const tutorial = order.n === 1 && !G.save.album.length, steps1 = route(order), seed = 1 + (order.n || 0) * 101 + G.save.album.length, first = () => (core.startDress ? core.startDress(order, seed) : core.newDress(seed)); let from = 0, dress = first(), before = null;
  if (draft && draft.dress) { from = clamp(draft.step | 0, 0, STEPS.length - 1); dress = structuredClone(draft.dress); }
  // Клиентка и платье меняются за занавесом: подмену на глазах игрок видеть не должен.
  const enter = async () => {
    if (from) await ready(STEPS[from], order); const h = await useHeroine(order.client); if (!alive()) return; h.group.rotation.y = 0; await stage.setScene('atelier', { dur: 0 }); stage.root.visible = true; stage.rig.shot('full', { dur: 0 });
    h.play('idle', { fade: 0 }); h.face('smile', 0); if (order.turn === 'old') before = await snapBefore(first()); if (!alive()) return;
    await garment.prepare?.(dress); if (!alive()) return; garment.setDress(dress); garment.setState(from === 0 ? (dress.old ? 'sewn' : 'none') : from < 4 ? 'pinned' : 'sewn', { dur: 0 }); audio.music('atelier');
  };
  if (G.screen === 'boot') await enter(); else { ui.screen(null); await ui.curtain(enter); } if (!alive()) return;
  if (!from) { const h = ctx.heroine; h.play('curtsy', { fade: .3 }).then(() => { if (alive() && ctx.heroine === h && !G.stepId) h.play('idle'); }); if (tutorial && ui.meet) { screenLog('meet', order.id); const said = ui.meet(order); await (G.auto ? Promise.race([said, wait(MAIN.autoWait)]) : said); } else await ask('order', { order }, 'start'); if (!alive()) return; }   // первая клиентка говорит сама: письма, карточки и кнопки — со второго платья
  await ready('fabric', order); if (!alive()) return;   // нажал «Играть» раньше, чем доехал лоток: карточка заказа ещё на экране
  const told = from ? core.evaluate(garment.dress, order).wishes : []; ui.screen(null); ui.wishes(order, order.wishes.map((_, i) => told[i]?.got ?? 0), told.map((w) => w.at), undefined, order.turn === 'guess' ? core.hunch?.(garment.dress, order) : undefined);   // продолжили с черновика — и булавка характера стоит, где стояла
  ui.menu(async () => { const a = await settings(true); if (a === 'home') title(); else if (a !== 'reset' && G.stepId) screenLog(G.stepId); });
  let photo = null;
  for (let k = from; k < STEPS.length; k++) {
    const id = STEPS[k]; if (!steps1.includes(id)) continue; if (k > from) { await ready(id, order); if (!alive()) return; } ctx.save = core.setDraft(G.save, order, k, structuredClone(garment.dress));
    ui.steps(steps1.indexOf(id), steps1.length, steps1); step = steps[id]; G.stepId = id; screenLog(id, order.id);
    const p = step.enter({ dress: garment.dress, order, tutorial, from: k > from ? steps1[steps1.indexOf(id) - 1] || null : null, dark: id === 'reveal' ? () => bring(order) : null }); if (G.auto) wait(MAIN.autoWait).then(() => { if (alive() && G.stepId === id) steps[id].auto(); });
    if (steps1[steps1.indexOf(id) + 1] === 'cut') later(() => alive() && stage.prepare?.('table'));      // стол и его бумага ложатся на видеокарту, пока выбирают ткань и силуэт
    const r = (await p) || {}; if (!alive()) return;
    if (id === 'cut' || id === 'sew') { // точность и след руки уходят в платье: их читают оценка, карточка и сама ткань
      const key = id === 'cut' ? 'cut' : 'seam', craft = garment.dress.craft; craft[key] = clamp(r.acc ?? 0); if (r.line) craft[key + 'Line'] = Array.from(r.line); else delete craft[key + 'Line'];
      garment.setCraft?.(craft);
    }
    if (r.photo) photo = r.photo;
    stepDone(id, r.acc != null ? ' acc=' + r.acc.toFixed(2) : ''); leaveStep();
  }
  await result(order, structuredClone(garment.dress), photo, alive, before);
}
/** Приданое: в первых заказах кружево и бант клиентка принесла с собой. Надеваем за занавесом перед выходом. */
async function bring(order) {
  const { garment, M } = ctx, d = core.dowry ? core.dowry(order, garment.dress) : garment.dress; if (d === garment.dress) return; const dress = structuredClone(d);
  await M.preload(wear(dress)); await garment.prepare?.(dress); garment.setDress(dress); garment.setState('sewn', { dur: 0 }); if (dress.craft) garment.setCraft?.(dress.craft);
}
/** Переделка: снимок «было». За занавесом и всегда заново — поэтому он есть и после перезагрузки посреди заказа. */
async function snapBefore(old) {
  const { garment, heroine, stage } = ctx; await ctx.M.preload(wear(old), { old: true }); await garment.prepare?.(old, { state: 'sewn' }); garment.setDress(old); garment.setState('sewn', { dur: 0 });
  for (let i = 0; i < 3; i++) { F.skip(1 / 60); heroine.update(1 / 60, clock()); garment.step(1 / 60, clock()); }   // уложил ткань prepare, здесь она только встаёт по нынешней позе
  return stage.photo(...MAIN.before, { shot: 'photo' }).catch(() => null);
}

async function result(order, dress, photo, alive, before = null) {
  const { ui } = ctx, res = core.evaluate(dress, order), had = core.unlocked(G.save), past = (G.save.album || []).slice();
  G.res = res; meter.mark('card'); ctx.save = { ...core.finish(G.save, order, dress, res), draft: null };
  const card = (G.save.album || []).at(-1); if (card && photo) { if (before) keepPhoto(card.id + WAS, before); keepPhoto(card.id, photo); } persist();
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
let pointer = null, spot = [0, 0];                  // шаг слышит один палец; spot — где он был в последний раз
const fingers = new Set();                          // все пальцы на экране, и на кнопках тоже: пока хоть один лежит, фоновая работа ждёт
const at = (e) => { const r = cv.getBoundingClientRect(); return (spot = [e.clientX - r.left, e.clientY - r.top]); };
frame.addEventListener('pointerdown', (e) => { fingers.add(e.pointerId); ctx.audio?.unlock(); meter.touch(e.timeStamp, e.target === cv ? !!step && !F.still : !e.target.closest?.('.l-loading,.l-curtain,#lost')); }, { capture: true });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { fingers.delete(e.pointerId); if (t === 'pointercancel') meter.cancel(); }, { capture: true });
addEventListener('pointermove', (e) => { if (!e.buttons && fingers.size) fingers.delete(e.pointerId); }, { capture: true, passive: true });   // мышь отпустили за окном
cv.addEventListener('pointerdown', (e) => {
  if (pointer != null || !step || F.still) return;
  pointer = e.pointerId; try { cv.setPointerCapture(e.pointerId); } catch { /* палец уже ушёл */ } step.pointer('down', ...at(e), clock());
});
cv.addEventListener('pointermove', (e) => { if (e.pointerId === pointer && step) step.pointer('move', ...at(e), clock()); });
/** Последний довод step.pointer — lost: палец забрала система (звонок, жест «домой»), а не поднял игрок. Такой жест ничего не завершает. */
const release = (e) => { if (e.pointerId !== pointer) return; pointer = null; if (step) step.pointer('up', ...at(e), clock(), e.type !== 'pointerup'); };
cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release); cv.addEventListener('lostpointercapture', release);
function drop() { fingers.clear(); if (pointer == null) return; pointer = null; if (step) step.pointer('up', ...spot, clock(), true); }
frame.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('pagehide', saveDraft);

let size = '';
function fit() {
  const w = frame.clientWidth, h = frame.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, MAIN.dprMax), key = w + 'x' + h + '@' + dpr;
  if (key === size || !w || !h) return; size = key; ctx.stage?.resize(w, h, dpr);
}
new ResizeObserver(fit).observe(frame); addEventListener('orientationchange', () => setTimeout(fit, 140)); setInterval(fit, MAIN.refit);

// ───────────────────────────── запуск ─────────────────────────────
/** Лоток первого шага: без этих тканей заказ не начать, остальное может доехать потом. */
const shelfOf = (order) => (order && core.shelf?.(G.save, order, 'fabric') || [...core.unlocked(G.save, order)].filter((id) => byId(FABRICS, id)));
/** Программы шагов. Титулу не нужны: собираются, пока на него смотрят, — в том порядке, в каком понадобятся. */
let proving = null;
function prove(order) {
  return proving ||= (async () => {
    const open = core.unlocked(G.save), all = [...FABRICS, ...TRIMS, ...DECOR].map((x) => x.id);
    await ctx.stage.warm('rest', { ids: [...new Set([...shelfOf(order), ...all.filter((id) => open.has(id)), ...all])], hurry: () => !!G.waiting || !G.primed && !fingers.size });   // первый шаг — подряд: титул в это время стоит, рука на нём ждёт того же
  })();
}
/** Всё, чего нет на титуле, — пока игрок на него смотрит: сперва то, до чего он дойдёт первым. */
let stocking = null;
const POST = ['envelope', 'seal', 'seal_broken'].map((x) => 'ui/' + x + '.webp');
/** Можно ли входить в шаг. Игрок уже ждёт, поэтому нужное едет и собирается подряд, без оглядки на плавность. */
async function ready(id = 'fabric', order = G.order) {
  if (G.stocked) return; const { stage, M } = ctx, alive = G.run; G.waiting = true; ctx.ui?.hold?.(); hurry(); stock();
  const goods = id === 'fabric' ? shelfOf(order) : id === 'reveal' ? [] : [...core.unlocked(G.save, order)].filter(artOf), T0 = performance.now();
  await Promise.race([Promise.all(goods.map((x) => M.preload([x]))), wait(MAIN.stockWait)]); await (stage.gate ? stage.gate(id, id === 'fabric' ? goods : undefined) : prove(order)); if (alive === G.run) G.waiting = false; const ms = Math.round(performance.now() - T0); if (ms > 60) log('event', 'waited', id + ' ' + ms + ' мс');
}
function stock() {
  return stocking ||= (async () => {
    const { M, stage } = ctx, T0 = performance.now(), order = core.draftOrder(G.save) || core.nextOrder(G.save), open = [...core.unlocked(G.save)].filter(artOf), need = shelfOf(order), since = () => Math.round(performance.now() - T0) + ' мс после титула';
    const who = CLIENTS.map((c) => c.id).sort((a, b) => (b === order?.client) - (a === order?.client)), page = (list) => list.map((f) => later(() => file(f))), goods = (list) => Promise.all(list.map((id) => later(() => M.preload([id]))));
    page(['ui/curtain.webp', 'heroines/' + who[0] + '/portrait.webp', ...(order ? [...order.wishes.map((id) => 'ui/wish_' + id + '.webp'), 'plates/' + order.scene + '.webp'] : []), ...(G.save.album.length ? POST : [])]);   // занавес, портрет, медали и марка письма, почта — первое, что откроет «Играть»
    const first = goods(need), gift = order?.start ? wear({ fabric: {}, ...order.start }).filter((id) => !need.includes(id)) : [], rest = goods([...new Set([...gift, ...open])].filter((id) => !need.includes(id)));   // лоток первого шага → приданое → остальное открытое
    const tail = [() => file('plates/table.webp'), ...[order?.scene, ...SCENES.map((x) => x.id)].filter((id, i, a) => id && a.indexOf(id) === i).map((id) => () => stage.fetch(id))].map(later);   // стол, место выхода, остальные места
    tail.push(...page([...who.slice(1).map((id) => 'heroines/' + id + '/portrait.webp'), 'ui/gazette.webp', ...POST]));
    await first; log('event', 'shelf', since()); const proved = prove(order); stage.gate?.('fabric', need).then(() => { G.primed = true; log('event', 'primed', since()); }); await Promise.all([rest, proved]); G.stocked = true; G.waiting = false;
    M.thumbsReady().then(() => { G.calm = true; G.quiet = clock() + MAIN.settle; }); log('event', 'stocked', since()); Promise.all(tail).then(() => log('event', 'all.loaded', since()));
  })();
}
async function boot() {
  const T0 = performance.now(), marks = []; let prev = T0; const mark = (name) => { const n = performance.now(); marks.push(name + ' ' + Math.round(n - prev)); prev = n; };
  const w = frame.clientWidth, h = frame.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, MAIN.dprMax);
  G.save = readSave(); window.name = ''; if (hash.has('reset')) { wipe(); G.save = core.newSave(); } if (hash.has('unlock')) G.save.unlockAll = true; G.mute = [...hash].some((x) => x.startsWith('step=')) && !hash.has('lessons');
  const audio = ctx.audio = createAudio(), ui = ctx.ui = createUI({ root: document.getElementById('ui'), audio, haptic, M: null, core, save: G.save });
  ui.onTag = (id) => { try { step?.wish?.(id); } catch (e) { console.error(e); } };   // открыт ярлык пожелания — шаг показывает, где оно исполняется
  ui.worn = () => ({ dress: ctx.garment.state === 'none' ? null : ctx.garment.dress, open: core.unlocked(G.save, G.order) });      // что на ней и что открыто — по этому ядро считает совет
  ui.onPicture = (v) => F.mode(v); ctx.coach = ui.coach = createCoach({ root: frame, audio, haptic }); ui.learn = ctx.learn; if (hash.has('perf')) createStrip(frame, meter, () => 'картинка/ткань ' + F.label + ' · ' + size);
  const load = (k) => ui.loading?.(k); load(.04);
  // Титул ждёт только своё: клиентку, её платье и мастерскую. Всё остальное едет после него — stock().
  const jumpTo = jumpOrder(), who = jumpTo?.client || host();
  for (const f of ['plates/plates.json', 'plates/atelier.webp', ...['fit.json', 'model.glb'].map((x) => 'heroines/' + who + '/' + x), ...(jumpTo ? [] : wear(dressForTitle()).map(artOf).filter(Boolean))]) file(f); mark('ui');
  const plan = F.plan({ reset: hash.has('reset') }), stage = ctx.stage = await createStage({ canvas: cv, w, h, dpr, rung: plan.rung }); stage.calm = ctx.calm; size = ''; fit(); load(.3); mark('stage');
  const M = ctx.M = await createMaterials(stage); ui.M = M; load(.4); mark('materials');
  await useHeroine(who); load(.75); mark('heroine');
  const garment = ctx.garment = createGarment({ stage, M, heroine: ctx.heroine }); stage.root.add(garment.group); if (garment.ready) await garment.ready; load(.85); mark('garment');
  const twirl = createTwirl(ctx); titleStep = { pointer: twirl.pointer, update: twirl.update, auto() {}, leave() { twirl.stop?.(); } };
  if (jumpTo) { await M.preload([...core.unlocked(G.save)]); for (const id of STEPS) steps[id] = MAKERS[id](ctx); proving = stocking = Promise.resolve(); G.stocked = G.calm = true; } else { await wearTitle(); worn = true; for (const id of STEPS) steps[id] = MAKERS[id](ctx); } mark('dress');   // шаги — здесь, под заставкой: на титуле их сборка рвала бы кадр
  await stage.setScene('atelier', { dur: 0 }); load(.95); mark('scene'); await stage.warm(jumpTo ? undefined : 'title'); mark('warm');
  G.ready = true; logic(0, clock()); mark('step'); draw(); load(1); mark('frame'); meter.mark('ready'); F.start(stage, garment, G.save.settings?.picture);
  await new Promise((r) => setTimeout(r, 60)); load(null); window.__ready = true; G.readyAt = clock(); log('event', 'ready', size + ', ' + Math.round(performance.now() - T0) + ' мс: ' + marks.join(', '));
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
  state() { return { screen: G.screen, order: G.order?.id || null, step: G.stepId, dress: ctx.garment ? structuredClone(ctx.garment.dress) : null, res: G.res, coins: G.save?.coins, done: G.save?.album.length, tier: ctx.stage?.q.tier, rung: F.rung, load: F.load, ms: +F.ms.toFixed(1), still: F.still, size, unlockAll: !!G.save?.unlockAll }; },
  play(n = 1) { return playOrder(ORDERS[clamp(n - 1, 0, ORDERS.length - 1)]); },
  goto(name, n) {
    G.mute = !hash.has('lessons');
    if (STEPS.includes(name)) { const o = ORDERS[clamp((n || G.order?.n || 1) - 1, 0, ORDERS.length - 1)]; return playOrder(o, { step: STEPS.indexOf(name), dress: name === STEPS[0] ? null : core.sampleDress(o) }); }
    if (name === 'title') return title(); if (name === 'settings') return settings(false); if (name === 'album') return ask('album', { items: albumItems() }, 'back');
    if (name === 'order') return playOrder(ORDERS[clamp((n || 1) - 1, 0, ORDERS.length - 1)]);
    if (name === 'show') { stockShow(); return playShow(core.show(G.save)); } if (name === 'morning') return morning(() => true);
    if (name === 'result') { const o = ORDERS[clamp((n || 1) - 1, 0, ORDERS.length - 1)], d = core.sampleDress(o); return ask('result', { order: o, res: core.evaluate(d, o), dress: d, photo: null, coins: G.save.coins, opened: o.opens }, 'next'); }
    return 'экраны: title order result album settings morning show ' + STEPS.join(' ');
  },
  drive(sec = 1) { F.drive(sec); return G.screen; },
  /** Цифры для чек-листа (PERF.md): путь до первого ответа, касания, паузы по экранам. perf('last') — прошлый сеанс. */
  perf(which) { return which === 'last' ? meter.last() : meter.report(); },
  /** Ступень картинки и ткани руками; pause('ad') · resume('ad') — реклама и всё, что накрывает игру. */
  rung(i, load) { F.set(i, load); return F.label; }, pause(why = 'ad') { F.stop(why); }, resume(why = 'ad') { F.go(why); }, frame: F, meter,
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
boot().catch((e) => { console.error(e); window.__ready = true; rescue.fail(e); });
if (query.get('speed')) G.speed = clamp(+query.get('speed') || 1, 0, 4);
