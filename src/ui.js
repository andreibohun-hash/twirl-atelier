// ui.js — интерфейс: DOM поверх холста. Дорогая канцелярия ателье: айвори-бумага, тонкая латунь, баклажан — только у главного действия.
// Экран почти пуст: на шагах видны нитка с бусинами, пожелания-медальоны, лоток и печать «дальше». Оформление — ui.css, звук — audio.js.
//
// createUI({ root, audio, haptic, M, core, save }) → ui      (ui.M можно подставить позже: main.js так и делает)
//   ui.screen(имя, props) → Promise<действие>   'title' 'order' 'result' 'album' 'settings'; null — убрать. Ответ приходит только на касание:
//       экран, вытесненный другим экраном, не отвечает никогда. После ответа экран закрывается сам, если тут же не открыли следующий.
//   ui.loading(0..1) · ui.loading(null) → Promise    заставка: нить шьёт платье по ходу настоящей загрузки; null — дошить и поднять лист
//   ui.steps(k, n = 6)      k — текущий шаг с нуля (0..n−1), k = n — всё пройдено, null — убрать
//   ui.wishes(order, got)   got[i]: 0 | .5 | 1 — медальон наливается цветом; null — убрать
//   ui.menu(cb|null)        кнопка в правом верхнем углу
//   ui.tray({ items: [{ id, thumb, locked, price, on }], onPick(id), onPull(id, x, y, phase), onBuy(id) }) · ui.tray(null)
//       ткани (id из FABRICS) рисуются рулонами, остальное — образцами на карточках. Повторный вызов с тем же списком правит на месте.
//       onPull, phase: 'start' → 'move'… → 'end' (вытянул дальше UI.pull — рулон отдан) | 'cancel' (мало вытянул, палец сорвался). x, y — CSS px кадра.
//       Лоток убрали под пальцем (ui.tray(null)) — 'cancel' не приходит: шаг и так знает, что ушёл.
//       Полотно за пальцем рисует сам лоток; onPull вернул false на 'start' — не рисовать (шаг рисует сам).
//   ui.chips([{ id, icon, on, label }], cb(id))   icon: имя из ICONS | '#rrggbb' | { shape } — платье по DRESS.shape | canvas
//   ui.next({ enabled, onTap, icon })  сургучная печать справа внизу; icon — имя из ICONS, по умолчанию 'next'
//   ui.bubble(text, clientId)  реплика под ниткой, лица не закрывает       ui.toast(text)       ui.coins(n)       ui.hearts(0..3|null)
//   ui.hint({ kind: 'drag'|'hold'|'tap'|'swipe', from: {x,y}, to: {x,y}, text })  рука-призрак; можно звать каждый кадр с новыми точками
//   ui.curtain(async fn) → Promise    занавес закрылся → fn() → открылся
// Тексты text везде — строка или пара { ru, en }.
import { T, lang, setLang, log, clamp, lerp, smooth, damp, ease, TAU, mulberry32 } from './util.js';
import { CLIENTS, SCENES, WISHES, FABRICS, TRIMS, DECOR, byId } from './data.js';

/** Все строки интерфейса. Живые и короткие; имена тканей, мест и клиенток — в data.js. */
const TEXT = {
  play:     { ru: 'Открыть ателье',           en: 'Open the atelier' },
  cont:     { ru: 'Продолжить',               en: 'Continue' },
  free:     { ru: 'Свободная мастерская',     en: 'Free atelier' },
  start:    { ru: 'За работу',                en: 'Let’s sew' },
  next:     { ru: 'Дальше',                   en: 'Next' },
  again:    { ru: 'Покружить ещё',            en: 'Twirl again' },
  opened:   { ru: 'Новое в ателье',           en: 'New in the atelier' },
  album:    { ru: 'Альбом',                   en: 'Album' },
  empty:    { ru: 'Здесь поселятся ваши платья', en: 'Your dresses will live here' },
  back:     { ru: 'Назад',                    en: 'Back' },
  settings: { ru: 'Настройки',                en: 'Settings' },
  sound:    { ru: 'Звук',                     en: 'Sound' },
  music:    { ru: 'Музыка',                   en: 'Music' },
  haptic:   { ru: 'Вибрация',                 en: 'Vibration' },
  lang:     { ru: 'Язык',                     en: 'Language' },
  unlock:   { ru: 'Открыть всё',              en: 'Unlock all' },
  lock:     { ru: 'Вернуть замки',            en: 'Lock it back' },
  reset:    { ru: 'Сбросить прогресс',        en: 'Reset progress' },
  sure:     { ru: 'Стереть альбом и монеты?', en: 'Erase the album and coins?' },
  yes:      { ru: 'Стереть',                  en: 'Erase' },
  no:       { ru: 'Оставить',                 en: 'Keep' },
  home:     { ru: 'На главную',               en: 'To the title' },
  resume:   { ru: 'Вернуться к платью',       en: 'Back to the dress' },
  done:     { ru: 'Готово',                   en: 'Done' },
  step:     { ru: 'Шаг',                      en: 'Step' },
  which:    { ru: 'Какую ткань возьмём?',     en: 'Which fabric today?' },
  coins:    { ru: 'Монеты',                   en: 'Coins' },
  hands:    { ru: 'Работа рук',               en: 'Handiwork' },
  free1:    { ru: 'Свободный заказ',          en: 'Free order' },
};

/** Числа ощущения. */
const UI = {
  axis: 8,          // px: на этом пути решается направление жеста на лотке, дальше оно не меняется
  pull: 64,         // px: вытянул дальше — рулон отдан, 'end'
  reach: 30,        // px: край полотна держится выше пальца, чтобы его было видно
  friction: 3.6,    // 1/с: затухание прокрутки
  spring: 14,       // 1/с: возврат из-за края
  glide: .7,        // доля spring: так лоток подъезжает к выбранному рулону
  rubber: 0.34,     // какая доля хода за краем видна
  vmax: 3200,       // px/с: быстрее лоток не летит
  rest: 90,         // мс: палец постоял дольше — броска нет
  toast: 1900,      // мс
  close: 24,        // мс: столько ждём следующий экран, прежде чем закрыть отвеченный
  curtain: 620,     // мс: ход занавеса в одну сторону
  table: [2, 3],    // шаги на столе и у машинки: под прогрессом ткань, ему нужна подложка
  fallow: 160,      // мс: занавес стоит закрытым не меньше
  slice: 60,        // мс: между рулонами, которые рисуются заранее
  photo: 3 / 4,     // ширина к высоте снимка (600×800 у main.js)
};
const EASE = { out: 'cubic-bezier(.2,.8,.25,1)', back: 'cubic-bezier(.3,1.5,.5,1)', in: 'cubic-bezier(.6,0,.9,.4)', io: 'cubic-bezier(.65,0,.3,1)' };

// ───────────────────────────── рисунки: одна толщина линии, сетка 24 ─────────────────────────────
/** Нить-спираль: r(s) растёт к середине и спадает — росчерк для разделителей и значка «твирл». */
function swirlPath(w, r, n, { flat = .55, x0 = 0, y0 = 0 } = {}) {
  let d = ''; const k = n * 40;
  for (let i = 0; i <= k; i++) { const s = i / k, env = Math.sin(Math.PI * s) ** 1.5, a = s * n * TAU + Math.PI / 2; d += (i ? 'L' : 'M') + (x0 + w * s + Math.cos(a) * r * env).toFixed(2) + ' ' + (y0 + Math.sin(a) * r * flat * env).toFixed(2); }
  return d;
}
const HEART = 'M12 20.4C7 16.6 3.5 13.3 3.5 9.4 3.5 6.6 5.6 4.6 8.1 4.6c1.6 0 3.1.8 3.9 2.2.8-1.4 2.3-2.2 3.9-2.2 2.5 0 4.6 2 4.6 4.8 0 3.9-3.5 7.2-8.5 11z';
const STAR = 'M12 3.4l2.55 5.35 5.85.75-4.3 4.05 1.1 5.8L12 16.5l-5.2 2.85 1.1-5.8-4.3-4.05 5.85-.75z';
export const ICONS = {
  sliders: '<path d="M3.5 6.5h8.6M17 6.5h3.5M3.5 12h2.6M11 12h9.5M3.5 17.5h7.6M16 17.5h4.5"/><circle cx="14.5" cy="6.5" r="2.4"/><circle cx="8.5" cy="12" r="2.4"/><circle cx="13.5" cy="17.5" r="2.4"/>',
  album: '<rect x="4.5" y="3.8" width="15" height="16.6" rx="2.2"/><path d="M4.8 16.2h14.4"/><path d="M12 13.3c-2.2-1.6-3.4-2.8-3.4-4.2 0-1 .8-1.8 1.7-1.8.7 0 1.3.4 1.7 1 .4-.6 1-1 1.7-1 .9 0 1.7.8 1.7 1.8 0 1.4-1.2 2.6-3.4 4.2z"/>',
  next: '<path d="M4.5 12h14.6M13 5.8l6.2 6.2-6.2 6.2"/>', back: '<path d="M19.5 12H4.9M11 5.8L4.8 12l6.2 6.2"/>',
  check: '<path d="M4.8 12.7l4.8 4.8L19.4 7.2"/>', close: '<path d="M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  sound: '<path d="M4.2 9.6v4.8h3.2l4.4 3.7V5.9L7.4 9.6z"/><path d="M15 9.1a4.1 4.1 0 0 1 0 5.8M17.6 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  music: '<path d="M9.2 17.3V6.2l9.6-1.9v10.8"/><circle cx="6.9" cy="17.3" r="2.3"/><circle cx="16.5" cy="15.1" r="2.3"/>',
  haptic: '<rect x="8" y="3.8" width="8" height="16.4" rx="2.2"/><path d="M4.8 8.8v6.4M19.2 8.8v6.4"/>',
  lang: '<circle cx="12" cy="12" r="8.4"/><ellipse cx="12" cy="12" rx="3.7" ry="8.4"/><path d="M3.8 12h16.4"/>',
  key: '<circle cx="8.2" cy="15.4" r="3.9"/><path d="M11 12.6l7.8-7.8M15 8.6l2.8 2.8"/>', lock: '<rect x="5.2" y="10.6" width="13.6" height="9.4" rx="2.4"/><path d="M8.4 10.6V8a3.6 3.6 0 0 1 7.2 0v2.6"/>',
  reset: '<path d="M5.4 12.4a6.8 6.8 0 1 0 2-5.2"/><path d="M4.8 4.6v4h4"/>', home: '<path d="M4 11.6L12 4.8l8 6.8M6.4 9.9v9.3h11.2V9.9"/>',
  twirl: '<path d="M9.5 2.8l.9 4.7c-.8 3-3.5 5.3-6.8 6.6 3.4 2.3 13.4 2.3 16.8 0-3.3-1.3-6-3.6-6.8-6.6l.9-4.7c-.5 1.3-1.7 1.5-2.5.6-.8.9-2 .7-2.5-.6z"/><path d="M4.8 18.1c2.4 3.3 11.2 3.8 14.4.2M16.3 18.9l2.9-.6-.3 2.9"/>',
  scissors: '<circle cx="7" cy="17.6" r="2.7"/><circle cx="17" cy="17.6" r="2.7"/><path d="M8.5 15.3L16.8 4M15.5 15.3L7.2 4"/>',
  needle: '<path d="M4.4 19.6L15.2 8.8"/><path d="M14 7.7c1.6-1.9 3.6-3.4 5.2-2.9.5 1.6-1 3.6-2.9 5.2z"/>',
  camera: '<path d="M3.8 8.4h3.6l1.6-2.6h6l1.6 2.6h3.6v10H3.8z"/><circle cx="12" cy="13.2" r="3.3"/>',
  undo: '<path d="M8.6 5L4.4 9.2l4.2 4.2"/><path d="M4.8 9.2h9a5.4 5.4 0 0 1 0 10.8H9.4"/>',
  color: '<path d="M12 3.8c3.7 4.4 5.7 7.4 5.7 10.2a5.7 5.7 0 0 1-11.4 0c0-2.8 2-5.8 5.7-10.2z"/>',
  lace: '<path d="M2.8 7.2h18.4M2.8 7.2c0 6.6 6.1 6.6 6.1 0 0 6.6 6.2 6.6 6.2 0 0 6.6 6.1 6.6 6.1 0"/><path d="M5.8 15.4v.1M12 15.4v.1M18.2 15.4v.1"/>',
  bow: '<path d="M10.4 10.6C7.6 6.6 4.2 5.4 3.6 7c-.6 1.8-.6 5.4 0 7.2.6 1.6 4-.2 6.8-3.6M13.6 10.6c2.8-4 6.2-5.2 6.8-3.6.6 1.8.6 5.4 0 7.2-.6 1.6-4-.2-6.8-3.6"/><rect x="10.2" y="8.8" width="3.6" height="4" rx="1.3"/><path d="M11 12.8l-3 6.4M13 12.8l3 6.4"/>',
  rose: '<circle cx="12" cy="12" r="8.2"/><path d="M12 12.2c-.2-1.6 2.6-1.6 2.6.6 0 2.8-5.4 2.8-5.4-.8 0-4.2 7.4-4.4 7.8.6"/><path d="M7 7.6c-1.8 5 .8 9.6 6 9.8"/>',
  heart: `<path d="${HEART}"/>`, star: `<path d="${STAR}"/>`,
};
/** Платье-значок по DRESS.shape: силуэты для чипов совпадают с тем, что увидят на фигуре. part — чем подсветить: 'bodice' | 'skirt' | 'sleeve' | 'over'. */
export function dressIcon(s = {}, part = null) {
  const len = s.len ?? .6, full = s.full ?? .5, fa = s.flareAt ?? 0, sl = s.sleeve ?? .15, puff = s.puff ?? 0, neck = s.neck || 'heart', deep = s.neckDepth ?? .4, tiers = s.tiers | 0;
  const f = (v) => +v.toFixed(2), x0 = 16, top = s.drop > .5 ? 7.4 : 6.2, cb = 4.7, wY = 13.4, w = 3.1, hem = f(17.8 + Math.min(1, len / .88) * 10.8), hw = f(lerp(3.5, 12.6, full) * lerp(.74, 1, clamp(len / .6))), kY = f(lerp(wY + 1, Math.max(wY + 2, hem - 3.4), clamp(fa)));
  const nY = { heart: 1.5, vee: 4.4, round: 2.8, boat: .5 }[neck] * (.55 + deep), N = neck === 'heart' ? `Q${x0 - 2.6} ${f(top - 1.7)} ${x0} ${f(top + nY)}Q${x0 + 2.6} ${f(top - 1.7)} ${x0 + cb} ${top}` : neck === 'vee' ? `L${x0} ${f(top + nY)}L${x0 + cb} ${top}` : `Q${x0} ${f(top + nY * 2)} ${x0 + cb} ${top}`;
  const side = (d) => { const X = (v) => f(x0 + d * v); return fa > .3 ? `C${X(4.6)} ${wY + 3} ${X(lerp(4.4, 3.6, fa))} ${f(kY - 1)} ${X(lerp(4.6, 3.8, fa))} ${kY}C${X(4.6)} ${f(kY + 1.6)} ${X(hw * .8)} ${f(hem - .6)} ${X(hw)} ${hem}` : `C${X(w + full * 2.6)} ${f(wY + 1.4)} ${X(hw * .86)} ${f(hem - (hem - wY) * .42)} ${X(hw)} ${hem}`; };
  const train = len > .94, body = `M${x0 - cb} ${top}${N}L${x0 + w} ${wY}H${x0 - w}Z`, bend = f(hem + 1.1 + full);
  const back = (() => { const r = side(1).match(/-?[\d.]+/g).map(Number), p = [[x0 + w, wY], ...Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]])].reverse(); let d = ''; for (let i = 1; i < p.length; i += 3) d += `C${p[i][0]} ${p[i][1]} ${p[i + 1][0]} ${p[i + 1][1]} ${p[i + 2][0]} ${p[i + 2][1]}`; return d; })();
  const skirt = `M${x0 - w} ${wY}${side(-1)}${train ? `Q${x0} ${bend} ${f(x0 + hw + 3)} ${f(hem + 1.6)}Q${f(x0 + hw * .9)} ${f(hem - 1)} ${f(x0 + hw)} ${hem}` : `Q${x0} ${bend} ${x0 + hw} ${hem}`}${back}Z`;
  const slv = sl < .08 ? '' : [-1, 1].map((d) => { const X = (v) => f(x0 + d * v), L = lerp(1.6, 11.5, clamp((sl - .2) / .8)), fat = 1.4 + puff * 2.6; return sl < .22 ? `M${X(cb - .7)} ${top}L${X(cb - 1.4)} ${f(top - 3.6)}` : `M${X(cb - .4)} ${f(top - .6)}C${X(cb + fat + 1.2)} ${f(top - 2.2 + s.drop * 2 || top - 2)} ${X(cb + fat + 2)} ${f(top + L * .55)} ${X(cb + 1.4 + L * .3)} ${f(top + L)}L${X(cb + L * .16)} ${f(top + L * .82)}`; }).join('');
  const rows = Array.from({ length: tiers }, (_, i) => { const t = (i + 1) / (tiers + 1), y = f(lerp(wY, hem, t)), k = f(lerp(w, hw, t ** .8) * .92); return `M${f(x0 - k)} ${y}q${f(k)} ${f(1 + full)} ${f(2 * k)} 0`; }).join('') + (s.over ? `M${x0} ${wY}Q${x0 - 1} ${f((wY + hem) / 2)} ${f(x0 - hw * .42)} ${f(hem + .6)}M${x0} ${wY}Q${x0 + 1} ${f((wY + hem) / 2)} ${f(x0 + hw * .42)} ${f(hem + .6)}` : '');
  const on = (p) => (part === p ? ' class="lit"' : part ? ' class="dim"' : '');
  return `<svg viewBox="0 0 32 32" class="ic dress"><path${on('bodice')} d="${body}"/><path${on('skirt')} d="${skirt}"/>${rows ? `<path${on('over')} d="${rows}" style="fill:none"/>` : ''}${slv ? `<path${on('sleeve')} d="${slv}"/>` : ''}</svg>`;
}
const PART_ICONS = { all: [null], bodice: ['bodice'], skirt: ['skirt'], sleeve: ['sleeve'], over: ['over'] };
const svg = (name, cls = '') => `<svg viewBox="0 0 24 24" class="ic ${cls}">${ICONS[name] || ''}</svg>`;
/** Монета: латунный кружок с нитью-спиралью. */
const COIN = `<svg viewBox="0 0 24 24" class="coin"><circle cx="12" cy="12" r="10.4" fill="#c79b4b"/><circle cx="12" cy="12" r="10.4" fill="url(#ta-gold)"/><circle cx="12" cy="12" r="8" fill="none" stroke="#8a6429" stroke-opacity=".55" stroke-width="1"/><path d="M12 12c0-1.5 2.4-1.3 2.4.6 0 2.4-4.6 2.5-4.6-.7 0-3.7 6.8-3.9 7 .6" fill="none" stroke="#7a5620" stroke-width="1.5" stroke-linecap="round"/></svg>`;
/** Слово «Twirl» контуром (Cormorant Italic 520, OFL): логотип не ждёт загрузки шрифта. */
const WORD = 'M13.1 0Q12.8 0 12.8 -0.6Q12.8 -1.2 13.1 -1.2Q16.5 -1.2 18.3 -1.7Q20.1 -2.2 21 -3.7Q21.8 -5.2 22.3 -8.1L30.5 -54.4Q31.2 -58.2 30.4 -59.4Q29.5 -60.5 26.1 -60.5H24.2Q20.5 -60.5 17.5 -58.8Q14.5 -57.1 12.3 -53.8Q10 -50.5 8.6 -45.7Q8.5 -45.4 8 -45.6Q7.4 -45.7 7.5 -45.9Q7.9 -47.2 8.5 -49.7Q9.1 -52.1 9.8 -54.9Q10.5 -57.7 11.1 -60.4Q11.7 -63 12 -64.7Q12.2 -65 12.8 -65Q13.3 -64.9 13.2 -64.6Q13 -63.1 14.5 -62.8Q16 -62.5 17.1 -62.5Q20.8 -62.4 25.8 -62.3Q30.7 -62.2 35.4 -62.2Q41.4 -62.2 45.5 -62.4Q49.6 -62.5 53 -62.5Q55.8 -62.5 57.4 -63Q58.9 -63.4 59.6 -65Q59.8 -65.3 60.3 -65.2Q60.8 -65.2 60.7 -64.8Q60.3 -63.3 59.6 -60.7Q59 -58 58.4 -55.1Q57.7 -52.2 57.3 -49.7Q56.8 -47.2 56.6 -45.9Q56.5 -45.6 55.9 -45.6Q55.3 -45.7 55.4 -46.1Q56.3 -50.8 55.5 -54Q54.7 -57.2 52.4 -58.9Q50 -60.5 45.9 -60.5H44Q40.6 -60.5 39.5 -59.2Q38.5 -57.9 37.8 -54.2L29.7 -8.1Q29.2 -5.2 29.5 -3.7Q29.8 -2.2 31.5 -1.7Q33.2 -1.2 36.7 -1.2Q36.9 -1.2 36.9 -0.6Q36.9 0 36.7 0Q34.3 0 31.3 -0.1Q28.4 -0.2 24.8 -0.2Q21.5 -0.2 18.5 -0.1Q15.5 0 13.1 0ZM71.2 1.3Q67.7 1.3 65.5 -0.6Q63.4 -2.6 62.5 -5.8Q61.7 -9.1 62.3 -13Q63 -17.1 65 -21.6Q67 -26 69 -29.9Q69.7 -31.4 69.6 -32Q69.4 -32.6 68.3 -32.6H63.3Q60.8 -32.6 59.4 -32.2Q58 -31.8 57.2 -30.7Q56.4 -29.7 55.8 -27.7Q55.6 -27.3 55 -27.4Q54.4 -27.6 54.6 -28.1Q56.1 -32.4 57.3 -34.7Q58.5 -36.9 60.2 -37.8Q61.9 -38.7 64.8 -38.7H73.9Q74.7 -38.7 74.9 -38.5Q75.1 -38.3 74.7 -37.5Q72.5 -32.5 70.6 -26.8Q68.7 -21.2 68.1 -16.9Q67.3 -11.2 69.2 -7.8Q71.1 -4.5 74.8 -4.5Q77.3 -4.5 79.8 -6.2Q82.3 -8 84.5 -10.9Q86.7 -13.9 88.2 -17.6Q89.8 -21.3 90.4 -25.2Q90.9 -28.6 90.1 -30.3Q89.4 -32 87.8 -32Q86.4 -32 85.5 -30.3Q84.5 -28.7 84.1 -26.2Q83.5 -22.3 83.9 -18.5Q84.3 -14.6 85.7 -11.4Q87.1 -8.3 89.5 -6.4Q91.8 -4.5 95 -4.5Q97.5 -4.5 100 -6.3Q102.6 -8.2 104.5 -11.6Q106.5 -15.1 107.1 -19.7Q107.7 -23.2 107.3 -25.4Q107 -27.5 106.1 -29Q105.3 -30.4 104.2 -31.6Q103.4 -32.5 102.8 -33.5Q102.1 -34.4 102.1 -35.6Q102.1 -37.8 103.6 -38.7Q105 -39.6 106.6 -39.6Q108.8 -39.6 109.9 -37.8Q111.1 -36 111.3 -32.8Q111.6 -29.6 111.1 -25.5Q110.4 -19.6 108.4 -14.7Q106.3 -9.8 103.5 -6.2Q100.7 -2.7 97.5 -0.7Q94.3 1.3 91.4 1.3Q88.4 1.3 86.2 -0.7Q84 -2.8 82.7 -6.3Q81.5 -9.9 81.3 -14.6Q81 -19.2 81.9 -24.4Q82.7 -29 83.9 -32.3Q85.1 -35.6 86.7 -37.4Q88.3 -39.2 90.1 -39.2Q92.6 -39.2 93.5 -36.3Q94.3 -33.5 93.5 -28.8Q92.5 -22.2 90.1 -16.7Q87.8 -11.2 84.6 -7.1Q81.5 -3.1 78 -0.9Q74.5 1.3 71.2 1.3ZM125.5 0.9Q122.7 0.9 121.9 -1.4Q121 -3.6 122 -8.9L126.1 -29.7Q127.2 -35.2 124.5 -35.2Q123.4 -35.2 121.8 -34.1Q120.1 -33 118.1 -30.8Q117.7 -30.4 117.3 -30.9Q116.9 -31.3 117.2 -31.7Q120.7 -35.8 123.6 -37.6Q126.4 -39.5 129.1 -39.5Q131.9 -39.5 132.7 -37.3Q133.5 -35.1 132.5 -30.3L128.4 -8.9Q127.9 -6 128.4 -4.7Q128.9 -3.5 129.9 -3.5Q131 -3.5 132.6 -4.6Q134.2 -5.7 136.1 -7.6Q136.5 -8 136.9 -7.6Q137.3 -7.2 136.9 -6.8Q133.7 -3.1 131 -1.1Q128.3 0.9 125.5 0.9ZM132 -50.8Q129.7 -50.8 128.4 -52Q127.1 -53.3 127.1 -55.7Q127.1 -57.7 128.4 -59Q129.7 -60.2 132 -60.2Q134.2 -60.2 135.4 -59Q136.7 -57.7 136.7 -55.7Q136.7 -50.8 132 -50.8ZM151.3 -0.9 150.3 -1Q151.2 -5.8 152.6 -11.1Q154 -16.5 155.8 -21.5Q157.6 -26.5 159.6 -30.6Q161.7 -34.7 164 -37.1Q166.3 -39.5 168.6 -39.5Q170.1 -39.5 171.5 -38.7Q173 -37.9 173.9 -36.6Q174.9 -35.3 174.6 -33.8Q174.4 -32.5 173.4 -31.5Q172.4 -30.5 170.9 -30.5Q169.4 -30.5 168.5 -31.3Q167.7 -32.1 166.9 -32.9Q166.2 -33.7 165.2 -33.7Q163.9 -33.7 162.3 -31.5Q160.8 -29.2 159.1 -25.5Q157.4 -21.8 155.9 -17.4Q154.4 -13 153.2 -8.6Q152 -4.3 151.3 -0.9ZM147.2 0.8Q145.6 0.8 145.1 0.6Q144.6 0.4 144.6 0.1Q144.6 -0.3 145.2 -2.6Q145.7 -5 146.1 -7.4L149.7 -27.3Q150.3 -30.5 150.2 -32.1Q150 -33.8 149.4 -34.5Q148.8 -35.2 148 -35.2Q146.8 -35.2 145.3 -34.1Q143.7 -33 142.1 -31.4Q141.8 -31.1 141.4 -31.5Q141 -31.9 141.3 -32.2Q144.5 -36 147.2 -37.7Q150 -39.5 152.6 -39.5Q154.6 -39.5 155.6 -38.4Q156.6 -37.3 156.8 -34.8Q157 -32.3 156.2 -27.9L151.3 -0.9Q151.1 0.8 147.2 0.8ZM183.2 0.9Q180.3 0.9 179.5 -1.4Q178.8 -3.8 179.7 -8.9L189.3 -60.8Q190 -64.8 188.7 -65.7Q187.4 -66.7 183 -64.5Q182.6 -64.4 182.4 -65Q182.1 -65.6 182.5 -65.7L196.5 -72.5Q196.9 -72.7 197.3 -72.3Q197.7 -71.9 197.6 -71.7L186.2 -8.9Q185.5 -6 186 -4.7Q186.6 -3.5 187.6 -3.5Q188.7 -3.5 190.3 -4.7Q191.8 -5.9 193.7 -7.7Q194.1 -8.1 194.5 -7.7Q194.9 -7.3 194.5 -6.9Q191.3 -3.2 188.6 -1.2Q186 0.9 183.2 0.9Z';
const LOGO = `<svg class="logo" viewBox="0 -78 204 116" role="img" aria-label="Twirl Atelier"><path d="${WORD}" fill="currentColor"/><path class="thread" d="M2 15H70${swirlPath(62, 9, 5, { flat: .62, x0: 70, y0: 15 }).replace('M', 'L')}H202" fill="none" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/><text x="102" y="37" text-anchor="middle">ATELIER</text></svg>`;

/** Платье одной нитью: лиф сердечком, юбка — спираль твирла. Точки [x, y, спереди ли]; им же рисуется заставка. */
function threadDress({ turns = 7, w = 78, h = 112, pow = 1.32, flat = .19, lift = .1 } = {}) {
  const pts = [], bw = 21, ww = 10, bh = 47;
  const bez = (a, b, c, d, n = 22) => { for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; pts.push([A * a[0] + B * b[0] + C * c[0] + D * d[0], A * a[1] + B * b[1] + C * c[1] + D * d[1], 1]); } };
  pts.push([-ww, 1, 1]);
  bez([-ww, 1], [-ww - 2, -bh * .3], [-bw - 2, -bh * .4], [-bw, -bh * .72]); bez([-bw, -bh * .72], [-bw + 1, -bh * 1.03], [-bw * .22, -bh * 1.03], [0, -bh * .75]);
  bez([0, -bh * .75], [bw * .22, -bh * 1.03], [bw - 1, -bh * 1.03], [bw, -bh * .72]); bez([bw, -bh * .72], [bw + 2, -bh * .4], [ww + 2, -bh * .3], [ww, 0]);
  const n = turns * 64;
  for (let i = 1; i <= n; i++) { const s = i / n, a = s * turns * TAU, r = ww + (w - ww) * s ** pow, x = Math.cos(a) * r; pts.push([x, h * s ** .94 + Math.sin(a) * r * flat - x * lift * s * s + Math.sin(a * 3 + 1) * 2.2 * s * s, Math.sin(a) > -.03 ? 1 : 0]); }
  return pts;
}

// ───────────────────────────── мелочи DOM ─────────────────────────────
const h = (tag, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const box = (cls, ...kids) => { const e = h('div', cls); e.append(...kids.filter(Boolean)); return e; };
/** Короткие слова не остаются в конце строки: «И», «в», «a» держатся за следующее. */
const nb = (s) => String(s).replace(/(^|[\s«(])([A-Za-zА-Яа-яЁё]{1,2}) (?=\S)/g, '$1$2\u00a0').replace(/ — /g, '\u00a0— ');
const text = (tag, cls, s) => { const e = h(tag, cls); e.textContent = nb(s); return e; };
const art = (p) => new URL('../assets/' + p, import.meta.url).href;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
/** Движение поверх конечного вида: сам элемент всегда стоит как надо, кадры только подводят к нему — не проиграется, ничего не потеряем. */
const anim = (e, frames, ms, o = {}) => (still.matches || !e.animate ? null : e.animate(frames, { duration: ms, easing: EASE.out, fill: 'backwards', ...o }));
const item = (id) => byId(FABRICS, id) || byId(TRIMS, id) || byId(DECOR, id);
const isFabric = (id) => !!byId(FABRICS, id);

// Стили подключает index.html; страница без ссылки (стенды) получает их отсюда.
if (typeof document !== 'undefined' && ![...document.querySelectorAll('link[rel=stylesheet]')].some((l) => /ui\.css/.test(l.href))) { const l = h('link'); l.rel = 'stylesheet'; l.href = new URL('./ui.css', import.meta.url).href; document.head.append(l); }

// ───────────────────────────── рулон и образец на холсте ─────────────────────────────
const ROLL = { w: 74, h: 126, cloth: 58, body: 42, flap: 66 };   // CSS px при масштабе 1: ячейка, ширина полотна, высота валика, видимый хвост
const PX = 2;                                                      // точек холста на CSS px
const sheet = (w, hh) => { const c = h('canvas'); c.width = w; c.height = hh; return [c, c.getContext('2d', { willReadFrequently: true })]; };   // рисует процессор: холстов десятки, они маленькие, заводить под каждый текстуру дороже самого рисунка
const SPAN = 0.22;                                                // м ткани в ширине полотна: от этого размер рисунка
/** Как ткань ловит свет: k — глубина складок, hi и at — сила и место блика, rim — отсвет ворса на сгибах, spark — пайетки. */
const SHEEN = { satin: { k: .34, hi: .46, at: .46 }, velvet: { k: .16, hi: 0, rim: .80 }, cotton: { k: .32, hi: .05, at: .4 }, chiffon: { k: .44, hi: .34, at: .4 }, brocade: { k: .36, hi: .30, at: .5 }, sequin: { k: .30, hi: .26, at: .5, spark: 1 } };
/** Палитра ткани от глубокой тени до блика: цвета берутся из настоящего образца M.thumb, свет в нём тот же, что на платье. */
function rampOf(id, thumb) {
  const f = byId(FABRICS, id), hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), lut = new Uint8ClampedArray(256 * 3); let stops = null;
  if (thumb && !f.map) try { const n = 40, [, g] = sheet(n, n); g.drawImage(thumb, 0, 0, n, n); const d = g.getImageData(0, 0, n, n).data, a = []; for (let i = 0; i < d.length; i += 4) a.push([d[i], d[i + 1], d[i + 2], d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11]); a.sort((p, q) => p[3] - q[3]);
    stops = [.10, .30, .56, .84, .985].map((q) => { const m = Math.floor(q * (a.length - 1)), w = a.slice(Math.max(0, m - 14), m + 15); return [0, 1, 2].map((k) => w.reduce((x, y) => x + y[k], 0) / w.length); }); const own = hex(f.color), pale = clamp((own[0] * .3 + own[1] * .59 + own[2] * .11 - 130) / 100); stops = stops.map((c, i) => c.map((v, k) => lerp(v, own[k] * [.80, .92, 1.0, 1.06, 1.12][i], (i ? .30 : .22) + .42 * pale)));   // светлую ткань тень не красит в серый
  } catch { /* холст закрыт для чтения */ }
  if (!stops) { const a = hex(f?.color || '#e9dcc6'), b = hex(f?.color2 || '#ffffff'), mix = (p, q, t) => p.map((x, i) => lerp(x, q[i], t)); stops = [mix(a, [30, 10, 36], .5), mix(a, [30, 10, 36], .2), a, mix(a, b, .5), b]; }
  for (let i = 0; i < 256; i++) { const x = i / 255 * 4, k = Math.min(3, x | 0), t = x - k; for (let j = 0; j < 3; j++) lut[i * 3 + j] = lerp(stops[k][j], stops[k + 1][j], t); } return lut;
}
const prints = new Map();                                          // рисунки ситца и парчи: те же файлы, что на платье
function printOf(id) { const f = byId(FABRICS, id); if (!f?.map) return null; if (!prints.has(f.map)) { const im = new Image(); im.decoding = 'async'; im.src = art('fabrics/' + f.map + '.webp'); prints.set(f.map, im); } const im = prints.get(f.map); return im.complete && im.naturalWidth ? im : null; }
let glitter = null;                                                // пайетки: одна плитка искр на все ткани
function sparks() { if (glitter) return glitter; const n = 128, r = mulberry32(7), [c, g] = sheet(n, n); glitter = c; const d = g.createImageData(n, n); for (let i = 0; i < n * n; i++) { const k = r(), v = k > .985 ? 250 : 88 + k * 72; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; } g.putImageData(d, 0, 0); return glitter; }
/** Залить холст тканью. light(x, y) → 0 тень … 1 блик, считается через точку и растягивается: складки гладкие, а времени вчетверо меньше. bend(y) — какая строка рисунка лежит на высоте y (валик уводит её за край). */
function dye(id, thumb, w, hh, light, { bend = null, spark = 0 } = {}) {
  const im = printOf(id), lw = Math.ceil(w / 2), lh = Math.ceil(hh / 2), [c, g] = sheet(w, hh), [l, lg] = sheet(lw, lh), d = lg.createImageData(lw, lh), p = d.data, lut = im ? null : rampOf(id, thumb);
  if (im) { const side = Math.max(24, Math.round(byId(FABRICS, id).tile / SPAN * ROLL.cloth * PX)), rows = bend ? side * 2 : hh, [t, q] = bend ? sheet(w, rows) : [c, g]; for (let y = 0; y < rows; y += side) for (let x = 0; x < w; x += side) q.drawImage(im, x, y, side, side); if (bend) for (let y = 0; y < hh; y++) g.drawImage(t, 0, ((bend(y) % side) + side) % side, w, 1, 0, y, w, 1); }
  for (let y = 0, o = 0; y < lh; y++) for (let x = 0; x < lw; x++, o += 4) { let t = light(x * 2, y * 2); t = t > .7 ? .7 + .3 * (1 - Math.exp((.7 - t) / .3)) : t < .12 ? .12 * Math.exp((t - .12) / .12) : t; if (lut) { const i = (t * 255 | 0) * 3; p[o] = lut[i]; p[o + 1] = lut[i + 1]; p[o + 2] = lut[i + 2]; p[o + 3] = 255; } else { const up = t > .62; p[o] = up ? 255 : 58; p[o + 1] = up ? 250 : 26; p[o + 2] = up ? 240 : 54; p[o + 3] = up ? (t - .62) * 470 : (.62 - t) * 330; } }   // мягкие края тона: блик и тень не рубятся
  lg.putImageData(d, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(l, 0, 0, lw * 2, lh * 2); if (spark) { g.save(); g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(sparks(), 'repeat'); g.fillRect(0, 0, w, hh); g.restore(); } return c;
}
const seedOf = (id) => id.length * 7 + id.charCodeAt(0) * 3 + id.charCodeAt(id.length - 1);
/** Полотно со складками, верхний край — отрез. Зерно одно и то же: хвост на полке и вытянутое полотно — одна ткань. */
export function drawCloth(id, thumb, width, height) {
  const W = width * PX, pad = 6 * PX, S = SHEEN[byId(FABRICS, id)?.family] || SHEEN.cotton, [c, g] = sheet(W + pad * 2, Math.round(height * PX) + pad), r = mulberry32(seedOf(id)), ph = r() * 6, H = c.height;
  const edge = (y, k) => Math.sin(y / (26 * PX) + ph + (k > 0 ? 1.4 : 0)) * 1.3 * PX, F = [0, 1, 2].map((i) => ({ f: 1.15 + i * 1.05 + r() * .5, p: r() * TAU, a: [1, .62, .34][i], m: .35 + r() * .5, q: r() * TAU, v: (.7 + r() * .7) / (44 * PX) })), norm = F.reduce((q, x) => q + x.a * x.f, 0) * .8, rows = new Float32Array(3);
  const light = (x, y) => { if (!x) for (let i = 0; i < 3; i++) rows[i] = F[i].p + F[i].m * Math.sin(y * F[i].v + F[i].q); const u = x / c.width; let sl = 0, hi = 0; for (let i = 0; i < 3; i++) { const a = TAU * F[i].f * u + rows[i]; sl -= F[i].a * F[i].f * Math.sin(a); hi += F[i].a * Math.cos(a); } sl /= norm; let t = S.rim ? .26 + S.k * sl + S.rim * sl * sl : .46 + S.k * sl + .10 * hi; if (S.hi) { const z = (sl - S.at) / .17; t += S.hi * (.75 + .25 * Math.sin(y * .012 + x * .05)) * Math.exp(-z * z); } return t; };
  g.beginPath(); g.moveTo(pad + edge(0, -1), 7 * PX); g.bezierCurveTo(pad + W * .3, 3 * PX, pad + W * .62, 10 * PX, pad + W + edge(0, 1), 5 * PX);
  for (let y = 5 * PX; y <= H; y += 4 * PX) g.lineTo(pad + W + edge(y, 1), y); g.lineTo(pad + W + edge(H, 1), H); g.lineTo(pad + edge(H, -1), H); for (let y = H; y >= 7 * PX; y -= 4 * PX) g.lineTo(pad + edge(y, -1), y); g.closePath();
  g.save(); g.shadowColor = 'rgba(59,33,64,.34)'; g.shadowBlur = 5 * PX; g.shadowOffsetY = 2 * PX; g.fillStyle = byId(FABRICS, id)?.color || '#cbb'; g.fill(); g.restore();
  g.save(); g.clip(); g.drawImage(dye(id, thumb, c.width, H, light, S), 0, 0); g.strokeStyle = 'rgba(255,255,255,.34)'; g.lineWidth = 1.4 * PX; g.stroke(); g.restore(); c._pad = pad / PX; return c;
}
/** Валик: та же ткань, намотанная на трубку. Рисунок сжимается к краям, как на цилиндре; блик лежит вдоль. */
export function drawRoll(id, thumb) {
  const W = ROLL.w * PX, H = (ROLL.body + 14) * PX, [c, g] = sheet(W, H), x = (ROLL.w - ROLL.cloth) / 2 * PX, w = ROLL.cloth * PX, y = 4 * PX, b = ROLL.body * PX, S = SHEEN[byId(FABRICS, id)?.family] || SHEEN.cotton, r = mulberry32(seedOf(id) + 5); c.className = 'drum';
  g.save(); g.shadowColor = 'rgba(59,33,64,.5)'; g.shadowBlur = 8 * PX; g.shadowOffsetY = H * 2; g.fillStyle = '#000'; g.beginPath(); g.ellipse(W / 2, y + b * .96 - H * 2, w * .52, 5 * PX, 0, 0, TAU); g.fill(); g.restore();   // мягкая тень: фигура стоит за краем холста, filter: blur в Safari не работает
  // трубка из картона выглядывает с торцов
  const tube = g.createLinearGradient(0, y + b * .24, 0, y + b * .78); tube.addColorStop(0, '#d9bf8d'); tube.addColorStop(.3, '#fff3d8'); tube.addColorStop(1, '#a98350'); g.fillStyle = tube; g.beginPath(); g.roundRect(2.5 * PX, y + b * .25, W - 5 * PX, b * .5, 5 * PX); g.fill();
  const wob = [r() * TAU, r() * TAU], lay = b * (.60 + r() * .08), row = new Float32Array(b), light = (px, py) => { if (!px) { const a = Math.asin(clamp((py + .5) / b * 2 - 1, -1, 1)), lit = Math.cos(a + .62), z = (a + .62) / .20; row[py] = S.rim ? .10 + S.rim * (1 - Math.cos(a)) * .9 + .12 * lit : .10 + .44 * lit + S.hi * .95 * Math.exp(-z * z); } const u = px / w, end = Math.min(u, 1 - u); let t = row[py] + .05 * Math.sin(u * 9 + wob[0]) + .04 * Math.sin(u * 21 + wob[1]); const e = py - lay - Math.sin(u * 5 + wob[1]) * 1.6; if (e > 0 && e < 7) t -= .15 * (1 - e / 7); else if (e <= 0 && e > -6) t += .08 * (1 + e / 6); if (end < .05) t -= (.05 - end) * 4; return t; };
  g.save(); g.beginPath(); g.roundRect(x, y, w, b, [7 * PX, 7 * PX, 9 * PX, 9 * PX]); g.clip(); g.drawImage(dye(id, thumb, w, b, light, { spark: S.spark, bend: (q) => (Math.asin(clamp((q + .5) / b * 2 - 1, -1, 1)) + 2) * b / 2 }), x, y); g.restore();
  return c;
}

export function createUI({ root, audio, haptic, M = null, core = null, save = null }) {
  root.classList.add('ta');
  const buzz = (n) => haptic?.(n), snd = (n, o) => audio?.play(n, o);
  root.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute"><defs><radialGradient id="ta-gold" cx=".34" cy=".26" r=".95"><stop offset="0" stop-color="#ffedbd"/><stop offset=".42" stop-color="#e2ba69"/><stop offset="1" stop-color="#a87a34"/></radialGradient></defs></svg>');
  const L = {}; for (const k of ['hud', 'chips', 'tray', 'next', 'pull', 'bubble', 'toast', 'hint', 'pages', 'curtain', 'loading']) { L[k] = h('div', 'l-' + k); root.append(L[k]); }
  for (const k of ['chips', 'tray', 'next', 'bubble', 'toast', 'hint', 'curtain', 'loading', 'pull']) L[k].hidden = true;
  // касания интерфейса до холста не доходят
  for (const k of ['hud', 'chips', 'tray', 'next', 'pages']) for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) L[k].addEventListener(t, (e) => e.stopPropagation());

  // ── размеры: --w, --h — кадр в px, --k — масштаб деталей (0,76 на 320×568 … 1,1 на 430×932) ──
  let W = 0, H = 0, K = 1;
  function fit() { const w = root.clientWidth, hh = root.clientHeight; if (!w || !hh || (w === W && hh === H)) return; W = w; H = hh; K = clamp(Math.min(w / 390, hh / 780), .76, 1.12); root.style.setProperty('--w', w + 'px'); root.style.setProperty('--h', hh + 'px'); root.style.setProperty('--k', K.toFixed(3)); root.classList.toggle('low', hh < 640); trayFit?.(); }
  let trayFit = null; new ResizeObserver(fit).observe(root); fit();
  const at = (e) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  // ── кнопка: вжимается под пальцем в том же кадре, звук и вибрация — сразу; действие — на отпускании ──
  function press(e, fn, { sound = 'tap', buzzName = 'tick' } = {}) {
    let id = null, played = false; const off = () => { id = null; e.classList.remove('down'); };
    e.addEventListener('pointerdown', (ev) => { if (id != null || e.disabled) return; id = ev.pointerId; e.classList.add('down'); played = !!audio?.ready; if (played) snd(sound); buzz(buzzName); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) e.addEventListener(t, (ev) => { if (ev.pointerId === id) off(); });
    e.addEventListener('click', (ev) => { ev.stopPropagation(); audio?.unlock(); if (!played) snd(sound); played = false; fn(ev); }); return e;
  }
  const btn = (cls, html, fn, o = {}) => { const b = h('button', 'btn ' + cls, html); b.type = 'button'; if (o.label) b.setAttribute('aria-label', o.label); return press(b, fn, o); };
  const mainBtn = (label, fn) => btn('main', `<span>${label}</span>`, fn, { sound: 'next', buzzName: 'pop' });

  // ── медальон пожелания ──
  function medal(id, got = 0) {
    const m = h('div', 'medal'), src = art('ui/wish_' + id + '.webp'); m.setAttribute('role', 'img'); m.innerHTML = `<i class="pale"><img src="${src}" alt="" draggable="false"></i><i class="full"><b><s><img src="${src}" alt="" draggable="false"></s></b></i><em></em>`;
    m.set = (g, loud) => { if (m.got === g) return; const up = g > (m.got || 0); m.got = g; m.style.setProperty('--g', g); m.classList.toggle('done', g >= 1); m.setAttribute('aria-label', T(WISHES[id]) + (g >= 1 ? ' ✓' : '')); if (loud && up) { anim(m, [{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], 420, { easing: EASE.back }); if (g >= 1) { snd('gem'); buzz('tick'); } } };
    m.set(got); return m;
  }
  const heart = (cls = '') => { const e = h('i', 'heart ' + cls, `<svg viewBox="0 0 24 24"><path class="bed" d="${HEART}"/></svg><u><svg viewBox="0 0 24 24"><path class="red" d="${HEART}"/><path class="shine" d="M7.2 7.4c-1 .6-1.5 1.6-1.4 2.8"/></svg></u>`); e.set = (v) => { e.dataset.v = v >= 1 ? 1 : v >= .5 ? .5 : 0; }; e.set(0); return e; };
  const star = () => { const e = h('i', 'star', `<svg viewBox="0 0 24 24"><path class="bed" d="${STAR}"/><path class="gold" d="${STAR}"/></svg>`); return e; };
  const portrait = (id, cls = '') => { const c = byId(CLIENTS, id), e = h('div', 'cameo ' + cls, `<b>${T(c?.name).slice(0, 1)}</b>`), i = new Image(); i.alt = T(c?.name); i.draggable = false; i.onload = () => e.append(i); i.src = art('heroines/' + id + '/portrait.webp'); return e; };

  // ───────────────────────────── верх: нитка, монеты, меню, пожелания ─────────────────────────────
  const hud = { coins: h('div', 'coins'), steps: h('div', 'steps'), menu: h('div', 'menu'), wishes: h('div', 'wishes'), hearts: h('div', 'hearts') };
  L.hud.append(hud.coins, hud.steps, hud.menu, hud.wishes, hud.hearts); for (const k in hud) hud[k].hidden = true;
  const N = { k: null, n: 0 };
  function steps(k, n = 6) {
    if (k == null) { hud.steps.hidden = true; N.k = null; return; }
    if (N.n !== n) { N.n = n; hud.steps.innerHTML = '<i class="line"></i><i class="yarn"></i>' + '<b></b>'.repeat(n) + '<svg class="pin" viewBox="0 0 34 10"><path d="M1 5C1 3.2 3 2.4 5.4 2.4 14 2.4 24 4 33.4 5 24 6 14 7.6 5.4 7.6 3 7.6 1 6.8 1 5z" fill="url(#ta-pin)"/><path d="M4 5h4.6" stroke="#fbf6ec" stroke-width="1.7" stroke-linecap="round"/><defs><linearGradient id="ta-pin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4dfae"/><stop offset=".5" stop-color="#c79b4b"/><stop offset="1" stop-color="#7d5a24"/></linearGradient></defs></svg>'; [...hud.steps.querySelectorAll('b')].forEach((b, i) => b.style.setProperty('--i', n > 1 ? i / (n - 1) : 0)); }
    const first = N.k == null, moved = N.k !== k; N.k = k; hud.steps.hidden = false; hud.steps.classList.toggle('slat', UI.table.includes(k)); hud.steps.setAttribute('role', 'img'); hud.steps.setAttribute('aria-label', `${T(TEXT.step)} ${Math.min(k + 1, n)} / ${n}`);
    const s = n > 1 ? clamp(k / (n - 1)) : 0, len = hud.steps.clientWidth || 150, tail = 16; hud.steps.querySelector('.yarn').style.transform = `scaleX(${((tail + s * len) / (tail + len)).toFixed(4)})`; hud.steps.querySelector('.pin').style.transform = `translateX(${(s * len + (k >= n ? 9 : 0)).toFixed(1)}px)`; hud.steps.querySelectorAll('b').forEach((b, i) => { b.className = i < k ? 'was' : i === k ? 'now' : ''; if (i === k && moved && !first) anim(b, [{ scale: '1' }, { scale: '1.7' }, { scale: '1' }], 420, { delay: 420, easing: EASE.back }); });
    if (first) anim(hud.steps, [{ transform: 'translateY(-30px)' }, { transform: 'none' }], 420);
  }
  let wishKey = '', medals = [];
  function wishes(order, got = []) {
    root.classList.toggle('has-wishes', !!order); if (!order) { hud.wishes.hidden = true; wishKey = ''; return; }
    const key = order.id + order.wishes.join(); hud.wishes.hidden = false;
    if (key !== wishKey) { wishKey = key; medals = order.wishes.map((w, i) => medal(w, got[i] || 0)); hud.wishes.replaceChildren(...medals); medals.forEach((m, i) => anim(m, [{ transform: 'translateY(-46px) scale(.7)' }, { transform: 'none' }], 460, { delay: 60 * i, easing: EASE.back })); } else medals.forEach((m, i) => m.set(got[i] || 0, true));
  }
  let coinNow = null, coinRaf = 0;
  /** Число бежит к новому значению; звон — каждые несколько монет. */
  function countTo(el, from, to, ms, onTick) { cancelAnimationFrame(el._raf); if (from === to || still.matches) { el.textContent = to; return; } const t0 = performance.now(); let shown = null; const f = () => { const t = clamp((performance.now() - t0) / ms), v = Math.round(lerp(from, to, ease.out3(t))); if (v !== shown) { shown = v; el.textContent = v; onTick?.(t); } if (t < 1) el._raf = requestAnimationFrame(f); }; f(); el._last = setTimeout(() => { el.textContent = to; }, ms + 60); }
  function coins(n) { if (n == null) { hud.coins.hidden = true; coinNow = null; return; } const was = coinNow; coinNow = n; if (hud.coins.hidden) { hud.coins.hidden = false; hud.coins.innerHTML = COIN + '<span></span>'; hud.coins.setAttribute('aria-label', T(TEXT.coins)); } const e = hud.coins.lastChild; if (was == null || was === n) e.textContent = n; else { countTo(e, was, n, 520); anim(hud.coins, [{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'none' }], 380, { easing: EASE.back }); } trayAfford(); }
  let heartEls = null;
  function hearts(n) { if (n == null) { hud.hearts.hidden = true; heartEls = null; return; } if (!heartEls) { heartEls = [heart(), heart(), heart()]; hud.hearts.replaceChildren(...heartEls); hud.hearts.hidden = false; } heartEls.forEach((e, i) => { const v = clamp(n - i), old = +e.dataset.v; e.set(v); if (v > old) { anim(e, [{ transform: 'scale(1)' }, { transform: 'scale(1.4)' }, { transform: 'none' }], 460, { easing: EASE.back }); snd('heart', { n: i }); buzz('pop'); } }); }
  function menu(cb) { hud.menu.hidden = !cb; if (cb) hud.menu.replaceChildren(btn('round', svg('sliders'), () => cb(), { label: T(TEXT.settings) })); }

  // ───────────────────────────── лоток ─────────────────────────────
  const cards = new Map();                                      // id → { roll, flap, long } | { th }: рисуем образец один раз
  let tray = null;                                              // { items, cells: Map, onPick, onPull, onBuy, scroll }
  const shelf = h('div', 'shelf'), row = h('div', 'row'), cap = h('div', 'cap'); shelf.append(row); L.tray.append(cap, shelf);
  let ripe = 0, ripening = null, queue = [];                    // ripe — образцы «Облика» и рисунки тканей пришли, полка перерисована по ним
  function pictures(it) {
    const f = isFabric(it.id); let c = cards.get(it.id); if (c && c.ripe === ripe && (f || c.th === it.thumb)) return c; const th = it.thumb && it.thumb.width ? it.thumb : blank(it.id);
    c = f ? { th, roll: drawRoll(it.id, th), flap: drawCloth(it.id, th, ROLL.cloth, ROLL.flap + 10) } : { th }; c.ripe = ripe; cards.set(it.id, c); return c;
  }
  /** Длинное полотно: рисуется при касании рулона — к началу вытягивания оно уже готово. */
  const unroll = (id) => { const p = cards.get(id); return p?.roll ? (p.long ||= drawCloth(id, p.th, ROLL.cloth, Math.min(560, H * .72))) : null; };
  /** После загрузки рисует все рулоны заранее, по одному за UI.slice мс: лоток потом открывается без заминки. */
  function ripen() {
    if (ripening || !ui.M) return; const maps = FABRICS.filter((f) => f.map && !printOf(f.id)).map((f) => new Promise((r) => { const im = prints.get(f.map); im.addEventListener('load', r); im.addEventListener('error', r); }));
    ripening = Promise.all([ui.M.thumbsReady?.(), ...maps]).then(() => { ripe++; const mine = tray ? tray.items.map((x) => x.id) : []; queue = [...mine, ...FABRICS.map((f) => f.id).filter((id) => !mine.includes(id))]; pump(); }, () => {});
  }
  function pump() {
    const id = queue.shift(); if (!id) return; if (P) { queue.unshift(id); setTimeout(pump, 300); return; }
    const it = tray?.items.find((x) => x.id === id), e = tray?.cells.get(id); try { if (it) { const n = cell(it); if (e) { e.lift.replaceWith(n.lift); e.lift = n.lift; } } else pictures({ id, thumb: ui.M.thumb?.(id, 128) }); } catch (x) { log('event', 'thumb', id + ' ' + x.message); } setTimeout(pump, UI.slice);
  }
  function blank(id) { const c = h('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), d = item(id); g.fillStyle = d?.color || '#e9dcc6'; g.fillRect(0, 0, 64, 64); return c; }
  function cell(it) {
    const e = h('div', 'cell ' + (isFabric(it.id) ? 'roll' : 'piece')), p = pictures(it); e.dataset.id = it.id; e.setAttribute('role', 'button');
    const lift = h('div', 'lift'); if (p.roll) { const f = h('div', 'flap'); f.append(p.flap); lift.append(f, p.roll); } else { const c = h('div', 'card'); c.append(p.th); lift.append(c); }
    const band = h('div', 'band', `${COIN}<span>${it.price ?? ''}</span>`); lift.append(band); e.append(lift); e.lift = lift; return e;
  }
  const copy = (c, cls = '') => { const n = h('canvas', cls); n.width = c.width; n.height = c.height; n.getContext('2d').drawImage(c, 0, 0); return n; };
  const paintCell = (e, it) => { e.classList.toggle('on', !!it.on); e.classList.toggle('locked', !!it.locked); e.setAttribute('aria-label', T(item(it.id)?.name) + (it.locked ? ', ' + it.price : '')); };
  function trayAfford() { if (tray) for (const [id, e] of tray.cells) { const it = tray.items.find((x) => x.id === id); e.classList.toggle('dear', !!it.locked && coinNow != null && it.price > coinNow); } }
  function caption(id, soft) { const s = T(id ? item(id)?.name : tray && isFabric(tray.items[0]?.id) ? TEXT.which : ''); cap.classList.toggle('ask', !id); if (cap.textContent === s) return; cap.textContent = s; if (!soft) anim(cap, [{ transform: 'translateX(-14px)' }, { transform: 'none' }], 300); }

  function setTray(o) {
    if (!o) { if (!tray) return; tray = null; pan.reset(); root.classList.remove('has-tray'); const e = L.tray; const a = anim(e, [{ transform: 'none' }, { transform: 'translateY(105%)' }], 240, { easing: EASE.in, fill: 'forwards' }); const hide = () => { if (!tray) e.hidden = true; a?.cancel(); }; if (a) a.onfinish = hide; else hide(); return; }
    // kin — на полке те же рулоны, возможно в другом порядке: после покупки шаг ставит открытое вперёд. Полку не пересобираем, прокрутку не теряем
    const old = tray, kin = !!old && old.items.length === o.items.length && o.items.every((x) => old.cells.has(x.id)), was = kin ? new Map(old.items.map((x) => [x.id, x])) : null, left = kin && old.items.some((x, i) => x.id !== o.items[i].id) ? new Map(o.items.map((x) => [x.id, old.cells.get(x.id).offsetLeft])) : null;
    ripen(); tray = { ...o, cells: kin ? old.cells : new Map() }; const hidden = L.tray.hidden || !old; L.tray.hidden = false; L.tray.getAnimations?.().forEach((a) => a.cancel()); root.classList.add('has-tray');
    if (!kin) row.replaceChildren(...o.items.map((it) => { const e = cell(it); tray.cells.set(it.id, e); return e; })); else if (left) o.items.forEach((it, i) => { const e = tray.cells.get(it.id); if (row.children[i] !== e) row.insertBefore(e, row.children[i] || null); });
    let fresh = null; for (const it of o.items) { const e = tray.cells.get(it.id); paintCell(e, it); if (was?.get(it.id).locked && !it.locked) { freed(e); fresh = e; } }
    trayAfford(); fit(); trayFit(); const on = o.items.find((x) => x.on); caption(fresh?.dataset.id || on?.id || null, hidden);
    if (!kin) pan.jump(on ? tray.cells.get(on.id) : null); else { if (left) resettle(left, fresh); pan.show(fresh || (on && !was.get(on.id).on ? tray.cells.get(on.id) : null), fresh && left ? left.get(fresh.dataset.id) - fresh.offsetLeft : 0); }
    if (hidden) { anim(L.tray, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 420); [...row.children].slice(0, 8).forEach((e, i) => anim(e, [{ transform: `translateX(${60 + i * 16}px)` }, { transform: 'none' }], 520, { delay: 90 + i * 34, easing: EASE.out })); }
  }
  /** Порядок на полке сменился: рулоны переезжают на новые места. Купленный ведёт сама прокрутка (pan.show). left — где кто стоял. */
  function resettle(left, fresh) { for (const [id, x] of left) { const e = tray.cells.get(id), dx = x - e.offsetLeft; if (dx && e !== fresh) anim(e, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], 460, { easing: EASE.io }); } }
  /** Куплено: бандероль соскальзывает, хвост ткани разворачивается. */
  function freed(e) { const b = e.querySelector('.band'); b.style.display = 'flex'; const a = anim(b, [{ transform: 'none' }, { transform: 'translateY(-6px) rotate(-3deg)', offset: .25 }, { transform: 'translateY(70px) rotate(16deg)' }], 520, { easing: EASE.in }); const end = () => { b.style.display = ''; }; if (a) a.onfinish = end; else end(); const f = e.querySelector('.flap'); if (f) anim(f.firstChild, [{ transform: 'translateY(80%)' }, { transform: 'none' }], 620, { delay: 160, easing: EASE.back }); anim(e.lift, [{ transform: 'none' }, { transform: 'scale(1.1)' }, { transform: 'none' }], 460, { delay: 120, easing: EASE.back }); }

  /** Прокрутка пальцем с инерцией. Направление решается на первых UI.axis px и до конца жеста не меняется: вдоль — едет ряд, вверх — тянется рулон. Второй палец не слышим. */
  function scroller(view, track, { cellOf, onTap, pullable, pull }) {
    let x = 0, v = 0, min = 0, g = null, raf = 0, last = 0, goal = null, ride = null; const samples = [];
    const carry = (d) => { if (!ride) return; ride.d = d; const go = Math.abs(d) > .4; ride.e.style.transform = go ? `translateX(${d.toFixed(1)}px)` : ''; ride.e.style.zIndex = go ? 2 : ''; if (!go) ride = null; };   // купленный рулон едет поверх соседей в один такт с полкой: из-под пальца сразу в середину
    const put = () => { track.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`; };
    const measure = () => { const free = view.clientWidth - track.scrollWidth; min = Math.min(0, free); track.style.marginLeft = view.classList.contains('mid') && free > 0 ? free / 2 + 'px' : ''; if (!g) { x = clamp(x, min, 0); put(); } };
    const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    const tick = () => { raf = 0; const t = performance.now(), dt = Math.min(.05, (t - last) / 1000); last = t; if (ride) carry(damp(ride.d, 0, UI.spring * UI.glide, dt)); if (g) { if (ride) run(); return; }
      if (goal != null) { x = damp(x, goal, UI.spring * UI.glide, dt); if (Math.abs(x - goal) < .4) { x = goal; goal = null; } } else { x += v * dt; v *= Math.exp(-UI.friction * dt); const edge = x > 0 ? 0 : x < min ? min : null; if (edge != null) { v *= Math.exp(-UI.spring * dt); x = damp(x, edge, UI.spring, dt); if (Math.abs(x - edge) < .4 && Math.abs(v) < 20) { x = edge; v = 0; } } }
      put(); if (ride || goal != null || Math.abs(v) > 6 || x > 0 || x < min) run(); else v = 0; };
    const down = (e) => { if (g) return; const c = cellOf(e.target); if (c && pullable?.(c)) setTimeout(() => { if (g) pull.ready?.(c); }, 0); g = { id: e.pointerId, c, x0: e.clientX, y0: e.clientY, sx: x, mode: null, moving: Math.abs(v) > 60 }; v = 0; goal = null; samples.length = 0; samples.push([e.timeStamp, e.clientX]); try { view.setPointerCapture(e.pointerId); } catch { /* палец уже ушёл */ } if (c && !g.moving) c.classList.add('down'); };
    const move = (e) => { if (!g || e.pointerId !== g.id) return; const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.mode && Math.hypot(dx, dy) >= UI.axis) { g.mode = -dy > Math.abs(dx) && g.c && pullable?.(g.c) ? 'pull' : Math.abs(dx) >= Math.abs(dy) ? 'scroll' : g.c && -dy > 0 && pullable ? 'stuck' : 'idle'; g.c?.classList.remove('down'); if (g.mode === 'pull') pull.start(g.c, e); if (g.mode === 'scroll') g.sx = x - dx; }
      if (g.mode === 'scroll') { const raw = g.sx + dx; x = raw > 0 ? raw * UI.rubber : raw < min ? min + (raw - min) * UI.rubber : raw; put(); const t = e.timeStamp; samples.push([t, e.clientX]); while (samples.length > 2 && t - samples[0][0] > 90) samples.shift(); }
      else if (g.mode === 'pull') pull.move(e); };
    const up = (e) => { if (!g || e.pointerId !== g.id) return; const k = g; g = null; k.c?.classList.remove('down'); const ok = e.type === 'pointerup';
      if (k.mode === 'pull') pull.end(e, ok); else if (k.mode === 'scroll') { const a = samples[0], b = samples.at(-1), t = e.timeStamp; v = ok && b && t - b[0] < UI.rest && b[0] > a[0] ? clamp((b[1] - a[1]) / (b[0] - a[0]) * 1000, -UI.vmax, UI.vmax) : 0; run(); } else if (k.mode === 'stuck') onTap(k.c, true); else if (!k.mode && ok && k.c && !k.moving) onTap(k.c); else run(); };
    view.addEventListener('pointerdown', down); view.addEventListener('pointermove', move); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(t, up);
    view.addEventListener('wheel', (e) => { e.preventDefault(); goal = null; v = 0; x = clamp(x - (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY), min, 0); put(); }, { passive: false });
    const centre = (c) => clamp(view.clientWidth / 2 - (c.offsetLeft + c.offsetWidth / 2), min, 0);
    return { measure, reset() { if (g) { const k = g; g = null; k.c?.classList.remove('down'); if (k.mode === 'pull') pull.end(null, false); } v = 0; goal = null; }, jump(c) { carry(0); measure(); x = c ? centre(c) : 0; v = 0; goal = null; put(); }, show(c, from = 0) { if (!c || g) return; const l = c.offsetLeft + x, r = l + c.offsetWidth; if (l < 16 || r > view.clientWidth - 16) goal = centre(c); if (from && !still.matches) { carry(0); ride = { e: c, d: from }; carry(from); } if (ride || goal != null) run(); }, get x() { return x; } };
  }

  // Вытягивание: полотно выходит из-за валика и идёт за пальцем; лист лежит слоем выше лотка и обрезан по валику.
  const strip = h('div', 'strip'), slip = h('div', 'slip'); strip.append(slip); L.pull.append(strip); let P = null;
  const pull = {
    ready(c) { unroll(c.dataset.id); },
    start(c, e) {
      const id = c.dataset.id, r = root.getBoundingClientRect(), d = c.querySelector('.drum, .card').getBoundingClientRect(), [x, y] = at(e), draw = tray.onPull?.(id, x, y, 'start') !== false, p = cards.get(id);
      P = { id, c, x0: d.left - r.left + d.width / 2, y0: d.top - r.top, ax: x, ay: y, x, y, lean: 0, k: 1, draw, given: false, roll: !!p.roll, sound: null, vy: 0, t: performance.now() };
      c.classList.add('pulled'); buzz('tick'); P.sound = audio?.loop?.('rustle'); P.sound?.set({ gain: .35, rate: 1 });
      if (draw) { slip.replaceChildren(P.roll ? unroll(id) : copy(p.th, 'loose')); L.pull.hidden = false; strip.style.height = (P.roll ? P.y0 + 6 * K : H) + 'px'; strip.style.left = P.x0 + 'px'; strip.classList.toggle('loose', !P.roll); place(); raf(); }
    },
    move(e) { if (!P) return; const [x, y] = at(e), t = performance.now(); P.vy = lerp(P.vy, Math.abs(y - P.y) / Math.max(1, t - P.t), .4); P.t = t; P.x = x; P.y = y; const far = P.ay - y > UI.pull; if (far !== P.given) { P.given = far; if (far) { buzz('pop'); } } P.sound?.set({ gain: clamp(.2 + P.vy * .7, 0, 1), rate: clamp(.8 + P.vy * .4, .7, 1.5) }); tray?.onPull?.(P.id, x, y, 'move'); if (P.draw) place(); },
    end(e, ok) {
      if (!P) return; const p = P, give = ok && p.given; P = null; p.sound?.stop(); p.c.classList.remove('pulled'); if (e && ok) { [p.x, p.y] = at(e); } tray?.onPull?.(p.id, p.x, p.y, give ? 'end' : 'cancel'); log('input', 'pull', p.id + (give ? ' end' : ' cancel'));
      if (!p.draw) return; const from = slip.style.transform, a = give ? anim(slip, [{ transform: from }, { transform: `translate3d(${(W / 2 - p.x0).toFixed(1)}px,${-H * .55}px,0) scale(.5,.8)` }], 300, { easing: EASE.in, fill: 'forwards' }) : anim(slip, [{ transform: from }, { transform: p.roll ? `translate3d(0,${8 * K}px,0)` : `translate3d(0,${p.y0}px,0) scale(.8)` }], 260, { easing: EASE.io, fill: 'forwards' });
      if (give) snd('whoosh'); const done = () => { if (!P) { L.pull.hidden = true; slip.replaceChildren(); } a?.cancel(); }; if (a) a.onfinish = done; else done();
    },
  };
  function place() { const up = P.roll ? Math.max(ROLL.flap * K * .55, P.y0 - P.y + UI.reach) : 0, dx = P.x - P.x0; slip.style.transform = P.roll ? `translate3d(${P.lean.toFixed(1)}px,${(P.y0 + 6 * K - up).toFixed(1)}px,0) skewX(${(-Math.atan2(P.lean, Math.max(60, up)) * 57.3).toFixed(2)}deg)` : `translate3d(${P.lean.toFixed(1)}px,${(P.y - 54 * K).toFixed(1)}px,0) rotate(${clamp((dx - P.lean) * .16, -14, 14).toFixed(1)}deg)`; }
  /** Наклон полотна догоняет палец — ткань мягкая, а не доска. */
  function raf() { let l = performance.now(); const f = () => { if (!P || !P.draw) return; const t = performance.now(), dt = Math.min(.05, (t - l) / 1000); l = t; P.lean = damp(P.lean, P.x - P.x0, P.roll ? 11 : 20, dt); place(); requestAnimationFrame(f); }; f(); }

  const pan = scroller(shelf, row, {
    cellOf: (t) => t.closest?.('.cell'), pull, pullable: (c) => !!tray?.onPull && !tray.items.find((x) => x.id === c.dataset.id)?.locked,
    onTap(c, stuck) {
      const it = tray?.items.find((x) => x.id === c.dataset.id); if (!it) return; audio?.unlock();
      if (it.locked) {
        const dear = c.classList.contains('dear'), no = (e) => anim(e, [{ transform: 'none' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'none' }], 320, { easing: 'linear' }); snd(dear ? 'pin' : 'tap'); buzz('tick');
        if (!stuck) { log('input', 'buy', it.id); tray.onBuy?.(it.id); } if (dear && !hud.coins.hidden) no(hud.coins); if ((dear || stuck) && !c.getAnimations?.().length) no(c.lift); return;   // не по карману: качают головой рулон и кошелёк — без слов; шаг мог качнуть рулон сам
      }
      snd('tap'); buzz('tick'); log('input', 'pick', it.id); caption(it.id); for (const [id, e] of tray.cells) e.classList.toggle('on', id === it.id); const f = c.querySelector('.flap canvas'); if (f) anim(f, [{ transform: 'none' }, { transform: 'translateY(-12px)' }, { transform: 'none' }], 520, { easing: EASE.back }); pan.show(c); tray.onPick?.(it.id);
    },
  });
  trayFit = () => { if (tray) pan.measure(); chipPan?.measure(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pan.reset(); chipPan?.reset(); } });   // свернули посреди жеста — палец больше не вернётся

  // ───────────────────────────── чипы и печать «дальше» ─────────────────────────────
  const chipRow = h('div', 'row'); L.chips.append(chipRow); let chipCb = null, chipList = [], chipEls = new Map(), chipPan = null;
  chipPan = scroller(L.chips, chipRow, { cellOf: (t) => t.closest?.('.chip'), onTap(c) { const id = c.dataset.id; audio?.unlock(); snd('tap'); buzz('tick'); log('input', 'chip', id); chipPan.show(c); chipCb?.(id); } });
  function face(icon) {
    if (icon && icon.nodeType) return icon; if (icon && icon.shape) return h('span', '', dressIcon(icon.shape, icon.part || null)); const s = String(icon || '');
    if (/^#[0-9a-f]{3,8}$/i.test(s)) { const e = h('span', 'dot'); e.style.background = s; return e; } if (PART_ICONS[s]) return h('span', '', dressIcon({ len: .8, full: .62, sleeve: .5, puff: .5, neck: 'heart', over: s === 'over' ? 1 : 0 }, PART_ICONS[s][0])); if (ICONS[s]) return h('span', '', svg(s)); return text('span', 'word', s.slice(0, 4));
  }
  function chips(list, cb) {
    if (!list) { L.chips.hidden = true; root.classList.remove('has-chips'); chipList = []; chipEls = new Map(); return; } const same = chipList.length === list.length && chipList.every((x, i) => x.id === list[i].id && x.icon === list[i].icon), fresh = L.chips.hidden; chipCb = cb; chipList = list.map((x) => ({ ...x })); L.chips.hidden = false; root.classList.add('has-chips');
    if (!same) { chipEls = new Map(); chipRow.replaceChildren(...list.map((c) => { const e = h('div', 'chip'); e.setAttribute('role', 'button'); e.dataset.id = c.id; e.append(face(c.icon)); if (c.label) e.setAttribute('aria-label', T(c.label)); chipEls.set(c.id, e); return e; })); fit(); chipPan.jump(null); }
    list.forEach((c) => chipEls.get(c.id).classList.toggle('on', !!c.on)); if (fresh || !same) [...chipRow.children].forEach((e, i) => anim(e, [{ transform: 'scale(.55)' }, { transform: 'none' }], 340, { delay: i * 24, easing: EASE.back }));   // всплывают на месте: въезд снизу обрезался бы краем ряда
  }
  let nextState = null, nextBtn = null;
  function next(o) {
    if (!o) { L.next.hidden = true; nextState = null; return; } const en = o.enabled !== false, icon = o.icon || 'next';
    if (!nextBtn || nextState?.icon !== icon) { nextBtn = btn('seal', SEAL + svg(icon), () => { if (nextState?.enabled) nextState.onTap?.(); }, { label: T(TEXT.next), sound: 'next', buzzName: 'pop' }); L.next.replaceChildren(nextBtn); }
    const was = nextState; nextState = { enabled: en, onTap: o.onTap, icon }; L.next.hidden = false; nextBtn.disabled = !en; if (!was) anim(nextBtn, [{ transform: 'translateY(40px) scale(.7)' }, { transform: 'none' }], 460, { easing: EASE.back }); else if (en && !was.enabled) anim(nextBtn, [{ transform: 'scale(1.34) rotate(-9deg)' }, { transform: 'scale(.95)', offset: .6 }, { transform: 'none' }], 380);
  }

  // ───────────────────────────── реплика, тост, рука-призрак ─────────────────────────────
  let bubbleT = 0, toastT = 0;
  /** Сжать абзац до самой длинной строки: иначе перенос оставляет справа пустое поле. */
  function snug(p) { p.style.width = ''; const r = document.createRange(); r.selectNodeContents(p); const b = [...r.getClientRects()]; if (b.length > 1) { const l = Math.min(...b.map((x) => x.left)), m = Math.max(...b.map((x) => x.right)), c = getComputedStyle(p); p.style.width = Math.ceil(m - l + parseFloat(c.paddingLeft) + parseFloat(c.paddingRight) + 1) + 'px'; } }
  function bubble(s, id) { clearTimeout(bubbleT); if (!s) { if (L.bubble.hidden) return; const a = anim(L.bubble, [{ transform: 'none' }, { transform: 'translateY(-130%)' }], 220, { easing: EASE.in, fill: 'forwards' }), end = () => { L.bubble.hidden = true; root.classList.remove('has-bubble'); a?.cancel(); }; if (a) a.onfinish = end; else end(); return; } L.bubble.getAnimations?.().forEach((a) => a.cancel()); const say = text('p', '', T(s)); L.bubble.replaceChildren(box('strip2', id ? portrait(id, 'small') : null, say)); L.bubble.hidden = false; snug(say); root.classList.add('has-bubble'); anim(L.bubble, [{ transform: 'translateY(-60px) scale(.9)' }, { transform: 'none' }], 420, { easing: EASE.back }); }
  function toast(s) { clearTimeout(toastT); L.toast.replaceChildren(text('p', '', T(s))); L.toast.hidden = false; anim(L.toast, [{ transform: 'translateY(22px) scale(.94)' }, { transform: 'none' }], 260, { easing: EASE.back }); toastT = setTimeout(() => { L.toast.hidden = true; }, UI.toast); }
  let hintKey = '';
  function hint(o) {
    if (!o) { L.hint.hidden = true; hintKey = ''; return; } const f = o.from || { x: W / 2, y: H / 2 }, t = o.to || (o.kind === 'drag' || o.kind === 'swipe' ? { x: f.x, y: f.y - 130 } : f), key = o.kind + T(o.text || '');
    if (hintKey !== key) { hintKey = key; L.hint.hidden = false; L.hint.className = 'l-hint k-' + o.kind; L.hint.innerHTML = `<div class="path"><i></i></div><div class="hand"><u></u>${HAND}</div>${o.text ? '<p></p>' : ''}`; if (o.text) L.hint.lastChild.textContent = T(o.text); L.hint._d = null; }
    const dx = t.x - f.x, dy = t.y - f.y, d = Math.hypot(dx, dy); L.hint.style.setProperty('--x', f.x.toFixed(1) + 'px'); L.hint.style.setProperty('--y', f.y.toFixed(1) + 'px'); if (o.text) { const low = f.y > H * .62; L.hint.lastChild.style.top = (low ? Math.min(f.y, t.y) - 66 : Math.max(f.y, t.y) + 74) + 'px'; }
    if (L.hint._d && Math.hypot(L.hint._d[0] - dx, L.hint._d[1] - dy) < 6) return; L.hint._d = [dx, dy]; const hand = L.hint.querySelector('.hand'), path = L.hint.querySelector('.path'), ink = path.firstChild; path.style.width = d + 'px'; path.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`; for (const e of [hand, ink, hand.firstChild]) e.getAnimations?.().forEach((a) => a.cancel());
    const go = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`, loop = { iterations: Infinity, easing: 'linear', fill: 'none' }, ring = hand.firstChild;
    if (o.kind === 'drag') { anim(hand, [{ transform: 'translate(8px,12px)', easing: EASE.io }, { transform: 'none', offset: .16, easing: EASE.io }, { transform: go, offset: .72, easing: EASE.io }, { transform: go + ' translate(8px,12px)', offset: .86 }, { transform: go + ' translate(8px,12px)' }], 1900, loop); anim(ink, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(0)', offset: .16, easing: EASE.io }, { transform: 'scaleX(1)', offset: .72 }, { transform: 'scaleX(1)' }], 1900, loop); anim(ring, [{ transform: 'scale(.4)' }, { transform: 'scale(1)', offset: .16 }, { transform: 'scale(1)', offset: .72 }, { transform: 'scale(.4)', offset: .84 }, { transform: 'scale(.4)' }], 1900, loop); }
    if (o.kind === 'swipe') { anim(hand, [{ transform: 'translate(8px,12px)' }, { transform: 'none', offset: .2, easing: 'cubic-bezier(.5,0,.3,1)' }, { transform: go, offset: .46 }, { transform: go + ' translate(10px,14px)', offset: .62 }, { transform: go + ' translate(10px,14px)' }], 1500, loop); anim(ink, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(0)', offset: .2, easing: 'cubic-bezier(.5,0,.3,1)' }, { transform: 'scaleX(1)', offset: .46 }, { transform: 'scaleX(1)' }], 1500, loop); }
    if (o.kind === 'tap') { anim(hand, [{ transform: 'translate(8px,12px)' }, { transform: 'none', offset: .3 }, { transform: 'none', offset: .42 }, { transform: 'translate(8px,12px)', offset: .7 }, { transform: 'translate(8px,12px)' }], 1300, loop); anim(ring, [{ transform: 'scale(.3)' }, { transform: 'scale(.4)', offset: .3 }, { transform: 'scale(1.7)', offset: .62 }, { transform: 'scale(1.7)' }], 1300, loop); }
    if (o.kind === 'hold') { anim(hand, [{ transform: 'translate(8px,12px)' }, { transform: 'none', offset: .14 }, { transform: 'none', offset: .84 }, { transform: 'translate(8px,12px)' }], 2400, loop); anim(ring, [{ transform: 'scale(.5)' }, { transform: 'scale(.6)', offset: .14 }, { transform: 'scale(1.8)', offset: .84 }, { transform: 'scale(.5)' }], 2400, loop); }
  }

  // ───────────────────────────── экраны ─────────────────────────────
  let live = null, closeT = 0;                                  // { name, el, resolve, alive }
  const answer = (pg, a) => { if (!pg.resolve) return; const r = pg.resolve; pg.resolve = null; log('event', 'ui.' + pg.name, a); clearTimeout(closeT); closeT = setTimeout(() => { if (live === pg) shut(pg); }, UI.close); r(a); };
  function shut(pg) { if (live === pg) live = null; if (pg.gone) return; pg.gone = true; pg.alive = false; pg.el.classList.add('out'); pg.leave?.(); const a = pg.exit?.(); if (a) { a.onfinish = () => pg.el.remove(); setTimeout(() => pg.el.remove(), 700); } else pg.el.remove(); }
  const slide = (e, o = {}) => anim(e, [{ transform: 'none' }, { transform: 'translateY(110%)' }], o.ms || 300, { easing: EASE.in, fill: 'forwards' });
  const seen = new WeakSet(), play = (n, o) => snd(n, o), thrill = (n) => buzz(n);
  const PAGE = {
    title(pg, { canContinue, free }) {
      const e = pg.el, foot = box('foot'), go = (a) => () => answer(pg, a);
      const main = mainBtn(T(canContinue ? TEXT.cont : TEXT.play), go('play')), bar = box('bar', btn('round big', svg('album'), go('album'), { label: T(TEXT.album) }), main, btn('round big', svg('sliders'), go('settings'), { label: T(TEXT.settings) }));
      const word = h('div', 'word-mark', LOGO); foot.append(word, bar); if (free) foot.append(btn('quiet', svg('twirl') + `<span>${T(TEXT.free)}</span>`, go('free'))); e.append(h('div', 'mist'), foot);
      anim(word, [{ transform: 'translateY(34px)' }, { transform: 'none' }], 700); anim(bar, [{ transform: 'translateY(120px)' }, { transform: 'none' }], 620, { delay: 120, easing: EASE.back });
      pg.exit = () => anim(foot, [{ transform: 'none' }, { transform: 'translateY(110%)' }], 320, { easing: EASE.in, fill: 'forwards' });
    },
    order(pg, { order }) {
      const c = byId(CLIENTS, order.client), s = byId(SCENES, order.scene), card = box('letter paper');
      const stamp = h('div', 'stamp', `<i><img src="${art('plates/' + order.scene + '.jpg')}" alt="" decoding="async" draggable="false"></i><svg viewBox="0 0 60 60" class="mark"><circle cx="24" cy="30" r="15"/><circle cx="24" cy="30" r="10.5"/><path d="M38 22c5-3 8 3 13 0M39 28c5-3 8 3 13 0M39 34c5-3 8 3 13 0M38 40c5-3 8 3 13 0"/></svg>`);
      const say = text('p', 'say', T(order.line)), list = box('wants', ...order.wishes.map((w) => box('want', medal(w, 1), text('span', '', T(WISHES[w])))));
      card.append(box('head', portrait(order.client), box('who', text('h2', '', T(c?.name)), text('p', 'where', T(s?.name))), stamp), say, h('div', 'stitch'), list, mainBtn(T(TEXT.start), () => answer(pg, 'start'))); pg.el.append(card);
      anim(card, [{ transform: 'translateY(102%)' }, { transform: 'none' }], 560); anim(stamp, [{ transform: 'rotate(16deg) scale(1.5) translateY(-20px)' }, { transform: 'rotate(4deg)' }], 340, { delay: 420, easing: EASE.in }); [...list.children].forEach((e, i) => anim(e, [{ transform: 'translateY(26px) scale(.7)' }, { transform: 'none' }], 460, { delay: 300 + i * 90, easing: EASE.back }));
      snd('fall', { gain: .6 }); pg.exit = () => slide(card);
    },
    result(pg, { order, res = {}, photo, coins: total = 0, opened = [] }) {
      const e = pg.el, again = seen.has(res), snd = again ? () => {} : play, buzz = again ? () => {} : thrill; seen.add(res); e.classList.add('paper'); const got = res.wishes || [], earned = res.coins || 0, frame = snapshot(photo, { tilt: -2, scene: order?.scene });
      const hs = [heart('big'), heart('big'), heart('big')], ms = (order?.wishes || []).map((w) => medal(w, 0)), ss = [star(), star(), star()], num = text('b', 'num', earned), purse = text('span', '', '');
      const news = opened.length ? box('news', text('p', 'cap2', T(TEXT.opened)), box('goods', ...opened.slice(0, 3).map((id) => box('good', swatch(id), text('span', '', T(item(id)?.name)))))) : null;
      const top = text('p', 'place', [T(byId(CLIENTS, order?.client)?.name), T(byId(SCENES, order?.scene)?.name)].filter(Boolean).join(' · ')), hand = box('hands', h('span', 'ico', svg('scissors')), ...ss), gain = box('gain', h('span', 'ico', COIN), num); hand.setAttribute('aria-label', T(TEXT.hands));
      const foot = box('foot', mainBtn(T(TEXT.next), () => answer(pg, 'next')), btn('quiet', svg('twirl') + `<span>${T(TEXT.again)}</span>`, () => answer(pg, 'again')));
      e.append(top, box('stage', frame), box('hearts3', ...hs), box('wants small', ...ms), box('sum', hand, gain), ...(news ? [news] : []), foot);
      // показ по очереди; касание мимо кнопок — сразу всё
      const seq = [[60, () => { snd('fall'); if (H3 >= 1.5) snd('applause', { gain: .3 + .2 * H3 }); }]]; let at0 = 560; const H3 = clamp(res.hearts ?? 0, 0, 3);
      hs.forEach((x, i) => { const v = clamp(H3 - i); seq.push([at0, () => { x.set(v); if (v > 0) { anim(x, [{ transform: 'scale(.6)' }, { transform: 'scale(1.35)', offset: .45 }, { transform: 'none' }], 460); snd('heart', { n: i }); buzz('pop'); } }]); at0 += v > 0 ? 340 : 120; });
      ms.forEach((m, i) => { seq.push([700 + i * 260, () => m.set(got[i]?.got ?? 0)]); }); at0 += 60;
      ss.forEach((x, i) => { if (i < (res.stars || 1)) { seq.push([at0, () => { x.classList.add('lit'); anim(x, [{ transform: 'scale(1.9) rotate(-40deg)' }, { transform: 'none' }], 380); snd('gem', { n: i * 2 }); buzz('tick'); }]); at0 += 170; } });
      num.textContent = '0'; seq.push([at0 + 60, () => { let k = 0, q = 0; countTo(num, 0, earned, 640, (t) => { if (t >= q) { q += .16; snd('coin', { n: k++ }); } }); }]); at0 += 760;
      if (news) { seq.push([at0, () => { snd('unlock'); anim(news.lastChild, [{ transform: 'none' }, { transform: 'scale(1.06)' }, { transform: 'none' }], 520, { easing: EASE.back }); }]); }
      if (again) { for (const [, f] of seq) f(); cancelAnimationFrame(num._raf); num.textContent = earned; seq.length = 0; } const timers = seq.map(([t, f]) => ({ f, id: setTimeout(f, still.matches ? 0 : t), t })), t0 = performance.now(); pg.leave = () => { timers.forEach((x) => clearTimeout(x.id)); audio?.hush?.('applause'); };
      e.addEventListener('click', (ev) => { if (ev.target.closest('button')) return; const passed = performance.now() - t0; for (const x of timers) if (x.t > passed) { clearTimeout(x.id); x.f(); } timers.length = 0; });
      anim(e, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 520); anim(frame, [{ transform: 'translateY(-60px) rotate(9deg) scale(1.16)' }, { transform: 'rotate(-2deg)' }], 520, { delay: 200, easing: EASE.back }); pg.exit = () => slide(e, { ms: 340 });
    },
    album(pg, { items = [] }) {
      const e = pg.el; e.classList.add('paper'); const list = box('leaf');
      if (!items.length) list.append(box('none', h('div', 'ghost', dressIcon({ len: .9, full: .8, sleeve: .3, puff: .7 })), text('p', 'say', T(TEXT.empty))));
      else items.forEach((a, i) => { const f = snapshot(a.photo, { dress: a.dress, scene: a.scene, tilt: [-1.6, 1.3, .9, -1.1][i % 4] }), hs = box('mini', ...[0, 1, 2].map((k) => { const x = heart(); x.set(clamp((a.hearts || 0) - k)); return x; })); const c = box('entry', f, box('line', text('span', '', a.name || ''), hs)); press(c, () => zoom(pg, a)); if (i < 6) anim(c, [{ transform: `translateY(${60 + i * 14}px)` }, { transform: 'none' }], 520, { delay: i * 40 }); list.append(c); });
      e.append(text('h2', 'top', T(TEXT.album)), list, box('foot', btn('plain', svg('back') + `<span>${T(TEXT.back)}</span>`, () => answer(pg, 'back')))); anim(e, [{ transform: 'translateX(100%)' }, { transform: 'none' }], 420); pg.exit = () => anim(e, [{ transform: 'none' }, { transform: 'translateX(102%)' }], 300, { easing: EASE.in, fill: 'forwards' });
    },
    settings(pg, props) {
      const p = props || {}, s = p.save ? (p.save.settings ||= { sound: true, music: true, haptic: true }) : { sound: true, music: true, haptic: true }, sheet = box('sheet paper'); pg.el.append(h('div', 'veil'), sheet); press(pg.el.firstChild, () => answer(pg, 'back'), { sound: 'tap' });
      const apply = () => { audio?.set?.({ sound: s.sound !== false, music: s.music !== false }); if (haptic) haptic.on = s.haptic !== false; };
      const line = (icon, label, ctl) => box('opt', h('span', 'ico', svg(icon)), text('span', 'lbl', label), ctl);
      const toggle = (key) => { const b = h('button', 'sw', '<i><b></b><b></b><b></b><b></b></i>'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-label', T(TEXT[key])); const paint = () => { b.classList.toggle('on', s[key] !== false); b.setAttribute('aria-checked', s[key] !== false); }; paint(); press(b, () => { s[key] = s[key] === false; apply(); paint(); log('event', 'setting', key + '=' + s[key]); if (s[key]) { if (key === 'haptic') buzz('pop'); else if (key === 'sound') snd('pop'); } }); return b; };
      pg.draw = (q) => {
        Object.assign(p, q); const langs = box('seg', ...[['ru', 'Русский'], ['en', 'English']].map(([l, name]) => { const b = btn('', name, () => { if (lang() === l) return; setLang(l); relabel(); pg.draw({}); log('event', 'lang', l); }); b.classList.toggle('on', lang() === l); return b; }));
        const cheat = btn('dash', svg(p.save?.unlockAll ? 'lock' : 'key') + `<span>${T(p.save?.unlockAll ? TEXT.lock : TEXT.unlock)}</span>`, () => answer(pg, p.save?.unlockAll ? 'lock' : 'unlock'));
        const wipe = box('wipe'), ask = (sure) => { wipe.replaceChildren(...(sure ? [text('p', '', T(TEXT.sure)), box('two', btn('dash hot', T(TEXT.yes), () => answer(pg, 'reset')), btn('dash', T(TEXT.no), () => ask(false)))] : [btn('dash', svg('reset') + `<span>${T(TEXT.reset)}</span>`, () => ask(true))])); if (sure) anim(wipe, [{ transform: 'translateX(8px)' }, { transform: 'translateX(-6px)' }, { transform: 'none' }], 240); }; ask(false);
        sheet.replaceChildren(text('h2', '', T(TEXT.settings)), line('sound', T(TEXT.sound), toggle('sound')), line('music', T(TEXT.music), toggle('music')), line('haptic', T(TEXT.haptic), toggle('haptic')), line('lang', T(TEXT.lang), langs), h('div', 'stitch'), box('cheats', cheat, wipe), box('foot', mainBtn(T(p.inOrder ? TEXT.resume : TEXT.done), () => answer(pg, 'back')), p.inOrder ? btn('quiet', svg('home') + `<span>${T(TEXT.home)}</span>`, () => answer(pg, 'home')) : null));
      };
      pg.draw({}); anim(sheet, [{ transform: 'translateY(102%)' }, { transform: 'none' }], 440); anim(pg.el.firstChild, [{ opacity: .3 }, { opacity: 1 }], 300, { easing: 'linear' }); pg.exit = () => { anim(pg.el.firstChild, [{ opacity: 1 }, { opacity: 0 }], 260, { fill: 'forwards' }); return slide(sheet); };
    },
  };
  /** Снимок в паспарту. Нет картинки — рисунок платья цветом его ткани. */
  function snapshot(photo, { tilt = 0, dress = null, scene = null } = {}) {
    const f = h('div', 'snap'), i = h('i'); f.style.setProperty('--tilt', tilt + 'deg'); f.append(i); if (photo) { const im = new Image(); im.alt = ''; im.draggable = false; im.decoding = 'async'; im.src = photo; i.append(im); } else { if (scene) { i.style.backgroundImage = `url(${art('plates/' + scene + '.jpg')})`; } const c = byId(FABRICS, dress?.fabric?.skirt); i.append(h('span', 'sketch', dressIcon(dress?.shape || { len: .85, full: .8, sleeve: .3, puff: .7 }))); if (c) i.lastChild.style.color = c.color; } return f;
  }
  function swatch(id) { const e = h('div', 'swatch'); let c = null; try { c = ui.M?.thumb?.(id, 128); } catch { /* материалы ещё не готовы */ } e.append(c || blank(id)); return e; }
  function zoom(pg, a) { const v = box('zoom', snapshot(a.photo, { dress: a.dress, scene: a.scene, tilt: -1.4 }), text('p', 'say', [a.name, T(byId(SCENES, a.scene)?.name)].filter(Boolean).join(' · '))); press(v, () => { const x = anim(v, [{ transform: 'none' }, { transform: 'scale(.9) translateY(110%)' }], 260, { easing: EASE.in, fill: 'forwards' }); if (x) x.onfinish = () => v.remove(); else v.remove(); }); pg.el.append(v); anim(v.firstChild, [{ transform: 'scale(.6) rotate(5deg)' }, { transform: 'rotate(-1.4deg)' }], 420, { easing: EASE.back }); }

  function screen(name, props = {}) {
    clearTimeout(closeT); if (!name) { if (live) shut(live); return Promise.resolve(null); }
    if (live && live.name === name && live.draw && !live.gone) { live.draw(props); return new Promise((r) => { live.resolve = r; }); }
    const old = live, pg = { name, el: h('div', 'page p-' + name), resolve: null, alive: true }; live = null; if (old) { old.resolve = null; if (name === 'album' || name === 'result') { old.gone = true; old.leave?.(); setTimeout(() => old.el.remove(), 540); } else shut(old); }
    live = pg; root.classList.toggle('busy', name !== 'title'); PAGE[name](pg, props || {}); L.pages.append(pg.el); return new Promise((r) => { pg.resolve = r; });
  }
  /** Сменили язык: переписать то, что уже висит на экране. */
  function relabel() { for (const m of medals) { const g = m.got; m.got = -1; m.set(g); } if (tray) { const on = tray.items.find((x) => x.on); caption(on?.id || null, true); tray.items.forEach((it) => paintCell(tray.cells.get(it.id), it)); } }

  // ───────────────────────────── занавес ─────────────────────────────
  let drape = null, drapeN = 0;
  async function curtain(fn) {
    if (!drape) { drape = ['l', 'r'].map((s) => { const e = h('div', 'half ' + s); e.style.backgroundImage = `url(${art('ui/curtain.webp')})`; return e; }); L.curtain.append(...drape); }
    drapeN++; L.curtain.hidden = false; log('fx.start', 'curtain'); snd('curtain'); const ms = still.matches ? 1 : UI.curtain, shutK = 'scaleX(1)', openK = 'scaleX(.02)';
    const go = (a, b, e) => Promise.all(drape.map((d) => { d.style.transform = b; const x = anim(d, [{ transform: a }, { transform: b === shutK ? 'scaleX(1.03)' : b, offset: b === shutK ? .82 : 1 }, { transform: b }], ms, { easing: e }); return x ? Promise.race([x.finished.catch(() => {}), wait(ms + 120)]) : null; }));
    try { await go(openK, shutK, EASE.io); const t = performance.now(); let out; try { out = await fn?.(); } finally { const left = UI.fallow - (performance.now() - t); if (left > 0) await wait(left); } snd('curtain', { gain: .8, rate: 1.06 }); await go(shutK, openK, EASE.io); return out; } finally { if (!--drapeN) L.curtain.hidden = true; log('fx.end', 'curtain'); }
  }

  // ───────────────────────────── заставка: нить шьёт платье по ходу загрузки ─────────────────────────────
  let Q = null;
  function loading(k) {
    if (k == null) { if (!Q) return Promise.resolve(); if (!Q.end) Q.done.then(() => setTimeout(ripen, 800)); Q.goal = 1; Q.end = true; return Q.done; }   // титул въехал — рулоны рисуются заранее
    if (!Q) {
      const c = h('canvas'); L.loading.hidden = false; L.loading.replaceChildren(box('sheet0 paper', c, h('div', 'word-mark', LOGO))); const pts = threadDress(), len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      let r; Q = { k: 0, goal: 0, end: false, c, pts, len, last: performance.now(), done: new Promise((x) => { r = x; }), r }; const dpr = Math.min(2, window.devicePixelRatio || 1), S = Math.min(1.45, Math.max(.9, H / 640)); Q.S = S; c.width = 200 * S * dpr; c.height = 214 * S * dpr; c.style.width = 200 * S + 'px'; c.style.height = 214 * S + 'px'; Q.g = c.getContext('2d'); Q.g.scale(dpr * S, dpr * S); requestAnimationFrame(sew);
    }
    Q.goal = Math.max(Q.goal, clamp(k)); return Q.done;
  }
  /** Кадр заставки: бледная разметка всего платья, поверх — нить до доли k, на конце — игла. */
  function sew() {
    if (!Q) return; const t = performance.now(), dt = Math.min(.05, (t - Q.last) / 1000); Q.last = t; const { g, pts, len } = Q, total = len.at(-1);
    Q.k = Q.end ? Math.min(1, Q.k + dt * Math.max(1.1, (1 - Q.k) * 7)) : Math.max(Q.k, damp(Q.k, Q.goal, 4, dt)) + dt * .008 * (1 - Q.k); const to = Math.min(total, total * Q.k); g.clearRect(0, 0, 200, 214); g.save(); g.translate(100, 62); g.lineCap = g.lineJoin = 'round';
    const line = (front, a, b, w, color, dash) => { g.beginPath(); let on = false; for (let i = 1; i < pts.length; i++) { if (len[i] < a || len[i - 1] > b) { on = false; continue; } if (pts[i][2] !== front) { on = false; continue; } if (!on) { g.moveTo(pts[i - 1][0], pts[i - 1][1]); on = true; } const f = len[i] > b ? (b - len[i - 1]) / (len[i] - len[i - 1]) : 1; g.lineTo(lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)); } g.setLineDash(dash || []); g.lineWidth = w; g.strokeStyle = color; g.stroke(); };
    line(0, 0, total, .7, 'rgba(176,141,79,.22)'); line(1, 0, total, .8, 'rgba(176,141,79,.38)', [1.4, 3.4]); line(0, 0, to, 1, 'rgba(59,33,64,.34)'); line(1, 0, to, 1.9, '#3b2140');
    if (Q.k < 1) { let i = 1; while (i < len.length - 1 && len[i] < to) i++; const f = clamp((to - len[i - 1]) / (len[i] - len[i - 1] || 1)), x = lerp(pts[i - 1][0], pts[i][0], f), y = lerp(pts[i - 1][1], pts[i][1], f), j = Math.min(pts.length - 1, i + 3), a = Math.atan2(pts[j][1] - y, pts[j][0] - x); Q.a = Q.a == null ? a : Q.a + Math.atan2(Math.sin(a - Q.a), Math.cos(a - Q.a)) * (1 - Math.exp(-16 * dt)); g.translate(x, y); g.rotate(Q.a); const m = g.createLinearGradient(0, -2.4, 0, 2.4); m.addColorStop(0, '#f6e2b2'); m.addColorStop(.5, '#c79b4b'); m.addColorStop(1, '#7d5a24'); g.fillStyle = m; g.beginPath(); g.moveTo(-1, 0); g.quadraticCurveTo(0, -2.3, 6, -2); g.lineTo(27, 0); g.lineTo(6, 2); g.quadraticCurveTo(0, 2.3, -1, 0); g.fill(); g.strokeStyle = '#fbf6ec'; g.setLineDash([]); g.lineWidth = 1.1; g.beginPath(); g.moveTo(1.8, 0); g.lineTo(5.4, 0); g.stroke(); }
    g.restore(); if (Q.end && Q.k >= 1) { const q = Q; Q = null; const s = L.loading.firstChild, a = anim(s, [{ transform: 'none' }, { transform: 'translateY(-104%)' }], 560, { easing: EASE.io, fill: 'forwards', delay: 90 }), end = () => { if (!Q) { L.loading.hidden = true; L.loading.replaceChildren(); } q.r(); }; if (a) { a.onfinish = end; setTimeout(end, 900); } else end(); return; }
    requestAnimationFrame(sew);
  }

  const ui = { M, root, screen, loading, steps, wishes, menu, coins, hearts, tray: setTray, chips, next, bubble, toast, hint, curtain, ICONS, dressIcon };
  if (save?.settings) { audio?.set?.({ sound: save.settings.sound !== false, music: save.settings.music !== false }); if (haptic) haptic.on = save.settings.haptic !== false; }
  try { for (const f of ['600 24px Cormorant', 'italic 500 24px Cormorant', '500 14px Manrope']) document.fonts.load(f, 'Аa'); } catch { /* старый браузер */ }
  return ui;
}

/** Сургучная печать: неровный край, вдавленное кольцо, блик слева сверху. */
const SEAL = (() => { const rnd = mulberry32(41), pts = Array.from({ length: 22 }, (_, i) => { const a = i / 22 * TAU, r = 29.4 + (rnd() - .5) * 3.4; return [32 + Math.cos(a) * r, 32 + Math.sin(a) * r]; }); let d = ''; for (let i = 0; i < 22; i++) { const a = pts[i], b = pts[(i + 1) % 22], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; d += (i ? `Q${a[0].toFixed(1)} ${a[1].toFixed(1)} ` : 'M') + (i ? m[0].toFixed(1) + ' ' + m[1].toFixed(1) : `${m[0].toFixed(1)} ${m[1].toFixed(1)}`); } const z = pts[0], o = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]; d += `Q${z[0].toFixed(1)} ${z[1].toFixed(1)} ${o[0].toFixed(1)} ${o[1].toFixed(1)}Z`;
  return `<svg viewBox="0 0 64 64" class="wax"><defs><radialGradient id="ta-wax" cx=".34" cy=".24" r=".9"><stop offset="0" stop-color="#7d5586"/><stop offset=".45" stop-color="#4a2a51"/><stop offset="1" stop-color="#2a1530"/></radialGradient></defs><path class="blob" d="${d}"/><circle cx="32" cy="32" r="21.6" class="pit"/><circle cx="32" cy="32" r="20.6" class="rim"/><path d="M13 22C17 13 25 8.6 33 8.4" class="glint"/></svg>`; })();
/** Рука-призрак: указательный палец, кончик — в точке (15, 4). */
const HAND = '<svg class="finger" viewBox="0 0 52 64"><path d="M11.2 34V8.2a4.3 4.3 0 0 1 8.6 0v17.2c.5-1.9 1.9-2.9 3.8-2.9 2.3 0 3.9 1.5 4 3.9.7-1.5 2-2.3 3.7-2.3 2.3 0 3.8 1.5 4 3.9.7-1.1 1.8-1.7 3.2-1.7 2.4 0 4.1 1.7 4.1 4.3v11.8c0 9.3-5.6 15.6-14.4 15.6-7 0-11.2-2.7-14.6-8.4L5.8 37.5c-1.3-2.4-.5-4.7 1.4-5.6 1.5-.7 2.9-.2 4 2.1z"/><path class="fold" d="M27.6 26.6v6.6M35.3 28.2v5.4M19.8 25.4v7"/></svg>';
