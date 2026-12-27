// show.js — показ, финал линии. Примерка: три выхода, внизу снимки альбома — тап, и платье уже на живой девушке. Подиум: темнота, луч, шаг на каждый удар, твирл, кадр.
// createFitting(ctx) → { enter({ exits, album: [{ id, dress, photo, client }] }) → { picks: [id×3] }, pointer, update, auto, leave }
// createShow(ctx)    → { enter({ exits, dresses: [×3], got: [×3] }) → { photos: [dataURL×3] }, pointer, update, auto, leave }
// Свет, луч и вспышки — у сцены (stage.dark, stage.spot, fx.flashes), удары — у звука (audio.beat). Чего ещё нет, без того показ идёт дальше; темноту заменяет своя вуаль.
import * as THREE from 'three';
import { clamp, damp, lerp, log } from '../util.js';
import { TWIRL, createFlirt, createTwirl, createTimers, createSpeed, pxPerRad } from './twirl.js';
import { createSnap } from './snap.js';
import { bodySpot, createSparks, createTalk, midOf, missing, nod, onSeal, spotOf, warmth } from './fabric.js';
import { onSkirt } from './reveal.js';
import { createTutor } from '../coach.js';

/** Примерка. Секунды, радианы. */
const FIT = {
  open: .45,           // мастерская загорается
  off: .13, on: .34,   // свет мигнул — и на её месте другая
  dim: [.55, .09, .24], // примерка: пока платье кроится, свет чуть присел — насколько, за сколько, обратно, с
  sway: [.46, 1.35],   // надела — качнула юбкой туда-обратно: рад, с
  judge: .5,           // глянула на себя — и лицо отвечает
  cheer: .7,           // в точку: ещё через столько радуется вся
  miss: 2.1, oops: .5,            // мимо: столько лицо растеряно, дальше вежливо ждёт; тогда же — метки на снимках, что ей подойдут
  learn: 1,            // первая в жизни примерка: через столько рука покажет на снимок
  view: { zoom: .92, y: -.30 }, // кадр «в рост» мельче и выше: и самый длинный подол — над портретами
};
/** Строка над снимками, пока ничего не выбрано. */
const ASK = { ru: 'Что ей надеть?', en: 'What will she wear?' };
/** Удар — он же шаг: 112 в минуту. */
const B = 60 / 112;
/** Метры: длина шага и последний, приставной, — с ним она встаёт ровно в нуле (heroine.js, stopStep). */
const PACE = { step: .58, last: .29 };
/** Подиум. Удары — счётом, остальное — секунды. */
const GO = {
  steps: [8, 4, 4], quick: 4,  // шагов от луча до края: первую ждут, следующие начинают ближе к рампе; у бота
  blind: 1,                    // ещё столько — в темноте: луч застаёт её на ходу
  open: 4,                     // первый выход: столько ударов зал ждёт
  hush: .35, lead: .24,        // мастерская гаснет · платье улеглось, можно идти
  off: .06, on: .13,           // свет гаснет на удар и загорается
  wait: 10, spin: 7.4,         // ударов у края без взмаха — кружится сама; рад/с
  learn: [2, 20],              // первый в жизни подиум: через столько ударов у края рука покажет взмах; сама закружится позже
  catch: [.12, 1.6],           // пик: время почти стоит, она в рамке — скорость, секунды
  open1: [.85, .45],           // рамка сходится, когда она ближе к лицу, чем на столько рад, и рука его открыла; но ждёт не дольше
  slop: 12, press: .09,        // px — палец ушёл дальше: это новый взмах; лежит столько — снимаем, не дожидаясь отрыва
  verdict: .46,                // с после снимка: глаз отошёл от вспышки — и зал отвечает на медали у рампы
  click: .5,                   // с: чаще зал на касания не щёлкает
  long: 9,                     // с от первого взмаха: дальше показ не ждёт, рамка открывается сама
  land: 1.5, spun: 2.6,        // с: после снимка доворачивается лицом — на первый же сильный удар не раньше; рад/с — медленнее остановится сама
  seal: 1.8, face: 1.5, patient: 3.2,   // финал, с: печать «дальше» — когда отгремело и она поклонилась · ещё кружится — столько докручивается лицом к залу · дольше печать поклона не ждёт
};
/** Камера встречает низко и идёт за ней; у каждой чуть своя сторона, м. Взгляд — внутри нарисованного задника (reveal.js). */
const LOW = { pos: [0, .50, 5.6], at: [0, .627, 0], fov: 27.4 }, MEET = { pos: [0, .57, 5.5], at: [0, .65, 0], fov: 28.4 }, SIDE = { iris: .2, yuna: 0, amara: -.2 };
/** Шаг у всех один — музыкальный. Характер виден у края: [удар, что, значение, за сколько секунд]. look — куда по залу, м вбок; 0 — на нас. */
const ACTS = {
  iris:  [[0, 'face', 'joy', .2], [0, 'play', 'wave', .3], [0, 'look', -2], [2, 'look', 2], [4, 'look', 0], [5, 'play', 'idle2', .4]],
  yuna:  [[0, 'face', 'neutral', .1], [0, 'play', 'pose1', .16], [2, 'play', 'pose2', .16], [4, 'play', 'pose1', .16], [6, 'face', 'smile', .3], [6, 'play', 'idle', .3]],
  amara: [[0, 'face', 'smile', .6], [1, 'look', -1.8], [3.5, 'look', 1.8], [6, 'look', 0], [6, 'face', 'joy', .8], [6, 'play', 'pose3', .9]],
};
/** Последняя поза: какая, за сколько секунд, сколько ударов стоит до темноты. Ради Амары свет ждёт. */
const LAST = { iris: ['wave', .28, 2], yuna: ['pose1', .16, 2], amara: ['pose3', .6, 4] };
const NIGHT = '#0d0412';

const V3 = () => new THREE.Vector3(), needs = (d) => [...new Set([...Object.values(d.fabric || {}), ...(d.trims || []).map((x) => x.kind), ...(d.decor || []).map((x) => x.kind)])];
/** Где она на подиуме за t секунд до остановки: каждое касание пола — ровно на удар. */
const spotAt = (t) => (t >= B ? -PACE.last - PACE.step * (t / B - 1) : -PACE.last * Math.max(0, t / B) ** 2);

/** Темнота. Сцена гаснет сама, интерфейс остаётся; сцена так ещё не умеет — закрываем кадр вуалью. Время — с первого кадра после просьбы. */
function createDark(ctx) {
  let veil = null, k = 0, a = 0, b = 0, t0 = -1, dur = 0;
  function put(v) {
    k = v; if (ctx.stage.dark) { ctx.stage.dark(v); return; }
    if (!veil && v > 0) { veil = document.createElement('div'); veil.style.cssText = `position:absolute;inset:0;background:${NIGHT};pointer-events:none`; ctx.ui.root.prepend(veil); } if (veil) veil.style.opacity = v.toFixed(3);
  }
  return {
    get k() { return k; },
    to(v, sec) { a = k; b = v; t0 = -1; dur = sec; if (!(sec > 0)) put(v); },
    update(now) { if (k === b) return; if (t0 < 0) t0 = now; const u = clamp((now - t0) / dur); put(u < 1 ? lerp(a, b, u) : b); },
    clear() { a = b = 0; if (k) put(0); veil?.remove(); veil = null; },
  };
}
/** Сетка ударов. Сильные доли считаем от первого удара музыки, фазу каждый раз сверяем с тем, что слышно. */
function createMetre(ctx) {
  let zero = 0; const next = (now) => now + (ctx.audio?.beat?.() ?? B - now % B);
  return {
    start(now) { zero = next(now); },
    /** Удар не раньше, чем через after секунд; every — какой: 1 — любой, 2 — через один, 4 — первый в такте. */
    at(now, after = 0, every = 1) { const b = next(now); zero = b - Math.round((b - zero) / B) * B; return zero + Math.ceil((now + after - zero) / B / every - 1e-3) * every * B; },
  };
}

// ───────────────────────────── примерка ─────────────────────────────
export function createFitting(ctx) {
  const twirl = createTwirl(ctx, { base: 'full', shy: true }), timers = createTimers(), talk = createTalk(ctx), sparks = createSparks(ctx), dark = createDark(ctx), W = V3(), S = { x: 0, y: 0 };
  let run = 0, done = null, exits = [], album = [], picks = [], cur = -1, want = 0, busy = false, later = null, mood = 0, clock = 0, since = -1, plan = null, stamp = '';      // since — с какой секунды она стоит перед нами, ставит первый же кадр: до него часы ещё прошлые; cur — кто перед нами; want — кого позвали; mood — какая по счёту примерка: прежний ответ лица уже не нужен
  const card = (id) => album.find((a) => a.id === id), rate = (i, id) => ctx.core.fits(card(id).dress, exits[i].wish), finish = (r) => { const f = done; done = null; f?.(r); };

  /** Полка, портреты и печать — по тому, кого позвали и что уже выбрано. */
  function paint() {
    const { ui } = ctx, bare = [1, 2, 0].map((d) => (want + d) % 3).find((i) => !picks[i]);
    ui.chips(exits.map((x, i) => ({ id: 'exit' + i, icon: { portrait: x.client }, on: i === want, done: picks[i] ? rate(i, picks[i]).got : 0 })), (id) => { const i = +id.slice(4); if (i !== want || cur < 0) call(i); });
    ui.tray({ items: album.map((a) => { const i = picks.indexOf(a.id); return { id: a.id, thumb: a.photo || undefined, dress: a.dress, on: i === want, tag: i >= 0 && i !== want ? exits[i].client : '' }; }), ask: ASK, onPick: pick });
    ui.next({ enabled: !!picks[want], icon: bare == null ? 'check' : 'next', onTap: () => { tutor.done('next'); if (bare == null) finish({ picks: [...picks] }); else call(bare); } });
  }
  /** Слово выхода и булавка на ленточке. wait — медаль нальётся, когда долетит искра. */
  function ribbon(wait = false) { const id = picks[cur], f = id ? rate(cur, id) : { got: 0 }; ctx.ui.wishes({ wishes: [exits[cur].wish] }, [wait ? Math.min(.5, f.got) : f.got], [f.at]); return f; }

  /** Другая девушка: свет мигнул — и на её месте следующая, в своём платье или ещё в боди. */
  async function call(i) {
    want = i; paint(); if (busy) return; busy = true; const r = run; mood++; talk.hush();
    while (want !== cur) {
      const to = want, first = cur < 0; if (!first) { dark.to(1, FIT.off); await timers.wait(FIT.off + .03); if (r !== run) return; }
      try { await ctx.swap(exits[to].client, (card(picks[to]) || album[0]).dress); } catch (e) { log('event', 'swap.fail', e?.message); } if (r !== run) return;
      if (!picks[to]) ctx.garment.setState('none', { dur: 0 }); cur = to; twirl.stop(); ctx.stage.rig.shot('full', { dur: 0, ...FIT.view }); const h = ctx.heroine; h.look(null); h.play('idle', { fade: 0 }); h.face('smile', 0); talk.begin({ id: 'show-' + exits[to].wish, client: exits[to].client }); ribbon(); if (want === cur) dark.to(0, first ? FIT.open : FIT.on);
    }
    busy = false; since = -1; if (later) { const id = later; later = null; pick(id); }
  }
  /** Тап по снимку: платье тут же на ней. Занято другим выходом — меняются. */
  function pick(id) {
    if (!card(id)) return; if (busy) { later = id; return; } if (picks[cur] === id) { twirl.sway(...FIT.sway); return; }
    const i = picks.indexOf(id); if (i >= 0) picks[i] = picks[cur]; picks[cur] = id; tutor.done('fit'); log('event', 'fit', exits[cur].client + '=' + id + (i >= 0 ? ', обмен' : '')); paint(); wear(id);
  }
  async function wear(id) {
    const r = run, n = ++mood, ok = () => r === run && n === mood, d = structuredClone(card(id).dress), [dim, off, on] = FIT.dim; talk.hush(); await ctx.M?.preload?.(needs(d)); if (!ok()) return; dark.to(dim, off); await timers.wait(off + .02); if (!ok()) return; await ctx.garment.prepare?.(d, { state: 'sewn' }); if (!ok()) return; dark.to(0, on); const { garment, stage, audio } = ctx, h = ctx.heroine;      // похвала прежнему платью больше не висит
    garment.setDress(d); garment.setState('sewn', { dur: 0 }); if (twirl.mode === 'rest') { twirl.sway(...FIT.sway); h.look(null); h.play('look', { fade: .28 }).then(() => { if (ok()) h.play('idle'); }); }
    audio?.play('whoosh', { gain: .55, rate: 1.1 }); ctx.haptic?.('tick'); W.setFromMatrixPosition(h.bones.hips.matrixWorld); stage.fx.sparkle(W, { n: 26, size: 1.1, spread: .45, speed: .5, life: .9 }); const f = ribbon(true); timers.after(FIT.judge, () => { if (ok()) judge(f, ok); });
  }
  /** Ответ лица: в точку — радость и искра к медали; почти — улыбка тем шире, чем ближе; мимо — ойкнула и вежливые слова. */
  function judge(f, ok) {
    const h = ctx.heroine; if (f.got < 1) { ribbon(); const word = missing(exits[cur].wish, f.at); if (f.got) h.face(warmth(exits[cur].wish, f.at) ?? 0, .35); else { h.face('oops', .12); timers.after(FIT.oops, () => { if (ok()) h.face('neutral', .5); }); } if (word) talk.quick(word, FIT.miss); else talk.say('calm'); timers.after(FIT.oops, () => { if (ok() && !busy) ctx.ui.point?.(exits[cur].wish); }); return; }
    ctx.ui.point?.(null); h.face('joy', .22); talk.wish(exits[cur].wish); ctx.haptic?.('pop'); ctx.stage.project(W.set(0, 1, .16), S); sparks.fly(exits[cur].wish, S.x, S.y, clock, () => { if (!ok()) return; ribbon(); ctx.audio?.play('heart'); ctx.haptic?.('pop'); });
    timers.after(FIT.cheer, () => { if (ok() && twirl.mode === 'rest') h.play('happy', { fade: .25 }).then(() => { if (ok()) { h.play('idle'); h.face('smile', .6); } }); });
  }
  /** Сколько снизу закрыто лотком, px: твирл держит кадр над ним. */
  function shelf() { const top = ctx.ui.root.querySelector('.l-tray')?.getBoundingClientRect(), all = ctx.ui.root.getBoundingClientRect(); return top?.height ? clamp(all.bottom - top.top, 0, ctx.stage.h * .5) : 0; }

  /** Бот: лучшие разные платья на три слова. */
  function best() {
    const s = exits.map((_, i) => album.map((a) => rate(i, a.id).got)), n = album.length; let top = -1, out = [0, 1, 2];
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (b !== a) for (let c = 0; c < n; c++) if (c !== a && c !== b && s[0][a] + s[1][b] + s[2][c] > top) { top = s[0][a] + s[1][b] + s[2][c]; out = [a, b, c]; }
    return out.map((i) => album[i].id);
  }
  /** Рука на снимке, который подходит слову лучше всех видимых: тронь — и платье на ней. Медаль отзывается, она оборачивается. */
  function trying() {
    const seen = (id) => { const b = spotOf(ctx, `.l-tray .cell[data-id="${id}"]`); return !!b && b.x > -2 && b.x + b.w * .7 < ctx.stage.w; }, free = album.filter((a) => !picks.includes(a.id) && seen(a.id)), top = best()[cur], id = free.some((a) => a.id === top) ? top : free.sort((a, b) => rate(cur, b.id).got - rate(cur, a.id).got)[0]?.id; if (!id) return null;
    const cell = () => spotOf(ctx, `.l-tray .cell[data-id="${id}"]`, 2, 8), row = () => { const b = cell(); return b && { x: -20, y: b.y - 4, w: ctx.stage.w + 40, h: b.h + 8, r: 14 }; }; return { id: 'fit', key: cur + id, seen: () => seen(id), hand: 'tap', path: () => { const b = cell(); return b && [midOf(b)]; }, light: () => [row(), spotOf(ctx, '.wish', 6, 20), bodySpot(ctx, .02, 1.74, .3)].filter((b) => b), live(k, phase) { if (phase === 'move' && k > .5) { if (plan && !plan.told) { plan.told = true; nod(ctx, exits[cur].wish); twirl.sway(.24, 1.2); } } else if (phase === 'in' && plan) plan.told = false; } };
  }
  /** Что показать сейчас. undefined — девушки меняются. */
  function lesson() {
    if (!done) return null; if (busy || cur < 0 || want !== cur || twirl.mode !== 'rest') return undefined; if (picks[cur] && (rate(cur, picks[cur]).got >= 1 || !album.some((a) => !picks.includes(a.id) && rate(cur, a.id).got >= 1))) return onSeal(ctx); if (since < 0 || clock - since < FIT.learn) return null;      // мимо, а подходящее платье свободно — рука зовёт не дальше, а к нему
    const key = [cur, ...picks].join(); if (stamp !== key || plan && !plan.seen()) { stamp = key; plan = trying(); } return plan;      // полку пролистали — рука и свет переходят на снимок, который виден
  }
  const tutor = createTutor(ctx, lesson);
  return {
    twirl,
    enter(p) {
      run++; stamp = ''; plan = null; tutor.begin(); exits = p.exits; album = p.album; picks = exits.map(() => null); cur = since = -1; busy = false; later = null; timers.clear(); twirl.reset(); twirl.zoom = FIT.view.zoom; const { stage, ui, audio } = ctx;
      ui.steps(null); ui.wishes(null); stage.root.visible = true; dark.to(1, 0); stage.spot?.(0); stage.setScene('atelier', { dur: 0 }); audio?.music?.('atelier'); stage.prepare?.('runway'); audio?.warm?.('runway');      // подиум — пока выбирают
      const result = new Promise((res) => { done = res; }); call(0); return result;
    },
    pointer(type, x, y, now, lost) { if (busy || cur < 0) return; if (type === 'down') twirl.foot = shelf(); twirl.pointer(type, x, y, now, lost); },
    update(dt, now) { clock = now; if (since < 0 && !busy) since = now; timers.update(now); tutor.update(now); dark.update(now); talk.update(now); sparks.update(now); if (!busy) twirl.update(dt, now); },
    async auto() {
      tutor.stop(true); const r = run, ids = best(), free = async () => { while (r === run && busy) await timers.wait(.05); };
      for (let i = 0; i < 3; i++) { if (i) call(i); await free(); if (r !== run) return; pick(ids[i]); await timers.wait(.8); if (r !== run) return; } finish({ picks: [...picks] });
    },
    leave() { run++; mood++; done = null; busy = false; later = null; tutor.stop(); timers.clear(); sparks.clear(); talk.hush(); twirl.stop(); dark.clear(); const { ui } = ctx; ui.tray(null); ui.chips(null); ui.next(null); ui.wishes(null); ctx.heroine?.look(null); },
    get state() { return { cur, picks: [...picks], busy, dark: dark.k }; },
  };
}

// ───────────────────────────── подиум ─────────────────────────────
export function createShow(ctx) {
  const twirl = createTwirl(ctx, { base: 'reveal', lesson: 'edge2' }), snap = createSnap(ctx), timers = createTimers(), dark = createDark(ctx), metre = createMetre(ctx), speed = createSpeed(), flirt = createFlirt(ctx), sparks = createSparks(ctx), cp = V3(), ca = V3(), gaze = V3(), still = V3(), W = V3(), S = { x: 0, y: 0 };
  // off → load (мастерская гаснет) → [ dark (за темнотой меняется девушка) → cue (ждём удара) → walk (шаг на удар) → edge (поза, твирл, рамка) → shot (снято, докручивается) ] ×3 → bow (все огни)
  let run = 0, phase = 'off', done = null, exits = [], dresses = [], got = [], photos = [], k = 0, bot = false, clock = 0, px = 100;
  let t1 = 0, tOn = 0, tStop = 0, tOut = 0, tPose = 0, tSwipe = 0, tSeal = 0, spins = 0, tFlash = 0, going = false, lit = false, set = false, rung = false, early = 0, acts = [], soon = null, held = null, slowed = false, posed = false, bowed = 0, crowd = null, hum = 0, humTo = 0, flick = 0, bill = null, tClick = -9;      // bill — объявление у рампы: кто идёт и с каким словом
  const paces = () => (bot ? GO.quick : GO.steps[k] ?? GO.quick);      // шагов у этого выхода
  const who = () => exits[k].client, last = () => k >= exits.length - 1, finish = () => { const f = done; done = null; if (f) { snap.take(); f({ photos: [...photos] }); } };
  const free = (c, dur) => { const x = SIDE[who()] || 0; ctx.stage.rig.free(cp.set(c.pos[0] + x, c.pos[1], c.pos[2]), ca.set(...c.at), c.fov, dur); };
  /** Вспышки из зала: n — сколько, loud — затворы, 0…1. */
  function flash(n, loud = 0) { ctx.stage.fx.flashes?.(n); if (loud) ctx.audio?.play('shutter', { gain: loud }); }
  const gesture = (name) => (name === 'wave' && !ctx.heroine.can?.('wave') ? 'pose2' : name);
  function act([, what, v, sec]) { const h = ctx.heroine; if (what === 'play') h.play(gesture(v), { fade: sec }); else if (what === 'face') h.face(v, sec); else h.look(v ? gaze.set(v, 1.55, 2) : null); }

  function enter(p) {
    const r = ++run, { stage, ui, audio } = ctx; exits = p.exits; dresses = p.dresses; got = p.got || exits.map(() => 1); photos = exits.map(() => null); phase = 'load'; k = 0; bot = false; timers.clear(); twirl.reset(); snap.clear(); soon = held = null; hum = 0; humTo = .3; flick = 0;
    tutor.begin(); ui.tray(null); ui.chips(null); ui.next(null); ui.wishes(null); ui.steps(null); const result = new Promise((res) => { done = res; });
    twirl.onPeak = (_, sec) => { humTo = 1; timers.after(1.6, () => { humTo = .4; }); if (sec && twirl.hunt) offer(sec); }; dark.to(1, GO.hush); audio?.music?.(null); stage.prepare?.('runway'); audio?.warm?.('runway');
    timers.after(GO.hush + .05, async () => { await stage.setScene('runway', { dur: 0 }); if (r !== run) return; stage.spot?.(0); stage.fx.ambient('dust'); ctx.garment.wind?.(still, 0); crowd = audio?.loop?.('crowd') || null; dress(0); });
    return result;
  }
  /** В темноте: следующая девушка в своём платье встаёт в глубине. */
  async function dress(i) {
    const r = run; k = i; phase = 'dark'; bill = ctx.ui.bill?.({ client: exits[i].client, wish: exits[i].wish }) || null; flirt.stop(); lit = going = set = posed = rung = false; early = tOut = tPose = tSwipe = 0; soon = held = null; acts = [];
    try { await ctx.swap(exits[i].client, dresses[i]); } catch (e) { log('event', 'swap.fail', e?.message); } if (r !== run) return;
    const h = ctx.heroine; twirl.stop(); twirl.hunt = GO.catch; h.look(null); h.group.rotation.set(0, 0, 0); h.group.position.set(0, 0, spotAt((paces() + GO.blind) * B)); h.play('idle', { fade: 0 }); h.face(who() === 'yuna' ? 'neutral' : 'smile', 0); twirl.strew('runway'); free(LOW, 0); phase = 'cue';
  }
  /** Назначить удары: первый шаг ещё в темноте, луч — на сильную долю, дальше — на ближайшую: темнота между выходами короткая; у края — ровно через восемь шагов. */
  function cue(now) {
    const first = !k; if (first) { ctx.audio?.music?.('runway'); metre.start(now); } tOn = metre.at(now, Math.max(GO.lead + GO.blind * B, first && !bot ? GO.open * B : 0), first && !bot ? 4 : 1); t1 = tOn - GO.blind * B; tStop = tOn + paces() * B; tFlash = first ? now + .6 : tOn; phase = 'walk'; log('event', 'exit', `${k + 1} ${who()} луч через ${(tOn - now).toFixed(2)} с`);
    ctx.audio?.play('dark', { after: tOn - now, gain: .5, rate: 1.4 });      // рубильник: луч загорелся
  }
  function light() { lit = true; dark.to(0, GO.on); ctx.stage.spot?.(1); free(MEET, tStop - clock); flash(3, .5); humTo = .5; }
  /** Дошла — ровно на удар. Управление у пальца. */
  function arrive(now) {
    phase = 'edge'; ctx.heroine.group.position.z = 0; flirt.stop(); ctx.stage.rig.shot('reveal', { dur: 2.2 }); flash(5, .8); humTo = .8; tFlash = tStop + 2 * B; if (early) { ctx.heroine.play('idle', { fade: .25 }); twirl.kick(early, now); tutor.done('edge2'); } else acts = ACTS[who()].map((a) => a);
  }

  // ───────────── кадр ─────────────
  function offer(sec) { if (phase !== 'edge') return; soon = { till: clock + sec - .05, by: clock + GO.open1[1], n: twirl.swipes }; held = null; ctx.heroine.face('joy', sec + .6); flash(4, .5); }
  /** Махнул ещё раз поверх рамки — крутим дальше, следующий пик снова ловим. */
  function miss() { snap.shut(); bill?.show(true); held = soon = null; ctx.slow?.(1, 0); }
  /** tap — поймал игрок; не поймал — этот же кадр берут фотографы. */
  function shoot(tap) {
    const i = k, r = run; phase = 'shot'; bill?.show(false); soon = held = null; twirl.hunt = null; slowed = true; ctx.slow?.(GO.catch[0], .3); ctx.audio?.play(tap ? 'camera' : 'shutter', { gain: 1 }); ctx.haptic?.(tap ? 'pop' : 'tick'); log('event', 'shot', `${i + 1} ${tap ? 'поймал' : 'сам'}`);
    snap.shoot(clock).then((u) => { if (r !== run) return; photos[i] = u; if (u) snap.mini(u, i); });
  }
  /** Зал отвечает платью: попала в слово — гремит, и искра с платья наливает её медаль у рампы; нет — хлопает вежливо и спорит, медаль качает головой. */
  function hall() {
    const g = got[k] ?? 1, b = bill, r = run; flash(4 + Math.round(6 * g), .5 + .5 * g); ctx.audio?.play('applause', { gain: .35 + .6 * g }); humTo = .7 + .3 * g; if (!b) return;
    timers.after(GO.verdict, () => { if (r !== run) return; b.show(true); if (g <= 0) return b.answer(0); ctx.stage.project(W.set(0, 1, .16), S); sparks.fly(b.medal, S.x, S.y, clock, () => { if (r !== run) return; b.answer(g); if (g >= 1) ctx.audio?.play('heart'); ctx.haptic?.('pop'); }); });
  }
  /** Снято: довернуться лицом ровно на удар, встать в последнюю позу — и темнота. */
  function land(now) { tPose = metre.at(now, GO.land, 2); tOut = tPose + (last() ? 2 : LAST[who()][2]) * B; spins = twirl.swipes; if (Math.abs(twirl.omega) > GO.spun) twirl.face(tPose - now - .08); }
  /** Свет гаснет на удар; следующая выходит из темноты. */
  function out() { const r = run; dark.to(1, GO.off); ctx.stage.spot?.(0); ctx.audio?.hush?.('applause', .3); humTo = .3; phase = 'dark'; timers.after(GO.off + .04, () => { if (r === run) dress(k + 1); }); }
  /** Финал: все огни, поклон, овация по тому, как попали в слова. */
  function bow() {
    phase = 'bow'; ctx.ui.bill?.(bill = null); const h = ctx.heroine, all = got.reduce((s, g) => s + g, 0) / got.length, { stage, audio } = ctx; stage.spot?.(0); stage.rig.shot('reveal', { dur: 1.5 }); stage.fx.confetti(); flash(12, 1); audio?.hush?.('applause', .4); audio?.play('ovation', { gain: lerp(.15, 1, all) }); ctx.haptic?.('big'); humTo = 1; tFlash = clock + 2 * B;
    h.look(null); h.face('joy', .3); bowed = 0; tSeal = clock + (bot ? .7 : GO.seal); if (Math.abs(twirl.omega) > GO.spun) twirl.face(GO.face); if (all > .6) timers.after(1.3, () => stage.fx.confetti());
  }

  /** Кланяется, когда встала: последний твирл мог ещё докручиваться. Закружили посреди поклона — выпрямилась, второй раз не кланяется. */
  function curtsy() {
    const h = ctx.heroine, r = run; if (!bowed && twirl.mode === 'rest') { bowed = 1; h.play('curtsy', { fade: .3 }).then(() => { if (r === run && phase === 'bow' && bowed === 1) { bowed = 2; h.play('idle'); } }); } else if (bowed === 1 && twirl.mode !== 'rest') { bowed = 2; h.play('idle', { fade: .2 }); }
  }

  /** Что показать сейчас: у края — взмах по юбке, в финале — печать. */
  function lesson() { if (phase === 'bow') return tSeal ? null : onSeal(ctx); return phase === 'edge' && !twirl.swipes && clock > tStop + GO.learn[0] * B ? { ...onSkirt(ctx, twirl), id: 'edge2' } : null; }
  const tutor = createTutor(ctx, lesson);

  function pointer(type, x, y, now, lost) {
    if (phase === 'walk') { if (type === 'down') { speed.reset(); px = pxPerRad(ctx.stage); if (now - tClick > GO.click) { tClick = now; flash(3, .4); } } speed.add(x, now); if (type === 'up' && lit && !lost) { const v = speed.get(now, TWIRL.quick) / px; if (Math.abs(v) > TWIRL.flick) { early = v; flirt.go(Math.sign(v), now); } } return; }      // идёт под музыку, не торопим: касание — зал щёлкает; взмах — повела юбкой, а у края закружится
    if (phase === 'edge' && snap.on) {
      if (type === 'down') { held = { x, y, t: now }; return; } if (held) { if (type === 'up') { if (lost) held = null; else shoot(true); return; } if (Math.hypot(x - held.x, y - held.y) < GO.slop) return; const q = held; miss(); twirl.pointer('down', q.x, q.y, q.t); }
    }
    if (phase === 'edge' || phase === 'shot' || phase === 'bow') { const n = twirl.swipes; twirl.pointer(type, x, y, now, lost); if (twirl.swipes > n) tutor.done('edge2'); }
  }
  function update(dt, now) {
    if (phase === 'off') return; clock = now; timers.update(now); tutor.update(now); dark.update(now); sparks.update(now); hum = damp(hum, humTo, humTo > hum ? 2.6 : 1.1, dt); crowd?.set({ gain: hum }); const h = ctx.heroine;
    if (phase === 'cue') cue(now);
    if (phase === 'walk') {
      const left = tStop - Math.max(now, t1), z = spotAt(left); if (!going && now >= t1) { going = true; h.play('walk', { fade: .1 }); } h.group.position.z = z; flirt.update(now); if (!lit && now >= tOn - .008) light();
      if (going && !set && z > -.43) { set = true; h.play('idle', { fade: .45 }); } if (now >= tStop) arrive(now);
    }
    if (phase === 'edge') {
      if (twirl.mode === 'rest') { while (acts.length && now >= tStop + acts[0][0] * B) act(acts.shift()); if (!twirl.swipes && now > tStop + (ctx.learn?.need?.('edge2') ? GO.learn[1] : GO.wait) * B) twirl.kick(GO.spin, now); } else if (acts.length || !tSwipe) { acts.length = 0; tSwipe = now; h.look(null); h.play('idle', { fade: .2 }); }
      twirl.update(dt, now); if (tSwipe && !soon && !snap.on && twirl.swipes && now - tSwipe > GO.long) { tSwipe = now; ctx.slow?.(...GO.catch); offer(GO.catch[1]); }
      if (soon) { if (twirl.swipes !== soon.n) miss(); else if (Math.abs(twirl.off) < GO.open1[0] && snap.seen() || now > soon.by) { const { till } = soon; soon = null; bill?.show(false); snap.open(now, till - now); } }
      if (held) { if (now - held.t > GO.press) shoot(true); } else if (snap.on && now > snap.till) shoot(false);
    }
    if (phase === 'shot') {
      if (!snap.busy && slowed) { slowed = false; ctx.slow?.(1, 0); hall(); land(now); } twirl.update(dt, now);
      if (tOut && !posed && now >= tPose && twirl.swipes === spins && twirl.power < .2) { posed = true; const [name, sec] = LAST[who()]; h.play(gesture(name), { fade: sec }); flash(4, .5); }      // закружили ещё раз — темнота застанет её в полёте
      if (tOut && !rung && tOut - now < .4 && !last()) { rung = true; ctx.audio?.play('dark', { after: tOut - now }); }
      if (tOut && now >= tOut - .008) (last() ? bow : out)();
    }
    if (phase === 'bow') { twirl.update(dt, now); curtsy(); if (tSeal && now > tSeal && (bowed || now > tSeal + GO.patient)) { tSeal = 0; ctx.ui.next({ enabled: true, icon: 'check', onTap: () => { tutor.done('next'); finish(); } }); } }
    if (now > tFlash && (phase === 'walk' || phase === 'edge' || phase === 'bow')) { tFlash = now + 2 * B; flash(phase === 'bow' ? 6 : (phase === 'walk' && !lit ? 3 : 1) + flick++ % 3, phase === 'walk' && !lit ? .25 : .35); }      // зал снимает всё время, в темноте — нетерпеливее
    snap.update(now);
  }
  async function auto() {
    tutor.stop(true); bot = true; const r = run, till = async (f, sec) => { for (let i = 0; i < sec * 20 && r === run && !f(); i++) await timers.wait(.05); return r === run; };
    for (let i = 0; i < exits.length; i++) { if (!await till(() => k === i && phase === 'edge', 12)) return; twirl.auto(1); if (!await till(() => snap.on, 4)) return; await timers.wait(.25); if (r !== run) return; if (phase === 'edge') shoot(true); if (!await till(() => phase === 'bow' || k > i, 8)) return; }
    if (!await till(() => phase === 'bow' && bowed, 7)) return; await timers.wait(1.5); if (r === run) finish();
  }
  function leave() {
    run++; phase = 'off'; done = null; tutor.stop(); soon = held = null; acts = []; timers.clear(); sparks.clear(true); ctx.ui.bill?.(bill = null); snap.clear(); twirl.stop(); twirl.onPeak = twirl.hunt = null; ctx.slow?.(1, 0); crowd?.stop(); crowd = null; dark.clear(); const { stage, ui, audio, heroine: h } = ctx; stage.spot?.(0); ui.next(null); audio?.hush?.('ovation', .8); audio?.hush?.('applause', .4);
    if (h) { h.look(null); h.group.position.set(0, 0, 0); h.group.rotation.set(0, 0, 0); }
  }
  return { enter, pointer, update, auto, leave, twirl, snap, get phase() { return phase; }, get beats() { return { k, now: clock, t1, tOn, tStop, tPose, tOut, lit }; } };
}
