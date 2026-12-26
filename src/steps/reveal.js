// reveal.js — выход: занавес, из глубины по одной линии идёт героиня, встаёт перед камерой, кланяется, кружится под пальцем, снимок в альбом.
// Время выхода — игровое (createTimers): постановка одинаково идёт и вживую, и в прогоне drive().
import * as THREE from 'three';
import { log, clamp, damp, smooth } from '../util.js';
import { TWIRL, createTwirl, createTimers, createSpeed, pxPerRad, nearTurn } from './twirl.js';
import { createTalk } from './fabric.js';

/** Числа постановки. Метры, секунды. */
const R = {
  from: 3.5,           // откуда выходит: дальше нарисован уже не пол, а даль
  walk: 1.16,          // м/с — шаг; клип ходьбы замедлен или ускорен под него
  stride: 1.16,        // м за полный цикл шага, если героиня не скажет своё (h.stride)
  soft: 0.75,          // последние метры — замедляется
  hurry: 1.5,          // провели пальцем раньше времени — идёт живее и закружится, едва дойдёт
  hintAfter: 2.2,      // подсказка на первом выходе — после поклона
  photoAfter: 9,       // кнопка снимка появляется и без твирла
  px: [600, 800],      // px — снимок
  pose: 0.62,          // встать в позу перед вспышкой
  half: 0.50,          // м: такой подол кадр «photo» ещё вмещает; шире — камера отходит
  cry: 0.8,            // оборотов — и у неё вырывается реплика
  after: 2.4,          // после вспышки: аплодисменты и последняя реплика; касание — сразу дальше
};
/** Камера встречает низко, широким объективом: героиня вырастает с трети экрана; дошла — камера поднимается в кадр «reveal».
 *  Числа держат взгляд внутри нарисованного задника: выше или ниже он начинает повторяться зеркально. */
const LOW = { pos: [0, .50, 5.6], at: [0, .627, 0], fov: 27.4 }, MEET = { pos: [0, .57, 5.5], at: [0, .65, 0], fov: 28.4 };
/** Воздух места: что летает и какой ветер ловит юбка — [м/с по x, по z, порывы]. */
const PLACE = { garden: ['petals', .45, .15, .35], opera: ['gold', 0, 0, 0], ball: ['fireflies', .2, 0, .2], winter: ['snow', .5, .2, .45], atelier: ['dust', 0, 0, 0] };
/** Позы для снимка. Где руки в стороны, у экрана свой кадр: кисти не режутся, а низ не уходит за нарисованный пол. */
const POSES = ['pose1', 'pose2', 'pose3'], WIDE = { pose3: { pos: [.05, 1.20, 7.6], at: [.05, .84, 0], fov: 24.5 } }, TEXT = { swipe: { ru: 'Проведите — она закружится', en: 'Swipe — and she twirls' } };

export function createReveal(ctx) {
  const twirl = createTwirl(ctx, { base: 'reveal' }), timers = createTimers(), talk = createTalk(ctx), speed = createSpeed(), cp = new THREE.Vector3(), ca = new THREE.Vector3(), gaze = new THREE.Vector3(), wind = new THREE.Vector3();
  // off → stage (занавес) → walk → play (поклон и твирл) → photo
  let run = 0, phase = 'off', t0 = 0, done = null, again = false, order = null, tutorial = false, crowd = null, hum = 0, humTo = 0, shown = false, hint = false, greet = false, early = 0, px = 100, shotAt = 0, posed = false, url = null;
  const free = (c, dur) => ctx.stage.rig.free(cp.set(...c.pos), ca.set(...c.at), c.fov, dur), finish = (r) => { const f = done; done = null; f?.(r); };
  function noHint() { if (hint) { hint = false; ctx.ui.hint(null); } }

  function enter(p) {
    const r = ++run, { stage, ui, audio, heroine: h, garment } = ctx, alive = () => r === run; order = p.order; again = !!p.again; tutorial = !!p.tutorial; shown = posed = hint = greet = false; early = 0; url = null; phase = 'stage'; timers.clear(); twirl.reset(); talk.begin(order);
    const result = new Promise((res) => { done = res; }), [, wx, wz, gust] = PLACE[order.scene] || PLACE.atelier; stage.prepare?.(order.scene); twirl.onPeak = (k) => { humTo = .55 + .4 * k; timers.after(1.4, () => { humTo = .3; }); };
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
    if (tutorial) timers.after(R.hintAfter, () => { if (r !== run || phase !== 'play' || twirl.swipes || twirl.mode !== 'rest') return; const { w, h } = ctx.stage; hint = true; ctx.ui.hint({ kind: 'swipe', from: { x: w * .24, y: h * .6 }, to: { x: w * .76, y: h * .6 }, text: TEXT.swipe }); });
  }
  /** Снимок: доворачивается лицом, встаёт в позу, вспышка, карточка. */
  function photo() { if (phase !== 'play') return; phase = 'photo'; shotAt = 0; posed = false; talk.hush(); ctx.ui.next(null); noHint(); greet = false; twirl.land(); }
  function pose() {
    const r = run, { stage, audio, heroine: h } = ctx, name = POSES[(order.n || 0) % POSES.length]; posed = true; h.look(null); h.play(name, { fade: .4 }); h.face('joy', .3); if (WIDE[name]) free(WIDE[name], R.pose + .25); else stage.rig.shot('photo', { dur: R.pose + .25, zoom: clamp(R.half / twirl.reach, .74, 1) });
    timers.after(R.pose + .3, async () => { stage.fx.flash(1); audio?.play('camera'); audio?.play('applause', { gain: .7 }); ctx.haptic?.('pop'); humTo = .8; const u = await stage.photo(...R.px); if (r !== run) return; url = u; talk.say('photo'); timers.after(R.after, () => finish({ photo: u })); });
  }

  function pointer(type, x, y, now) {
    if (phase === 'walk') {                            // не терпится — запоминаем взмах, она прибавит шаг
      if (type === 'down') { speed.reset(); px = pxPerRad(ctx.stage); } speed.add(x, now); if (type === 'up') { const v = speed.get(now, TWIRL.quick) / px; if (Math.abs(v) > TWIRL.flick) early = v; } return;
    }
    if (url && type === 'down') return finish({ photo: url }); if (phase !== 'play') return; if (type === 'move') noHint(); twirl.pointer(type, x, y, now);
  }
  function update(dt, now) {
    const h = ctx.heroine; if (!h || phase === 'off') return; timers.update(now); talk.update(now); hum = damp(hum, humTo, humTo > hum ? 2.6 : 1.1, dt); crowd?.set({ gain: hum });
    if (phase === 'walk') { const p = h.group.position, left = -p.z, v = R.walk * (early || bot ? R.hurry * (bot ? 1.5 : 1) : 1) * (.32 + .68 * smooth(0, R.soft, left)); p.z = Math.min(0, p.z + v * dt); if (left < .3 && left + v * dt >= .3) h.play('idle', { fade: .45 }); if (p.z >= -.004) arrive(); }
    if (phase === 'play') {
      if (!t0) t0 = now; if (greet && twirl.mode !== 'rest') { greet = false; h.look(null); h.play('idle', { fade: .2 }); } twirl.update(dt, now); if (!again && twirl.swipes && twirl.turns > R.cry) talk.say('twirl');
      if (!again && !shown && (twirl.turns >= .9 && twirl.swipes && twirl.mode === 'rest' || now - t0 > R.photoAfter)) { shown = true; ctx.ui.next({ enabled: true, icon: 'camera', onTap: photo }); }
    }
    if (phase === 'photo') { if (!shotAt) shotAt = now; twirl.update(dt, now); if (!posed && (now - shotAt > 1.9 || twirl.mode === 'rest' && Math.abs(nearTurn(0, h.group.rotation.y) - h.group.rotation.y) < .05)) pose(); }
  }
  let bot = false;
  /** Бот: дошла, твирл, снимок. */
  async function auto() { const r = run; bot = true; for (let i = 0; i < 90 && r === run && phase !== 'play'; i++) await timers.wait(.05); if (r !== run) return; await timers.wait(.3); if (r !== run) return; twirl.auto(1); await timers.wait(1.9); if (r !== run) return; if (again) finish({}); else photo(); }
  function leave() {
    run++; phase = 'off'; done = null; bot = false; greet = false; url = null; timers.clear(); talk.hush(); twirl.stop(); twirl.onPeak = null; crowd?.stop(); crowd = null; const { ui, heroine: h, garment } = ctx; ui.hint(null); hint = false; ui.next(null); garment.wind?.(wind.set(0, 0, 0), 0);
    if (h) { h.look(null); h.group.position.set(0, 0, 0); h.group.rotation.set(0, 0, 0); }
  }
  return { enter, pointer, update, auto, leave, twirl, photo, get phase() { return phase; } };
}
