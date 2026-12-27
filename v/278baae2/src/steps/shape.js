// shape.js — силуэт: латунные точки на платье, ткань течёт за пальцем, готовые силуэты чипами, свайп по пустому поворачивает героиню.
// createPoints — сами точки: латунная головка булавки, кольцо и стрелочки «куда тянуть». Ими же пользуется отделка.
import * as THREE from 'three';
import { clamp, damp, ease, lerp, log } from '../util.js';
import { createTurn, createRustle, createTimers } from './twirl.js';
import { HOW, WISHES } from '../data.js';
import { createJoy, createTalk, createGuard } from './fabric.js';
import { createYard, sealed, spring } from './turns.js';

/** Числа ощущения. */
export const SHAPE = {
  touch: 44,           // px — радиус касания точки
  flow: 0.6,           // с — платье перетекает в готовый силуэт
  lean: 0.75, back: 1.1, linger: 0.45, // с — наезд камеры, возврат, пауза перед возвратом
  peek: 0.03,          // с — как часто сверять пожелания, пока палец ведёт: булавка характера едет вместе с подолом
  hush: 0.35,          // видимость остальных точек, пока открыт ярлык пожелания
  rest: 5,             // с — постояла спиной и сама повернулась лицом
  glance: 0.35, eager: 1.6, // «угадайте»: на точку она глянет мельком и снова смотрит на нас, с · спиной стоит меньше: без лица не угадать, с
  shed: 0.12,          // «переделка»: подол укоротили хотя бы на столько — лишняя полоса ткани падает к ногам, доля длины
  short: 0.7, spent: 1.5, // «один отрез»: силуэту не хватило ткани — столько дрожит край, с · отпустили, а ткань вся в деле, — через столько она это заметит, с
  up: 126,             // px — рука показывает подол вверх: первый заказ с бабушкиным платьем
  chase: 1.5, slack: .0015, // вырез у каждой формы свой: доводим его до пальца по самой точке — доля промаха за кадр; м — ближе не трогаем
};
/** Камера подаётся к тому, что тянут. Высоту наезда считает lean(): схваченная точка остаётся на экране там же, под пальцем. */
const BASE = { y: .09, zoom: 1.03 };                  // лотка здесь нет — фигура стоит чуть ниже и крупнее, чем «в рост»
const LEAN = { hem: 1.1, side: 1.08, neck: 1.42, sleeve: 1.3 };
/** Куда можно тянуть: вверх 1, вниз 2, влево 4, вправо 8. */
const DIRS = { hem: 3, side: 12, neck: 3, sleeve: 2 | 8 };
/** Стрелка совета (HOW.dir). Бок — правый: пышнее — палец вправо. */
const WAY = { up: 1, down: 2, in: 4, out: 8 };
/** Чем каждая точка меняет платье и куда при этом тянуть: [параметр, стрелка к большему, к меньшему]. */
const AXES = { hem: ['full', 'len'], side: ['full', 'flareAt'], sleeve: ['puff', 'sleeve'], neck: ['neck', 'neckDepth'] };   // что меняет палец, когда ведёт точку вбок и вдоль
const PULL = { hem: ['len', 2, 1], side: ['full', 8, 4], sleeve: ['sleeve', 2, 1], neck: ['neckDepth', 2, 1] };

/** Готовые силуэты: весь DRESS.shape. Заказа они не решают: длина не больше .86 — «в пол» да, а шлейф игрок дотягивает рукой. */
export const PRESETS = [
  { id: 'sun',     shape: { neck: 'round', neckDepth: .42, sleeve: .15, puff: 0, drop: 0, len: .27, full: .62, flareAt: 0, tiers: 0, over: 0 } },
  { id: 'aline',   shape: { neck: 'boat', neckDepth: .45, sleeve: .3, puff: .3, drop: 0, len: .6, full: .5, flareAt: .05, tiers: 0, over: 0 } },
  { id: 'sheath',  shape: { neck: 'vee', neckDepth: .55, sleeve: .55, puff: 0, drop: 0, len: .7, full: .1, flareAt: .5, tiers: 0, over: 0 } },
  { id: 'mermaid', shape: { neck: 'heart', neckDepth: .5, sleeve: 0, puff: 0, drop: 0, len: .86, full: .45, flareAt: .8, tiers: 0, over: 0 } },
  { id: 'ball',    shape: { neck: 'heart', neckDepth: .4, sleeve: .3, puff: .85, drop: .8, len: .85, full: 1, flareAt: 0, tiers: 0, over: 1 } },
  { id: 'tiers',   shape: { neck: 'round', neckDepth: .35, sleeve: .55, puff: .6, drop: 0, len: .62, full: .68, flareAt: 0, tiers: 3, over: 0 } },
];
const AXIS = new THREE.Vector3(0, 1, 0);
const WHOLE = new Set(['neck', 'tiers', 'over']);      // эти меняются целиком, остальные перетекают

// ───────────────────────────── точки ─────────────────────────────
const VS = `attribute vec3 aP; attribute vec4 aS; uniform vec2 uView; varying vec2 vQ; varying vec4 vS;
void main() { vec4 c = projectionMatrix * viewMatrix * vec4( aP, 1. ); vQ = position.xy * 40.; vS = aS; c.xy += position.xy * 40. * aS.x * 2. / uView * c.w; gl_Position = aS.x < .01 ? vec4( 0., 0., 2., 1. ) : c; }`;
const FS = `uniform float uTime; varying vec2 vQ; varying vec4 vS; // vS: масштаб, пульс 0..1 (2 — совет), видимость, стрелки (биты)
float seg( vec2 p, vec2 a, vec2 b ) { vec2 q = p - a, d = b - a; return length( q - d * clamp( dot( q, d ) / dot( d, d ), 0., 1. ) ); }
float chev( vec2 q, float r ) { q.x = abs( q.x ); return seg( q, vec2( 0., r + 4.2 ), vec2( 4.6, r ) ); }  // уголок остриём наружу
void main() {
  float r = length( vQ ), k = min( vS.y, 1. ), tell = clamp( vS.y - 1., 0., 1. ); vec4 col = vec4( 0. );
  float sh = exp( - dot( vQ - vec2( 0., -2.5 ), vQ - vec2( 0., -2.5 ) ) / 170. ) * .42; col = vec4( vec3( .045, .012, .05 ) * sh, sh );      // мягкая тень: точка читается и на белом, и на тёмном
  float beat = fract( uTime * .5 ), ring = 13. + ( 8. + 5. * tell ) * beat * k, a = smoothstep( 1.25, .35, abs( r - ring ) ) * ( 1. - beat * k ) * .85; col = mix( col, vec4( vec3( 1.5, 1.18, .72 ), 1. ), a );
  int bits = int( vS.w + .5 ); float run = fract( uTime * .85 ), go = mix( 19. + 2.6 * k * sin( uTime * 3.4 ), 15.5 + 13. * ( 1. - pow( 1. - run, 2.2 ) ), tell ), seen = mix( 1., smoothstep( 0., .16, run ) * smoothstep( 1., .62, run ), tell ), d = 99.;
  if ( ( bits & 1 ) > 0 ) d = min( d, chev( vQ, go ) ); if ( ( bits & 2 ) > 0 ) d = min( d, chev( - vQ, go ) );
  if ( ( bits & 4 ) > 0 ) d = min( d, chev( vec2( vQ.y, - vQ.x ), go ) ); if ( ( bits & 8 ) > 0 ) d = min( d, chev( vec2( vQ.y, vQ.x ), go ) );
  d -= .7 * tell; float dk = smoothstep( 3.2, 1.2, d ) * .5 * seen; col = mix( col, vec4( .05, .015, .06, 1. ), dk ); col = mix( col, vec4( 1.35, 1.2, .98, 1. ), smoothstep( 1.75, .95, d ) * seen );
  float R = 8.2, m = smoothstep( R + .7, R - .7, r ); if ( m > 0. ) {                                                       // латунная головка: свой маленький «зал» в отражении
    vec3 n = vec3( vQ / R, 0. ); n.z = sqrt( max( 0., 1. - dot( n.xy, n.xy ) ) ); vec3 e = vec3( 2. * n.z * n.xy, 2. * n.z * n.z - 1. );
    float up = e.y; vec3 env = mix( vec3( .62, .40, .22 ), vec3( .16, .07, .03 ), smoothstep( -.95, -.12, up ) ); env = mix( env, vec3( .80, .62, .44 ), smoothstep( -.12, .55, up + .25 * e.x ) );
    env += vec3( 4.6, 4., 3.2 ) * smoothstep( .86, .985, dot( e, normalize( vec3( -.55, .62, .56 ) ) ) ); env += vec3( .5, .36, .2 ) * pow( 1. - n.z, 2.5 );
    col = mix( col, vec4( env * vec3( 1., .70, .33 ) * 1.35, 1. ), m );
  }
  gl_FragColor = col * vS.z; if ( gl_FragColor.a < .003 ) discard;
}`;
/** До n латунных точек одним вызовом отрисовки. set(i, …) каждый кадр. */
export function createPoints(ctx, n) {
  const g = new THREE.InstancedBufferGeometry(), aP = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), aS = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), U = { uView: { value: new THREE.Vector2(390, 844) }, uTime: { value: 0 } };
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aP', aP.setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aS', aS.setUsage(THREE.DynamicDrawUsage)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'points', uniforms: U, vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); m.frustumCulled = false; m.renderOrder = 80; m.name = 'points'; ctx.stage.warmers?.push(() => m.clone());
  return {
    mesh: m, show() { (ctx.stage.air || ctx.stage.scene).add(m); }, hide() { m.removeFromParent(); },
    set(i, pos, scale, pulse, alpha, dirs) { aP.array[i * 3] = pos.x; aP.array[i * 3 + 1] = pos.y; aP.array[i * 3 + 2] = pos.z; aS.array[i * 4] = scale; aS.array[i * 4 + 1] = pulse; aS.array[i * 4 + 2] = alpha; aS.array[i * 4 + 3] = dirs; },
    flush(now) { aP.needsUpdate = aS.needsUpdate = true; U.uTime.value = now % 1000; U.uView.value.set(ctx.stage.w, ctx.stage.h); },
    dispose() { m.removeFromParent(); g.dispose(); m.material.dispose(); },
  };
}

// ───────────────────────────── шаг ─────────────────────────────
export function createShape(ctx) {
  const turn = createTurn(ctx), rustle = createRustle(ctx), talk = createTalk(ctx), joy = createJoy(ctx, talk, 'shape'), guard = createGuard(ctx, 'shape', talk, joy), yard = createYard(ctx), timers = createTimers(), points = createPoints(ctx, 4), S = { x: 0, y: 0 }, D = new THREE.Vector3(), F = new THREE.Vector3(), R = new THREE.Vector3(), W = new THREE.Vector3(), held = new THREE.Vector3(), aimed = new THREE.Vector3(), tug = { x: new THREE.Vector3(), v: new THREE.Vector3(), t: new THREE.Vector3(), of: null }, gaze = new THREE.Vector3(0, 1.2, 1);
  const pts = Array.from({ length: 4 }, () => ({ id: '', pos: new THREE.Vector3(), live: false, k: 0, a: 0 }));   // k — размер, a — видимость
  let run = 0, order = null, done = null, hold = null, led = false, gx = 0, gy = 0, flow = null, touched = false, chip = null, t0 = -1, peek = 0, turned = 0, hinted = false, aim = null, aimAt = 0, from = 0, clock = 0, spentAt = -9;                  // from — длина подола до жеста; spentAt — когда в последний раз уткнулись
  const finish = (r) => { const f = done; done = null; f?.(r); };
  const chips = () => ctx.ui.chips(PRESETS.map((p) => ({ id: p.id, icon: { shape: p.shape }, on: p.id === chip })), preset);
  const noHint = () => { if (hinted) { hinted = false; ctx.ui.hint(null); } };

  /** Один отрез: на пожелание шёлка не хватает — чем его освободить: точка и стрелка, лишь бы остальное не потерялось. */
  function room(id, goal) {
    const d = ctx.garment.dress, n = order.wishes.indexOf(id), rate = (shape) => ctx.core.evaluate({ ...d, shape }, order).wishes, [key, up] = PULL[goal.id], end = goal.bit === up ? 1 : 0, reach = (shape) => rate({ ...shape, ...ctx.core.fitYard({ ...d, shape }, order, { [key]: end }) })[n].got; if (reach(d.shape) >= 1) return []; const was = rate(d.shape);
    for (const h of ['side', 'sleeve', 'hem']) { if (h === goal.id) continue; const s = { ...d.shape, [PULL[h][0]]: 0 }; if (reach(s) >= 1 && rate(s).every((x, i) => i === n || x.got >= was[i].got)) return [{ id: h, bit: PULL[h][2] }]; } return [];
  }
  /** Какие точки ведут к пожеланию: [{ id, bit }]. Обычное — та, что в совете. Характер — до двух, которые называет ядро; стрелка — к тому крайнему положению, где булавка ближе к зоне, а остальное не испорчено. */
  function guide(id) {
    if (joy.done(order, id) || sealed(ctx.garment.dress, id)) return []; const h = HOW[id], z = WISHES[id]?.zone; if (h?.handle) { if (!h.steps.includes('shape')) return []; const goal = { id: h.handle, bit: WAY[h.dir] || 0 }; return yard.on ? [...room(id, goal), goal] : [goal]; } if (!z) return [];
    const d = ctx.garment.dress, n = order.wishes.indexOf(id), rate = (shape) => ctx.core.evaluate({ ...d, shape }, order).wishes, was = rate(d.shape), need = was[n].at < z[0] ? 1 : -1;
    return ctx.core.advice(d, order, id, 'shape', ctx.core.unlocked(ctx.save, order)).now.slice(0, 2).map((id) => { const [key, up, down] = PULL[id], [lo, hi] = [0, 1].map((v) => { const r = rate({ ...d.shape, ...(yard.on ? ctx.core.fitYard(d, order, { [key]: v }) : { [key]: v }) }); return r.every((x, i) => i === n || x.got >= was[i].got) ? (r[n].at - was[n].at) * need : -9; }); return { id, bit: hi > lo ? up : down }; });
  }
  /** Перетечь в форму b за время dur. */
  function pour(b, dur = SHAPE.flow) { flow = { a: { ...ctx.garment.dress.shape }, b, q: {}, t: 0, dur }; }
  function preset(id) {
    const p = PRESETS.find((x) => x.id === id); if (!p) return; noHint(); touched = true; chip = id; hold = null; joy.touch(); from = ctx.garment.dress.shape.len; { const to = yard.on ? yard.cut(p.shape) : p.shape; pour(to); flow.short = to !== p.shape; } turn.to(0, 6); chips();
    ctx.audio?.play('whoosh', { gain: .55, rate: 1.1 }); ctx.haptic?.('tick'); ctx.stage.rig.nudge(.25); ctx.heroine.play('look', { fade: .3 }).then(() => ctx.heroine.play('idle')); log('event', 'preset', id);
  }
  /** На сколько поднять кадр «в рост» с крупностью zoom, чтобы точка p осталась на той же высоте экрана. */
  function lean(p, zoom) {
    const s = ctx.stage.SHOTS.full, cam = ctx.stage.camera, dy = s.pos[1] - s.at[1], dz = s.pos[2] - s.at[2], d = Math.hypot(dy, dz) / zoom, sn = dy / Math.hypot(dy, dz), cs = dz / Math.hypot(dy, dz);
    const z = p.z, q = D.copy(p).project(cam).y * Math.tan(cam.fov * Math.PI / 360); return p.y - (q * (d - z * cs) + z * sn) / (cs + q * sn) - s.at[1];
  }
  /** Сколько метров у оси фигуры в высоте экрана: в таких долях платье ждёт сдвиг. */
  const span = () => { const c = ctx.stage.camera; return 2 * c.position.distanceTo(AXIS) * Math.tan(c.fov * Math.PI / 360); };
  /** Точка мира под пальцем в плоскости экрана, где лежит то, что держим. */
  function under(x, y, c, out) { const cam = ctx.stage.camera, r = ctx.stage.ray(x, y).ray; cam.getWorldDirection(F); return out.copy(r.origin).addScaledVector(r.direction, D.copy(c).sub(r.origin).dot(F) / r.direction.dot(F)); }
  /** Точку повели: форма меняется, но не дальше, чем хватает отреза. Возвращает { snap, x, y }: x, y — какая доля хода вбок и вдоль не прошла. */
  function pull(id, dx, dy) {
    const g = ctx.garment; if (!yard.on) return g.drag(id, dx, dy); const was = { ...g.dress.shape }, r = g.drag(id, dx, dy), { shape, short } = yard.fit(was, { ...g.dress.shape }); if (short) { g.setShape(shape); r.snap = null; }
    if (id !== 'neck' || dy) { if (yard.stop(short)) spent(); } const [kx, ky] = AXES[id]; r.x = short?.[kx] || 0; r.y = short?.[ky] || 0; return r;
  }
  /** Отрез кончился под пальцем. */
  function spent() { if (clock - spentAt < .5) return; spentAt = clock; ctx.haptic?.('tick'); ctx.audio?.play('tap', { rate: .7, gain: .9 }); talk.say('last@shape', null, 'last'); log('event', 'yard', 'stuck'); }
  /** Отпустили, перетекло: ушло до нитки — заметит; подол стал короче бабушкиного — лишнее падает к ногам. */
  function rested() {
    if (yard.spent) timers.after(SHAPE.spent, () => { if (yard.spent) talk.say('saved', () => yard.spent); });
    if (order.old && from - ctx.garment.dress.shape.len > SHAPE.shed && ctx.garment.shed) { ctx.garment.shed(from); ctx.audio?.play('snip', { gain: .7 }); timers.after(.4, () => ctx.audio?.play('fall', { gain: .6 })); log('event', 'shed', from.toFixed(2)); } from = ctx.garment.dress.shape.len;
  }
  function near(x, y) { let best = null, d = SHAPE.touch; for (const p of pts) { if (!p.live || p.a < .3) continue; ctx.stage.project(p.pos, S); const q = Math.hypot(S.x - x, S.y - y); if (q < d) { d = q; best = p; } } return best; }

  function pointer(type, x, y, now) {
    if (type !== 'up') joy.touch(x, y);
    if (type === 'down') {
      const p = near(x, y); if (!p) { turn.down(x, now); return; }
      noHint(); hold = p; led = false; touched = true; flow = null; turn.reset(); held.copy(p.pos); aimed.copy(held); from = ctx.garment.dress.shape.len; ctx.stage.project(held, S); gx = x - S.x; gy = y - S.y; const zoom = LEAN[p.id] || LEAN.hem; ctx.stage.rig.shot('full', { dur: SHAPE.lean, zoom, y: lean(held, zoom) }); timers.clear(); ctx.heroine.look(gaze); if (joy.guess) timers.after(SHAPE.glance, () => { if (hold) ctx.heroine.look(null); }); ctx.audio?.play('tap', { gain: .7 }); ctx.haptic?.('tick'); log('input', 'grab', p.id);
    } else if (type === 'move') {
      if (!hold) { turn.move(x, now); turned = now; return; }
      // Ведём точку в мире, а не копим пиксели: камера подаётся, а ткань остаётся ровно под пальцем.
      const st = ctx.stage, k = span(); under(x - gx, y - gy, held, W).sub(held); held.add(W); R.setFromMatrixColumn(st.camera.matrixWorld, 0); led = hold.id === 'neck'; const dx = W.dot(R) / k, dy = led ? 0 : -W.y / k; if (W.lengthSq() < 1e-10) return; aimed.copy(held);
      const r = pull(hold.id, dx, dy); if (r?.x || r?.y) { const along = W.dot(R); held.addScaledVector(R, -along * r.x).addScaledVector(W.addScaledVector(R, -along), -r.y); }       // отрез кончился: держим точку там, где она встала, — вернётся палец, и она пойдёт с того же места
      if (chip) { chip = null; chips(); }
      if (r?.snap) { ctx.audio?.play('pin', { gain: .6 }); ctx.haptic?.('tick'); st.fx.ring(hold.pos, { r: .045 }); log('event', 'snap', hold.id + '=' + r.snap); }
    } else if (hold) { const { id } = hold; hold = null; yard.stop(false); ctx.heroine.look(null); joy.check(order, '', id); rested(); timers.after(SHAPE.linger, () => { if (!hold) ctx.stage.rig.shot('full', { dur: SHAPE.back, ...BASE }); }); } else { turn.up(now); turned = now; }
  }
  function update(dt, now) {
    clock = now; if (t0 < 0) t0 = now; timers.update(now); talk.update(now); joy.update(now); guard.update(now); if (aim && now - aimAt > .2) { aimAt = now; aim.list = guide(aim.id); } if (!turn.on && turned && now - turned > (joy.guess ? SHAPE.eager : SHAPE.rest)) { turned = 0; turn.to(0, 2.2); } turn.update(dt); rustle.update(dt);
    if (flow) {
      flow.t = Math.min(1, flow.t + dt / flow.dur); const e = ease.inOut3(flow.t), { a, b, q } = flow; for (const k in b) q[k] = WHOLE.has(k) ? (flow.t > .4 ? b[k] : a[k]) : lerp(a[k], b[k], e); ctx.garment.setShape(q); if (flow.t >= 1) { const { short } = flow; flow = null; joy.check(order, '', 'preset'); if (short && yard.stop(true)) { spent(); timers.after(SHAPE.short, () => { if (!hold) yard.stop(false); }); } rested(); }
    } else if (hold && now - peek > (joy.guess ? 0 : SHAPE.peek)) { peek = now; joy.check(order, 'held', hold.id); }
    const hs = ctx.garment.handles(); if (led && hold) { const e = held.y - hs.find((q) => q.id === 'neck').pos.y; if (Math.abs(e) > SHAPE.slack) pull('neck', 0, -e / span() * SHAPE.chase); }
    yard.update(dt, !!hold || !!flow); if (hold && yard.stuck) { tug.of = hold; spring(tug, D.copy(aimed).sub(hold.pos), dt); } else if (tug.of) spring(tug, null, dt);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], h = hs[i]; p.live = !!h; if (!h) { points.set(i, p.pos, 0, 0, 0, 0); continue; }
      if (p.id !== h.id) { p.id = h.id; p.pos.copy(h.pos); } p.pos.lerp(h.pos, 1 - Math.exp(-(hold === p ? 40 : 18) * dt));
      const born = clamp((now - t0 - .35 - i * .09) / .34), mine = hold === p, other = hold && !mine, front = turn.facing, tell = !hold && aim?.list.find((q) => q.id === p.id), hush = !hold && !tell && !!aim?.list.length;                 // спиной точки гаснут
      p.a = damp(p.a, front > .35 ? (other ? .28 : hush ? SHAPE.hush : 1) : 0, 9, dt); p.k = damp(p.k, mine ? 1.22 : tell ? 1.15 : other || hush ? .8 : 1, 14, dt); const s = born <= 0 ? 0 : ease.back(born);
      points.set(i, tug.of === p ? D.copy(p.pos).add(tug.x) : p.pos, s * p.k, tell ? 2 : hush ? 0 : touched ? .25 : 1, p.a, tell ? tell.bit : hush || mine || touched && other ? 0 : DIRS[p.id] || 0);
    }
    points.flush(now); if (hold) gaze.set(hold.pos.x * 1.5, Math.max(hold.pos.y, .74), Math.max(hold.pos.z, .2) + .5);     // взгляд вниз, но лицо не прячет
    if (hinted) { ctx.stage.project(pts[0].pos, S); ctx.ui.hint({ kind: 'drag', from: { x: S.x, y: S.y }, to: { x: S.x, y: order.old ? S.y - SHAPE.up : Math.min(S.y + 78, ctx.stage.h * .76) } }); }
  }
  /** Бабушкиных платьев ещё не переделывали: рука покажет главное — подол вверх. Просят в пол или шлейф — не зовём не туда. */
  const novice = () => !(ctx.save.album || []).some((a) => a.turn?.id === 'old') && !order.wishes.some((w) => WISHES[w]?.zone == null && HOW[w]?.handle === 'hem' && HOW[w].dir === 'down');
  return {
    points,
    enter(p) {
      const r = ++run; order = p.order; hold = flow = null; chip = null; touched = false; aim = null; t0 = -1; turned = 0; timers.clear(); turn.reset(); guard.reset(); joy.begin(order); talk.begin(order); yard.begin(order); tug.of = null; tug.x.set(0, 0, 0); tug.v.set(0, 0, 0); for (const q of pts) { q.id = ''; q.a = 0; q.k = 1; }
      points.show(); ctx.stage.rig.shot('full', { dur: .9, ...BASE }); ctx.heroine.play('idle'); joy.rest(.4); ctx.heroine.look(null); ctx.ui.tray(null); chips(); ctx.ui.next({ enabled: true, onTap: () => { if (!guard.stop(order)) finish({}); } });
      if (order.old) ctx.garment.aged?.(order.old.fabric);
      if (p.tutorial || order.old && novice()) timers.after(1, () => { if (r === run && !touched) hinted = true; });
      return new Promise((q) => { done = q; });
    },
    pointer, update,
    /** Открыт ярлык пожелания: пульсирует точка, которой оно исполняется, стрелка — куда тянуть; остальные притихли. Камера стоит. null — как было. */
    wish(id) {
      aim = id && order ? { id, list: guide(id) } : null; aimAt = 0; if (!aim?.list.length) { if (!hold) ctx.heroine.look(null); return; }
      noHint(); if (turn.facing < .8) { turned = 0; turn.to(0, 4); } const p = pts.find((q) => q.id === aim.list[0].id); if (p) { gaze.set(p.pos.x * 1.5, Math.max(p.pos.y, .74), Math.max(p.pos.z, .2) + .5); ctx.heroine.look(gaze); }
    },
    /** Бот: ближайший готовый силуэт, потом форма образца. */
    async auto() {
      const r = run, s = ctx.core.sampleDress(order).shape, far = (p) => ['len', 'full', 'flareAt', 'over', 'sleeve'].reduce((q, k) => q + Math.abs(p.shape[k] - s[k]), 0);
      preset(PRESETS.reduce((a, b) => (far(b) < far(a) ? b : a)).id); await timers.wait(SHAPE.flow + .5); if (r !== run) return; pour(s, .7); await timers.wait(1.3); if (r !== run) return; joy.check(order); await timers.wait(.9); if (r === run) finish({});
    },
    leave() { run++; done = null; ctx.ui.tag?.(null); hold = flow = aim = null; hinted = false; joy.end(); guard.reset(); timers.clear(); talk.hush(); yard.end(); points.hide(); turn.stop(); rustle.stop(); ctx.heroine?.look(null); ctx.ui.chips(null); ctx.ui.next(null); ctx.ui.hint(null); },
  };
}
