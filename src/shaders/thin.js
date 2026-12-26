// thin.js — прореженная сетка платья для тени, контакта и отражения. Складки идут сверху вниз, соседние строки почти совпадают,
// поэтому строки берём через одну: треугольников вдвое меньше, на глаз тень та же. Основной кадр рисуется полной сеткой.
import * as THREE from 'three';

const MIN = 6000;                // индексов: мелкие сетки не трогаем
const known = new WeakMap();     // индекс сетки → { index, row } или null, если это не ровная сетка строк
const live = [], full = [], start = [], count = [];

/** Ровная сетка узнаётся по первому квадрату: (a, a + ширина, a + 1 …) или зеркально (a, a + 1, a + ширина …). */
function build(ix) {
  const a = ix.array, n = ix.count, mu = Math.max(a[1], a[2]) - a[0]; if (n < MIN || a[0] !== 0 || mu < 8) return null;
  let row = 0; while (row < n && a[row] < mu) row += 6; const rows = n / row; if (row >= n || rows % 2 || rows !== Math.floor(rows)) return null;
  for (let r = 0; r < rows; r++) if (a[r * row] !== r * mu) return null;
  const out = new a.constructor(n / 2); for (let r = 0, k = 0; r < rows; r += 2) { const low = (r + 1) * mu; for (let i = r * row, e = i + row; i < e; i++) out[k++] = a[i] >= low ? a[i] + mu : a[i]; }
  return { index: new THREE.BufferAttribute(out, 1), row };
}
/** Подменить индекс одной сетки. */
function swap(g) {
  const ix = g.index; if (!ix || ix.count < MIN || live.includes(g)) return; let t = known.get(ix); if (t === undefined) known.set(ix, t = build(ix)); if (!t) return;
  const d = g.drawRange, r0 = d.start / t.row, r1 = Math.min(ix.count, d.start + d.count) / t.row; if (r0 % 1 || r1 % 1) return;
  live.push(g); full.push(ix); start.push(d.start); count.push(d.count); g.index = t.index; d.start = Math.floor(r0 / 2) * t.row; d.count = Math.max(0, Math.ceil(r1 / 2) - Math.floor(r0 / 2)) * t.row;
}
const take = (o) => { if (o.isMesh && !o.isInstancedMesh) swap(o.geometry); };
/** Подменить сетки платья прореженными; обязательно вернуть back() до основного кадра. */
export function thin(root) { root.traverseVisible(take); }
export function back() { for (let i = 0; i < live.length; i++) { const g = live[i]; g.index = full[i]; g.drawRange.start = start[i]; g.drawRange.count = count[i]; } live.length = full.length = start.length = count.length = 0; }
