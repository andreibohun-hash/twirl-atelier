// reveal.js — выход: занавес, из глубины по одной линии идёт героиня, встаёт перед камерой, кланяется, кружится под пальцем.
// Снимок ловит игрок: на пике твирла время почти встаёт, вокруг неё сходится рамка (snap.js) — тап, и уходит именно этот кадр. Затвор внизу между рамками — запасной путь.
// Время выхода — игровое (createTimers): постановка одинаково идёт и вживую, и в прогоне drive().
import * as THREE from 'three';
import { damp, smooth } from '../util.js';
import { TWIRL, createTwirl, createTimers, createSpeed, pxPerRad } from './twirl.js';
import { createSnap } from './snap.js';
import { createTalk } from './fabric.js';

/** Числа постановки. Метры, секунды. */
const R = {
  from: 3.5,           // откуда выходит: дальше нарисован уже не пол, а даль
  walk: 1.16,          // м/с — шаг; клип ходьбы замедлен или ускорен под него
  stride: 1.16,        // м за полный цикл шага, если героиня не скажет своё (h.stride)
  soft: 0.75,          // последние метры — замедляется
  hurry: 1.5,          // провели пальцем раньше времени — идёт живее и закружится, едва дойдёт
  hintAfter: [1.2, 4], // остановилась — подсказка взмаха: в первом заказе и дальше, если палец молчит
  photoAfter: 9,       // кнопка камеры появляется и без твирла
  catch: [.12, 1.8],   // пик: время почти стоит, она в рамке — [скорость, секунды]
  teach: [.09, 2.5],   // первый в жизни кадр ловится дольше, с подсказкой
  open: [.85, .45],    // рамка сходится, когда она повернулась к нам ближе, чем на столько рад, и рука открыла лицо; с — но ждёт не дольше
  late: 0.2,           // столько из них — уже без рамки: тап, опоздавший на миг, ловит тот же кадр
  slop: 12,            // px — палец ушёл дальше: это новый взмах, а не снимок
  press: 0.09,         // палец лежит столько — снимаем, не дожидаясь отрыва
  near: [.5, .8],      // рад — настолько вполоборота для кнопки камеры всё ещё «лицом»: стоит; кружится — тогда снимает сразу
  pose: 0.42,          // кнопка, она стоит: успевает встать в позу
  turn: [.55, .3],     // кнопка, она отвернулась: успевает довернуться; время ещё не разогналось после рамки — подождём её, но не дольше
  cry: 0.8,            // оборотов — и у неё вырывается реплика
};
/** Камера встречает низко, широким объективом: героиня вырастает с трети экрана; дошла — камера поднимается в кадр «reveal».
 *  Числа держат взгляд внутри нарисованного задника: выше или ниже он начинает повторяться зеркально. */
const LOW = { pos: [0, .50, 5.6], at: [0, .627, 0], fov: 27.4 }, MEET = { pos: [0, .57, 5.5], at: [0, .65, 0], fov: 28.4 };
/** Воздух места: что летает и какой ветер ловит юбка — [м/с по x, по z, порывы]. */
const PLACE = { garden: ['petals', .26, .09, .08], opera: ['gold', 0, 0, 0], ball: ['fireflies', .12, 0, .05], winter: ['snow', .30, .12, .11], atelier: ['dust', 0, 0, 0] };
/** Позы для кнопки камеры. */
const POSES = ['pose1', 'pose2', 'pose3'], TEXT = { swipe: { ru: 'Проведите — она закружится', en: 'Swipe — and she twirls' }, snap: { ru: 'Ловите кадр!', en: 'Catch the shot!' } };

export function createReveal(ctx) {
  const twirl = createTwirl(ctx, { base: 'reveal' }), snap = createSnap(ctx), timers = createTimers(), talk = createTalk(ctx), speed = createSpeed(), cp = new THREE.Vector3(), ca = new THREE.Vector3(), gaze = new THREE.Vector3(), wind = new THREE.Vector3();
  // off → stage (занавес) → walk → play (поклон, твирл, на пике — рамка) → aim (кнопка камеры) → photo (вспышка, открытка)
  let run = 0, phase = 'off', t0 = 0, done = null, again = false, order = null, tutorial = false, crowd = null, hum = 0, humTo = 0, shown = false, hint = false, greet = false, early = 0, px = 100, clock = 0, due = 0, held = null, calm = -1, grace = -1, soon = null, posed = false, ready = false, slowed = false, url = null;
  const free = (c, dur) => ctx.stage.rig.free(cp.set(...c.pos), ca.set(...c.at), c.fov, dur), finish = (r) => { const f = done; done = null; f?.(r); };
  function noHint() { if (hint) { hint = false; ctx.ui.hint(null); } }

  function enter(p) {
    const r = ++run, { stage, ui, audio, heroine: h, garment } = ctx, alive = () => r === run; order = p.order; again = !!p.again; tutorial = !!p.tutorial; stage.root.visible = true; shown = posed = ready = hint = greet = false; early = 0; url = held = soon = null; calm = grace = -1; phase = 'stage'; timers.clear(); twirl.reset(); talk.begin(order);
    const result = new Promise((res) => { done = res; }), [, wx, wz, gust] = PLACE[order.scene] || PLACE.atelier; stage.prepare?.(order.scene); twirl.onPeak = (k, sec) => { humTo = .55 + .4 * k; timers.after(1.4, () => { humTo = .3; }); if (sec && twirl.hunt) offer(sec); };
    twirl.hunt = again && !p.retake ? null : tutorial ? R.teach : R.catch; snap.onAgain = retake; snap.onTake = take;
    if (again) { h.play('idle'); h.face('joy', .3); h.group.position.set(0, 0, 0); stage.rig.shot('reveal', { dur: .8 }); twirl.strew(order.scene); hear(.3); play(); return result; }
    ui.tray(null); ui.chips(null); ui.next(null); ui.hint(null);
    ui.curtain(async () => {
      await stage.setScene(order.scene, { dur: 0 }); if (!alive()) return; twirl.strew(order.scene); ui.wishes(null); ui.steps(null); audio?.music(order.scene); stage.fx.ambient((PLACE[order.scene] || [])[0] || null); garment.wind?.(wind.set(wx, 0, wz), gust);
      h.group.position.set(0, 0, -R.from); h.group.rotation.set(0, 0, 0); h.look(null); h.play('walk', { fade: 0, speed: R.walk / (h.stride || R.stride) }); h.face('smile', 0); free(LOW, 0); free(MEET, R.from / R.walk + .4); hear(.34); phase = 'walk';
    });
    return result;
  }
  /** Шёпот зала: громче — когда она остановилась и на пике твирла. */
  function hear(k) { humTo = k; hum = 0; if (!crowd) crowd = ctx.audio?.loop('crowd') || null; }
  /** Дошла: поклон или взгляд по сторонам, камера поднимается, управление уже у пальца. */
  function arrive() {
    const h = ctx.heroine; h.group.position.z = 0; play(); humTo = .85; timers.after(1.5, () => { humTo = .3; }); ctx.stage.rig.shot('reveal', { dur: 2.4 });
    if (early) { h.play('idle', { fade: .3 }); twirl.kick(early, t0); return; }
    greet = true; const r = run, over = () => { if (r !== run || !greet) return; greet = false; h.play('idle'); h.look(null); };
    if ((order.n || 0) % 2) h.play('curtsy', { fade: .3 }).then(over); else { h.play('idle', { fade: .35 }); timers.after(.25, () => { if (greet) h.look(gaze.set(-1.7, 1.5, 2)); }); timers.after(.95, () => { if (greet) gaze.set(1.7, 1.5, 2); }); timers.after(1.75, over); }
  }
  function play() {
    phase = 'play'; t0 = 0; const r = run; if (again) ctx.ui.next({ enabled: true, icon: 'check', onTap: () => finish({}) });
    timers.after(R.hintAfter[tutorial ? 0 : 1], () => { if (r !== run || phase !== 'play' || twirl.swipes || twirl.mode !== 'rest') return; const { w, h } = ctx.stage; hint = true; ctx.ui.hint({ kind: 'swipe', from: { x: w * .24, y: h * .6 }, to: { x: w * .76, y: h * .6 }, ...(tutorial && { text: TEXT.swipe }) }); });
  }
  const camera = () => { shown = true; ctx.ui.next(null); snap.offer(photo); };
  // ───────────── снимок ─────────────
  /** Пик: время почти встало. Взгляд не трогаем: на каждом обороте она сама держит зал. */
  function offer(sec) { if (phase !== 'play') return; soon = { till: clock + sec - R.late, by: clock + R.open[1], n: twirl.swipes }; held = null; noHint(); talk.hush(); ctx.heroine.face('joy', sec + .6); }
  /** Рука открыла лицо — рамка сошлась. Тап — и кадр пойман. */
  function frame() {
    const { ui, stage } = ctx, { till } = soon; soon = null; snap.open(clock, till - clock);
    if (tutorial && calm < 0) { hint = true; const f = { x: stage.w / 2, y: snap.button() }; ui.hint({ kind: 'tap', from: f, text: TEXT.snap }); }
  }
  /** Не поймал или махнул ещё раз — ничего страшного: крутится дальше. */
  function miss(late = 0) { snap.shut(); held = soon = null; calm = clock; grace = clock + late; noHint(); if (!late) ctx.slow?.(1, 0); if (!again) camera(); }
  /** Вспышка: уходит ровно тот кадр, что в рамке. */
  function shoot() {
    const r = run, { ui, audio } = ctx; phase = 'photo'; held = soon = null; ready = false; slowed = true; ctx.slow?.(R.catch[0], .3); calm = clock; noHint(); talk.hush(); ui.next(null); snap.offer(null); const job = snap.shoot(clock); audio?.play('camera'); audio?.play('applause', { gain: .7 }); ctx.haptic?.('pop'); humTo = .8;
    job.then((u) => { if (r !== run) return; if (!u) { retake(); return; } url = u; snap.card(u); });
  }
  /** Затвор без рамки: только что закрылась или она вполоборота — снимает сразу; стоит — встанет в позу; отвернулась — довернётся лицом. */
  function photo() {
    if (phase !== 'play') return; const h = ctx.heroine, still = Math.abs(twirl.omega) < 1, near = Math.abs(twirl.off) < R.near[still ? 0 : 1]; if (snap.on || clock < grace || near && !still) return shoot();
    phase = 'aim'; soon = null; noHint(); talk.hush(); greet = false; h.look(near ? ctx.stage.camera.position : null); h.face('joy', 1.4); snap.open(clock); if (near) { posed = true; h.play(POSES[(order.n || 0) % POSES.length], { fade: .3 }); due = clock + R.pose; } else { h.play('idle', { fade: .2 }); ctx.slow?.(1, 0); twirl.face(R.turn[0]); due = clock + R.turn[0]; }
  }
  function take() { if (!snap.landed || !url) return; snap.take(); finish({ photo: url }); }
  /** «Ещё раз»: открытка улетела, она снова под пальцем. */
  function retake() { const h = ctx.heroine; snap.toss(); url = null; ready = false; talk.hush(); h.look(null); if (posed) h.play('idle'); posed = false; phase = 'play'; humTo = .3; if (again) ctx.ui.next({ enabled: true, icon: 'check', onTap: () => finish({}) }); else camera(); }

  function pointer(type, x, y, now) {
    if (phase === 'walk') {                            // не терпится — запоминаем взмах, она прибавит шаг
      if (type === 'down') { speed.reset(); px = pxPerRad(ctx.stage); } speed.add(x, now); if (type === 'up') { const v = speed.get(now, TWIRL.quick) / px; if (Math.abs(v) > TWIRL.flick) early = v; } return;
    }
    if (phase !== 'play') return;
    if (snap.on || held || now < grace) {              // рамка на экране: тап — снимок, взмах — крутим дальше
      if (type === 'down') { held = { x, y, t: now }; return; }
      if (held) { if (type === 'up') return shoot(); if (Math.hypot(x - held.x, y - held.y) < R.slop) return; const q = held; miss(); twirl.pointer('down', q.x, q.y, q.t); }
    }
    if (type === 'move') noHint(); twirl.pointer(type, x, y, now);
  }
  function update(dt, now) {
    const h = ctx.heroine; if (!h || phase === 'off') return; clock = now; timers.update(now); talk.update(now); hum = damp(hum, humTo, humTo > hum ? 2.6 : 1.1, dt); crowd?.set({ gain: hum });
    if (phase === 'walk') { const p = h.group.position, left = -p.z, v = R.walk * (early || bot ? R.hurry * (bot ? 1.5 : 1) : 1) * (.32 + .68 * smooth(0, R.soft, left)); p.z = Math.min(0, p.z + v * dt); if (left < .3 && left + v * dt >= .3) h.play('idle', { fade: .45 }); if (p.z >= -.004) arrive(); }
    if (phase === 'play') {
      if (!t0) t0 = now; if (greet && twirl.mode !== 'rest') { greet = false; h.look(null); h.play('idle', { fade: .2 }); } twirl.update(dt, now);
      if (soon) { if (twirl.swipes !== soon.n) miss(); else if (Math.abs(twirl.off) < R.open[0] && snap.seen() || now > soon.by) frame(); }
      if (held) { if (now - held.t > R.press) shoot(); } else if (snap.on && now > snap.till) miss(R.late);
      if (!again && !snap.on && !soon && twirl.swipes && (calm >= 0 && now - calm > .35 || twirl.turns > 2) && twirl.turns > R.cry) talk.say('twirl');
      if (!again && !shown && !snap.on && !soon && (twirl.turns >= .9 && twirl.swipes && twirl.mode === 'rest' || now - t0 > R.photoAfter)) camera();
    }
    if (phase === 'aim') { twirl.update(dt, now); if (now >= due && (posed || Math.abs(twirl.off) < R.near[0] || now >= due + R.turn[1])) shoot(); }
    if (phase === 'photo') { if (!snap.busy && slowed) { slowed = false; ctx.slow?.(1, 0); } if (ctx.stage.root.visible) twirl.update(dt, now);      // ушла в снимок — и ждёт там же: «ещё раз» продолжает с этого мига
      if (snap.landed && !ready) { ready = true; ctx.ui.next({ enabled: true, icon: 'check', onTap: take }); talk.say('photo'); } }
    snap.update(now);
  }
  let bot = false;
  /** Бот: дошла, взмах, на первом пике — снимок, открытка принята. */
  async function auto() {
    const r = run, till = async (f, sec) => { for (let i = 0; i < sec * 20 && r === run && !f(); i++) await timers.wait(.05); return r === run; }; bot = true; if (!await till(() => phase === 'play', 5)) return;
    await timers.wait(.2); if (r !== run) return; twirl.auto(1); if (!twirl.hunt) { await timers.wait(1.9); if (r === run) finish({}); return; }
    if (!await till(() => snap.on, 3)) return; await timers.wait(tutorial ? .7 : .45); if (r !== run) return; photo(); if (!await till(() => snap.landed, 5)) return; await timers.wait(.5); if (r === run) take();
  }
  function leave() {
    run++; phase = 'off'; done = null; bot = false; greet = false; url = held = soon = null; timers.clear(); talk.hush(); snap.clear(); twirl.stop(); twirl.onPeak = twirl.hunt = null; ctx.slow?.(1, 0); crowd?.stop(); crowd = null; const { ui, heroine: h, garment } = ctx; ui.hint(null); hint = false; ui.next(null); garment.wind?.(wind.set(0, 0, 0), 0);
    if (h) { h.look(null); h.group.position.set(0, 0, 0); h.group.rotation.set(0, 0, 0); }
  }
  return { enter, pointer, update, auto, leave, twirl, snap, photo, get phase() { return phase; } };
}
