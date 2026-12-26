// twirl.js — твирл: палец ведёт поворот героини 1:1, свайп раскручивает, юбка разлетается, в конце она ловит равновесие лицом к нам.
// createTwirl(ctx) → { pointer, update, auto(n), stop, power, onPeak } — им пользуются титул и выход.
// Здесь же общее для всех шагов на фигуре: поворот на примерке (createTurn) и шорох ткани (createRustle).
import * as THREE from 'three';
import { TAU, clamp, damp, lerp, smooth, log } from '../util.js';

/** Числа ощущения. Углы — радианы, скорости — рад/с, время — секунды. */
export const TWIRL = {
  grip: 0.40,          // м — на этом радиусе ткань под пальцем идёт ровно за пальцем (1:1)
  gripY: 0.80,         // м — высота, на которой мерим масштаб «пиксель → угол»
  follow: 26,          // 1/с — как цепко она держится за палец
  flick: 0.9,          // от этой скорости отпускание — уже свайп, а не «поставил»
  quick: 0.45,         // с — жест короче этого всегда взмах, даже если телефон подвис и отрыв пришёл с опозданием
  min: 5.4,            // самый скромный свайп всё равно даёт настоящий твирл
  gain: 0.62,          // прибавка от скорости пальца
  max: 9,              // быстрее не кружим
  again: 2.2,          // повторный свайп добавляет
  brake: 0.85,         // встречный свайп отнимает
  push: 6.5,           // 1/с — разгон после свайпа: толчок ногой, а не рывок
  drag0: 0.45, drag1: 0.30, // торможение: ω' = −(drag0 + drag1·ω)
  settleAt: 4.3,       // ниже этой скорости ищем, где красиво остановиться
  settleA: 1.55,       // рад/с² — с таким торможением она докручивается до лица
  over: 0.13,          // рад — насколько проскакивает анфас, прежде чем поймать равновесие
  lean: 0.045,         // рад — наклон корпуса, когда ловит равновесие
  peakFlare: 0.55,     // юбка взлетела до такого разлёта — это и есть миг, который растягиваем
  peakLate: 0.8,       // не разлетается — пик по времени
  slow: [0.45, 0.7],   // замедление на пике: скорость и длительность
  slowGap: 3.2,        // не чаще
  home: 1.6,           // с покоя — и она сама поворачивается лицом
  tease: [3.4, 5.2],   // ни разу не закружили — сама качнёт юбкой: через столько в первый раз и потом
  teaseA: 0.40, teaseT: 1.7, // на сколько и как долго
  land: 15,            // рад/с² — предел торможения, когда её просят встать лицом
};
/** Кадры твирла: [полуширина у фигуры, м; точка камеры; куда смотрит; угол]. Камера идёт за подолом: узкая юбка — ниже и ближе,
 *  бальная — ровно настолько шире, чтобы края экрана её не резали. Высота и наклон держат взгляд внутри нарисованного задника. */
const VIEWS = {
  reveal: [[.58, [0, .60, 6.5], [0, .75, 0], 22], [.70, [0, .72, 6.0], [0, .64, 0], 28.5], [.78, [0, .84, 5.4], [0, .49, 0], 34.8], [.88, [0, .96, 4.9], [0, .35, 0], 42.5]],
  full: [[.58, [0, .88, 5.0], [0, .73, 0], 28], [.68, [0, 1.0, 5.15], [0, .66, 0], 32], [.88, [0, 1.0, 4.9], [0, .42, 0], 42.5]],
};
const VIEW = { every: .11, dur: .42, air: 1.02, hold: .22, off: .14 }; // как часто сверяться с подолом, с; ход камеры, с; запас по краям; как неохотно сужается, м/с; разлёт, ниже которого пора назад
/** Что взлетает на пике: по месту. */
const SPARK = { atelier: ['#ffe6b8', 34], garden: ['#ffb9c8', 44], opera: ['#ffd98a', 42], ball: ['#cfe0ff', 46], winter: ['#ffffff', 50] };

const A = new THREE.Vector3(), B = new THREE.Vector3(), PA = { x: 0, y: 0 }, PB = { x: 0, y: 0 };
/** Сколько пикселей экрана в одном радиане поворота фигуры на текущем кадре. */
export function pxPerRad(stage) {
  A.set(0, TWIRL.gripY, 0); B.set(0, TWIRL.gripY, 0).addScaledVector(X.setFromMatrixColumn(stage.camera.matrixWorld, 0), TWIRL.grip);
  stage.project(A, PA); stage.project(B, PB); return Math.max(40, Math.hypot(PB.x - PA.x, PB.y - PA.y));
}
const X = new THREE.Vector3(), HEM = { pos: new THREE.Vector3(), normal: new THREE.Vector3(), tangent: new THREE.Vector3() };
/** Ближайший угол, равный a по модулю полного оборота. */
export const nearTurn = (a, cur) => a + TAU * Math.round((cur - a) / TAU);

/** Скорость пальца по последним точкам: 6 отметок, окно 90 мс. Замер перед отрывом гасит взмах плавно: к 160 мс — это уже «поставил».
 *  Подвис кадр — касания приходят пачкой с одним временем: считаем не меньше 8 мс на точку, чтобы взмах не пропал.
 *  quick — секунд: жест уложился в это время — берём не меньше его средней скорости. */
export function createSpeed() {
  const t = new Float64Array(6), x = new Float64Array(6); let n = 0, tA = 0, xA = 0;
  return {
    reset() { n = 0; }, add(v, now) { if (!n) { tA = now; xA = v; } const i = n++ % 6; t[i] = now; x[i] = v; },
    get(now, quick = 0) { if (n < 2) return 0; const last = (n - 1) % 6; let j = last, m = 0; for (let k = Math.min(5, n - 1); k > 0; k--) { const i = (n - 1 - k) % 6; if (now - t[i] < .09) { j = i; m = k; break; } } const v = m ? (x[last] - x[j]) / Math.max(t[last] - t[j], m * .008) * clamp((.16 - (now - t[last])) / .1) : 0; if (now - tA > quick) return v; const a = (x[last] - xA) / Math.max(now - tA, .05); return a * v >= 0 && Math.abs(a) > Math.abs(v) ? a : v; },
  };
}

/** Отложенное в игровом времени: идёт и при drive(), гаснет вместе с шагом. Отсчёт — от первого кадра после вызова. */
export function createTimers() {
  const list = [];
  return {
    after(s, fn) { list.push({ s, fn, at: null }); },
    wait(s) { return new Promise((r) => list.push({ s, fn: r, at: null })); },
    update(now) { for (let i = 0; i < list.length; i++) { const x = list[i]; if (x.at == null) x.at = now + x.s; if (now >= x.at) { list.splice(i--, 1); x.fn(); } } },
    clear() { list.length = 0; },
  };
}
/** Предмет лотка качает головой: «пока не по карману». */
export function shake(id) { const e = document.querySelector(`.cell[data-id="${id}"]`); e?.animate?.([0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: 'ease-out' }); }

/** Шорох ткани: громкость и высота от g.rustle. Заводится сам, когда ткань задвигалась. */
export function createRustle(ctx) {
  let loop = null, g = 0;
  return {
    /** extra — шорох полотна в воздухе; worn = false — платья на ней ещё нет. */
    update(dt, extra = 0, worn = true) {
      const k = clamp(Math.max(worn && ctx.garment.rustle || 0, extra)); g = damp(g, k, k > g ? 14 : 5, dt);
      if (!loop && g > .04) loop = ctx.audio?.loop('rustle'); if (loop) loop.set({ gain: g ** 1.2, rate: .8 + .5 * g });
      if (loop && g < .012) { loop.stop(); loop = null; }
    },
    stop() { loop?.stop(); loop = null; g = 0; },
  };
}

/** Поворот на примерке: палец ведёт 1:1, короткий доворот после отпускания, по просьбе — мягко лицом. */
export function createTurn(ctx) {
  const speed = createSpeed(); let on = false, x0 = 0, yaw0 = 0, px = 100, goal = 0, k = 6, rate = 0;
  const yaw = () => ctx.heroine.group.rotation.y;
  return {
    get on() { return on; }, get goal() { return goal; },
    reset() { on = false; goal = nearTurn(0, yaw()); k = 6; },
    down(x, now) { on = true; x0 = x; yaw0 = yaw(); goal = yaw0; px = pxPerRad(ctx.stage); speed.reset(); speed.add(x, now); },
    move(x, now) { if (!on) return; speed.add(x, now); goal = yaw0 + (x - x0) / px; k = TWIRL.follow; },
    up(now) { if (!on) return; on = false; goal += clamp(speed.get(now) / px * .24, -1.6, 1.6); k = 5; },
    to(a, stiff = 4) { goal = nearTurn(a, yaw()); k = stiff; },
    push(d) { goal += d; k = 10; },
    /** Насколько сейчас видно лицо: 1 — анфас, −1 — спина. */
    get facing() { return Math.cos(yaw()); },
    /** Скорость, с которой она поворачивается в этом кадре, рад/с. */
    get rate() { return rate; },
    update(dt) { if (dt <= 0) return; rate = clamp((goal - yaw()) * Math.min(k, .7 / dt), -7.5, 7.5); if (Math.abs(rate) < .0004) rate = 0; ctx.heroine.spin(rate); },
    stop() { on = false; rate = 0; ctx.heroine?.spin(0); },
  };
}

export function createTwirl(ctx, { base = 'full' } = {}) {
  const speed = createSpeed(), rustle = createRustle(ctx), pos = new THREE.Vector3(), at = new THREE.Vector3();
  let mode = 'rest', w = 0, goal = 0, wGoal = 0, x0 = 0, yaw0 = 0, px = 100, down = false, moved = false, still = 0;
  let idle = 0, tease = -1, teased = 0, peaked = true, tSwipe = 0, flareTop = 0, lastSlow = -9, cam = 0, view = 0, shown = 0, end = 0, lean = 0, leanV = 0, swipes = 0, travelled = 0, bot = null;
  const yaw = () => ctx.heroine.group.rotation.y;

  function swipe(v, now) {                             // отпустили на ходу: v — рад/с пальца
    const same = v * w > 0 && Math.abs(w) > 2.4, against = v * w < 0 && Math.abs(w) > 2.4 && mode !== 'grip';
    if (against) { const n = w + v * TWIRL.brake; if (Math.abs(n) < 2.4 || n * w > 0 && Math.abs(n) < TWIRL.min * .7) { wGoal = 0; mode = 'brake'; return; } wGoal = n * w > 0 ? n : Math.sign(n) * Math.max(TWIRL.min, Math.abs(n)); }
    else wGoal = Math.sign(v) * Math.min(TWIRL.max, Math.max(TWIRL.min, 3.4 + TWIRL.gain * Math.abs(v), same ? Math.abs(w) + TWIRL.again : 0));
    wGoal = clamp(wGoal, -TWIRL.max, TWIRL.max); mode = 'push'; peaked = false; flareTop = 0; tSwipe = now; swipes++;
    ctx.audio?.play('whoosh', { gain: .5 + .5 * Math.abs(wGoal) / TWIRL.max, rate: .8 + .04 * Math.abs(wGoal) }); ctx.haptic?.('pop'); log('event', 'twirl', 'w=' + wGoal.toFixed(1));
  }
  function pointer(type, x, y, now) {
    idle = 0; tease = -1;
    if (type === 'down') { down = true; moved = false; x0 = x; still = now; px = pxPerRad(ctx.stage); speed.reset(); speed.add(x, now); yaw0 = yaw(); return; }
    if (!down) return;
    if (type === 'move') {
      speed.add(x, now); if (Math.abs(x - x0) > 6) moved = true; if (!moved) return; still = now;
      // Крутится — палец не хватает её намертво, а подгоняет или придерживает; стоит — ведёт 1:1.
      if (mode === 'rest' || mode === 'settle' && Math.abs(w) < 1.6 || mode === 'grip') { if (mode !== 'grip') { mode = 'grip'; x0 = x; yaw0 = yaw(); } goal = yaw0 + (x - x0) / px; }
      return;
    }
    down = false; const v = speed.get(now, TWIRL.quick) / px;
    if (moved && Math.abs(v) > TWIRL.flick) return swipe(v, now); if (mode === 'grip') { mode = 'rest'; end = now; }
  }
  /** Насколько широк подол сейчас, м. */
  function reach() { const o = ctx.heroine.group.position; let r = 0; for (let i = 0; i < 10; i++) { ctx.garment.at('hem', i / 10, HEM); r = Math.max(r, Math.hypot(HEM.pos.x - o.x, HEM.pos.z - o.z)); } return r; }
  /** Камера за подолом: кадр подбирается по ширине, которую надо показать. */
  function watch(now, flare) {
    if (now < cam) return; const wide = cam ? Math.max(0, view - VIEW.hold * VIEW.every) : 0; cam = now + VIEW.every; view = Math.max(reach() * VIEW.air, wide);
    if (mode !== 'push' && Math.abs(w) < 1.8 && flare < VIEW.off) { cam = 0; shown = 0; ctx.stage.rig.shot(api.base, { dur: 1.7 }); return; }
    const L = VIEWS[api.base] || VIEWS.full, W = clamp(view, L[0][0], L.at(-1)[0]); if (Math.abs(W - shown) < .012) return; shown = W; let i = 0; while (i < L.length - 2 && W > L[i + 1][0]) i++;
    const a = L[i], b = L[i + 1], k = (W - a[0]) / (b[0] - a[0]); ctx.stage.rig.free(pos.fromArray(a[1]).lerp(A.fromArray(b[1]), k), at.fromArray(a[2]).lerp(B.fromArray(b[2]), k), lerp(a[3], b[3], k), VIEW.dur);
  }
  function peak(now) {
    peaked = true; const id = ctx.stage.sceneId || 'atelier', [color, n] = SPARK[id] || SPARK.atelier, k = smooth(.15, .7, flareTop);
    log('event', 'twirl.peak', 'flare=' + flareTop.toFixed(2)); ctx.haptic?.('big'); ctx.audio?.play('wow', { gain: .55 + .45 * k });
    A.setFromMatrixPosition(ctx.heroine.bones.hips.matrixWorld); A.y -= .25; ctx.stage.fx.sparkle(A, { n: Math.round(n * (.6 + .4 * k)), color, size: 1.9, spread: .7, speed: 1.1, life: 1.5 });
    if (now - lastSlow > TWIRL.slowGap) { lastSlow = now; ctx.slow?.(...TWIRL.slow); }
    api.onPeak?.(k);
  }
  function update(dt, now) {
    const h = ctx.heroine; if (!h || dt <= 0) return; const y = yaw(), flare = ctx.garment.flare || 0, w0 = w;
    if (bot) bot(now);
    if (mode === 'grip') w = clamp((goal - y) * Math.min(TWIRL.follow, .7 / dt), -TWIRL.max, TWIRL.max);
    else if (mode === 'push') { w = damp(w, wGoal, TWIRL.push, dt); if (Math.abs(w) > Math.abs(wGoal) * .97) mode = 'spin'; }
    else if (mode === 'brake') { w = damp(w, 0, 3.2, dt); if (Math.abs(w) < 1.6) { mode = 'rest'; end = now - TWIRL.home; } }
    else if (mode === 'spin') {
      w -= Math.sign(w) * Math.min(Math.abs(w), (TWIRL.drag0 + TWIRL.drag1 * Math.abs(w)) * dt);
      if (down && !moved && now - still > .16) w = damp(w, 0, 1.6, dt);                                       // придержал пальцем
      const s = Math.sign(w) || 1, a = s * y, left = Math.ceil((a + .35) / TAU) * TAU - a;                     // сколько до анфаса по ходу
      if (Math.abs(w) < TWIRL.settleAt && left <= w * w / (2 * TWIRL.settleA)) { mode = 'settle'; goal = s * (a + left + TWIRL.over); }
    } else if (mode === 'settle') {
      const s = Math.sign(goal - y), left = Math.abs(goal - y);
      if (left > .015 && s * w > .02) w -= s * Math.min(Math.abs(w), w * w / (2 * left) * dt * 1.02); else { mode = 'rest'; end = now - TWIRL.home; leanV += (Math.sign(w0) || 1) * 1.1; }
    } else {                                           // покой: через паузу мягко лицом к нам
      idle += dt; if (!swipes && !down && tease < 0 && idle > TWIRL.tease[teased ? 1 : 0]) { tease = 0; teased++; idle = 0; }
      if (tease >= 0) { tease += dt / TWIRL.teaseT; const u = Math.min(1, tease); w = clamp((nearTurn(0, y) + TWIRL.teaseA * Math.sin(TAU * u) * (1 - .45 * u) - y) * 9, -3, 3); if (tease >= 1.15) { tease = -1; idle = 0; } }        // приглашает: туда-обратно, юбка колыхнулась
      else w = down || now - end < TWIRL.home ? damp(w, 0, 10, dt) : damp(w, clamp((nearTurn(0, y) - y) * 3.2, -2.4, 2.4), 7, dt); if (Math.abs(w) < .0005) w = 0;
    }
    // Равновесие: корпус коротко отклоняется и возвращается пружиной.
    leanV += (-lean * 62 - leanV * 7.5) * dt; lean += leanV * dt; const g = h.group; g.rotation.z = clamp(lean * TWIRL.lean / .1, -.07, .07);
    h.spin(w); travelled += Math.abs(w) * dt; rustle.update(dt);
    if (!peaked && (mode === 'spin' || mode === 'push' || mode === 'settle')) { const late = now - tSwipe; flareTop = Math.max(flareTop, flare); if (late > .22 && flareTop > TWIRL.peakFlare || late > TWIRL.peakLate) peak(now); }
    if (cam || mode === 'push' && now - tSwipe > .12) watch(now, flare);
  }
  /** Бот: n свайпов подряд с паузой, потом ждёт покоя. */
  function auto(n = 1) {
    return new Promise((done) => {
      let left = n, next = 0, t0 = 0; bot = (now) => {
        if (!t0) { t0 = now; next = now + .2; } if (left > 0 && now >= next) { left--; next = now + 1.5; const W = ctx.stage.w; pointer('down', W * .25, 400, now - .09); for (let i = 1; i <= 5; i++) pointer('move', W * (.25 + .1 * i), 400, now - .09 + i * .018); pointer('up', W * .75, 400, now); }
        else if (!left && (mode === 'rest' || now - t0 > 9)) { bot = null; done(); }
      };
    });
  }
  const api = {
    base, onPeak: null, pointer, update, auto,
    get power() { return clamp(Math.abs(w) / TWIRL.max); }, get turns() { return travelled / TAU; }, get swipes() { return swipes; }, get mode() { return mode; }, get omega() { return w; },
    /** Закружить без пальца: v — скорость взмаха, рад/с. */
    kick(v, now) { swipe(v, now); },
    /** Встать лицом к нам как можно скорее, но без рывка. */
    land() { down = false; tease = -1; if (Math.abs(w) < 1) { mode = 'rest'; end = -9; return; } const s = Math.sign(w), a = s * yaw(); let left = Math.ceil((a + .05) / TAU) * TAU - a; while (w * w / (2 * left) > TWIRL.land) left += TAU; goal = s * (a + left); mode = 'settle'; },
    /** Обнулить счётчики перед новым выходом. */
    reset() { travelled = 0; swipes = 0; idle = teased = 0; tease = -1; w = 0; mode = 'rest'; end = -9; peaked = true; down = false; cam = view = shown = 0; lean = leanV = 0; bot = null; },
    stop() { api.reset(); rustle.stop(); if (ctx.heroine) { ctx.heroine.spin(0); ctx.heroine.group.rotation.z = 0; } },
  };
  return api;
}
