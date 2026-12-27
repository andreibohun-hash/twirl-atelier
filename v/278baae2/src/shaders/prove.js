// prove.js — «проба»: каждая программа встречается с видеокартой заранее, по одной и не на глазах.
// Драйвер собирает программу в три приёма. Текст переводится в фоне; связывание этого перевода ждёт; конвейер под цель и состояние строится при первом рисунке.
// Кто ждёт или строит — тот держит видеокарту, а с ней и кадр. Поэтому связываем, когда перевод готов, а первый рисунок делаем сами: двойник предмета — в цель 8×8
// того же формата, что у кадра. На сцену образцы не выходят и картинку не трогают.
import * as THREE from 'three';
import { log } from '../util.js';

const PX = 8;            // сторона цели: считаются вершины, пикселей почти нет
const SLOW = 28;         // мс: проба ответила позже — драйвер видит программу впервые (сам ответ приходит через кадр, это около 15 мс)
const TEXT = 80;         // мс: столько даём тексту на перевод, прежде чем связывать программу
const BUSY = 2;          // мс: дело заняло больше — остальное ждёт следующего кадра
const LONG = 14;         // мс: такое дело на глазах у игрока — рывок, пишем в журнал, чьё оно
const REST = 4;          // столько обычных кадров проходит после такой пробы: рывки не сливаются в один
const GIVE_UP = 9000;    // мс: программу, которая всё не готова, отпускаем — соберётся при показе

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** Ближайший кадр. Вкладка спрятана — кадров нет, идём по часам. */
const frame = () => Promise.race([new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))), nap(90)]);   // не в самом кадре, а сразу после: его рисунок уже в очереди и в счёт пробы не попадёт

/** msaa — сэмплы кадра; depth(light, n) — завести источнику карту тени, как у ключа; foot — материал контакта с полом; room() — отражения места. */
export function createProver({ renderer, msaa, depth, foot, room }) {
  const gl = renderer.getContext(), stand = new THREE.Scene(), eye = new THREE.PerspectiveCamera(30, 1, .01, 10), every = new THREE.Layers(), ball = new THREE.Sphere(), plain = new Map(), key = new THREE.DirectionalLight();
  let aim = null, seen = new Set(); stand.name = 'proof'; stand.matrixWorldAutoUpdate = false; every.enableAll(); eye.layers.enableAll(); eye.name = 'mirror';   // по этому имени шифон рисует один слой: остальные пробуем отдельно
  key.castShadow = true; stand.add(key, new THREE.DirectionalLight(), new THREE.DirectionalLight(), new THREE.HemisphereLight());   // источников столько же, сколько в игре: программы выходят те же самые
  const LAMPS = stand.children.length;

  // three отдаёт тексты и тут же связывает программу, а видеопроцесс на связывании стоит, пока их переводят: 15–20 мс на каждую. Свои программы связываем позже —
  // или в тот миг, когда программа понадобилась кадру.
  const link = gl.linkProgram.bind(gl), open = []; let hold = false;
  gl.linkProgram = (p) => { if (hold) open.push({ p, at: performance.now(), prog: null }); else link(p); };
  function compile(o, cam = eye, scene = stand) {
    hold = true; try { renderer.compile(o, cam, scene); } finally { hold = false; }
    for (const x of open) if (!x.prog) {
      const g = x.prog = renderer.info.programs.find((q) => q.program === x.p), own = { getUniforms: g.getUniforms, getAttributes: g.getAttributes, isReady: g.isReady };
      x.tie = () => { Object.assign(g, own); open.splice(open.indexOf(x), 1); if (g.program) link(x.p); };
      g.getUniforms = () => { x.tie(); return g.getUniforms(); }; g.getAttributes = () => { x.tie(); return g.getAttributes(); }; g.isReady = () => false;
    }
  }
  /** Связать до n программ, чьим текстам не меньше age мс. */
  function tie(n = 99, age = TEXT) { const now = performance.now(); for (const x of [...open]) if (now - x.at >= age) { x.tie(); if (!--n) return; } }

  /** Цели: кадр (он же отражение, зеркальце, снимок и образцы), карта тени, контакт с полом. */
  function aims() {
    if (aim) return aim; const lamp = new THREE.DirectionalLight(); depth(key, PX); depth(lamp, PX); stand.environment = room();
    return aim = { view: new THREE.WebGLRenderTarget(PX, PX, { type: THREE.HalfFloatType, samples: msaa }), shade: lamp.shadow.map, foot: new THREE.WebGLRenderTarget(PX, PX) };
  }
  /** Чем three нарисует предмет в карту тени: та же настройка, что в getDepthMaterial. */
  function shadeOf(o, m) {
    const side = m.shadowSide ?? (m.side === THREE.DoubleSide ? THREE.DoubleSide : m.side === THREE.FrontSide ? THREE.BackSide : THREE.FrontSide), test = m.alphaToCoverage ? .5 : m.alphaTest, k = side + '|' + !!m.map + !!m.alphaMap + (test > 0);
    let d = o.customDepthMaterial || plain.get(k); if (!d) plain.set(k, d = new THREE.MeshDepthMaterial()); d.side = side; d.map = m.map || null; d.alphaMap = m.alphaMap || null; d.alphaTest = test; return d;
  }
  /** Всё, что рисуется за один предмет: сам, слои шифона, тень, у стоящих на полу — контакт. */
  function parts(o, low = false) {
    const out = [], put = (m, to) => { if (m) out.push({ o, m, to }); };
    for (const m of [].concat(o.material)) { put(m, 'view'); put(m.userData.back, 'view'); put(m.userData.near, 'view'); if (o.castShadow) put(shadeOf(o, m), 'shade'); } if (low) put(foot, 'foot'); return out;
  }
  /** Предметы группы → части. */
  function all(group, low) { const out = []; group.traverse((o) => { if (o.material && (o.isMesh || o.isPoints || o.isLine)) out.push(...parts(o, low)); }); return out; }

  /** Двойник: тот же предмет с другим материалом. Настоящий об этом не узнаёт — ни слои, ни видимость, ни матрицы не меняем. */
  function twin(o, m) { const t = Object.create(o); t.material = m; t.children = []; t.parent = stand; t.layers = every; t.frustumCulled = false; t.visible = true; t.onBeforeRender = t.onAfterRender = () => {}; if (o.boundingSphere !== undefined) t.boundingSphere = ball; return t; }
  /** Конвейер зависит и от раскладки вершин: другая раскладка — ещё один первый рисунок. */
  function shape(o) { const a = o.geometry.attributes; let s = o.isInstancedMesh ? (o.instanceColor ? 'IC' : 'I') : ''; for (const k in a) { const q = a[k]; s += ' ' + k + q.itemSize + (q.isInterleavedBufferAttribute ? 'i' + q.data.stride + '.' + q.offset : '') + (q.array?.BYTES_PER_ELEMENT || 0) + (q.normalized ? 'n' : ''); } return s; }
  /** Отдать программу драйверу: текст собирается в фоне. false — такая уже пробована. */
  function kick(u) {
    aims(); u.t = twin(u.o, u.m); compile(u.t); u.prog = renderer.properties.get(u.m).currentProgram; u.at = performance.now();
    u.key = [u.prog.id, u.to, shape(u.o), u.m.blending, u.m.transparent, u.m.colorWrite, u.m.alphaToCoverage].join('|'); return !seen.has(u.key);
  }
  function shoot(u) {
    if (seen.has(u.key)) return; seen.add(u.key); const rt = renderer.getRenderTarget(); stand.children.push(u.t); renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(aim[u.to]); renderer.render(stand, eye); renderer.setRenderTarget(rt); stand.children.length = LAMPS;
  }
  /** Видеокарта всё доделала; возвращает, сколько ждали. Страницу не останавливает. */
  const idle = () => new Promise((r) => {
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t0 = performance.now(); gl.flush();
    const look = () => { if (!gl.isContextLost() && gl.clientWaitSync(s, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - t0 < 1000) { setTimeout(look, 3); return; } gl.deleteSync(s); r(performance.now() - t0); }; setTimeout(look, 0);
  });

  return {
    parts, all,
    /** Предмет вышел на сцену с программой, которой ещё нет: то же, что renderer.compile, но видеокарта перевода не ждёт. */
    compile(o, cam, scene) { compile(o, cam, scene); if (open.length) setTimeout(tie, TEXT + 5); },
    /** Материал только что завели: пусть текст собирается, пока грузится остальное. */
    early(o) { try { for (const u of parts(o)) kick(u); setTimeout(tie, TEXT + 5); } catch (e) { log('event', 'proof', e.message); } },
    /**
     * Выполнить дела по порядку. Дело — часть предмета или функция (может вернуть ещё дела). calm() — на сцену смотрят: за кадр — одно дело и одна проба, сразу после
     * настоящего кадра. Иначе — подряд: что собралось, то и пробуем, пока в фоне собирается следующее.
     */
    async run(jobs, calm = () => false) {
      const line = [...jobs], soon = []; let rest = 0, slow = 0, n = 0;
      while (line.length || soon.length || open.length) {
        const easy = calm(); if (easy) { await frame(); if (gl.isContextLost()) return; }
        const t0 = performance.now();
        do {
          const j = line.shift(), t1 = performance.now(); if (!j) break; try { if (typeof j === 'function') { const more = j(); if (Array.isArray(more)) line.unshift(...more); } else if (kick(j)) soon.push(j); } catch (e) { log('event', 'proof', e.message); }
          if (easy && performance.now() - t1 > LONG) log('event', 'proof.long', Math.round(performance.now() - t1) + ' мс ' + (j.tag || j.m?.name || j.m?.type || 'дело'));
        } while (!easy && performance.now() - t0 < 12);
        if (easy && performance.now() - t0 > BUSY) continue;   // дело вышло длинным — на этот кадр хватит
        if (easy) tie(1); else tie(99, line.length ? TEXT : 0); if (easy && rest-- > 0) continue;
        let i; while ((i = soon.findIndex((u) => u.prog.isReady() || performance.now() - u.at > GIVE_UP)) >= 0) { const u = soon.splice(i, 1)[0]; if (seen.has(u.key)) continue; shoot(u); n++; if (easy) { const ms = await idle(); if (ms > SLOW) { rest = REST; slow++; } break; } if (performance.now() - t0 > 30) break; }
        if (!easy) await nap(soon.length && !line.length && i < 0 ? 3 : 0);
      }
      return { n, slow };
    },
    idle,
    /** После потери контекста конвейеров нет — знакомимся заново. */
    drop() { seen = new Set(); aim = null; key.shadow.map = null; open.length = 0; },
  };
}
