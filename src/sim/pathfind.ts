import { N } from './terrain';

/**
 * A* over the tile grid with 4-way movement. One instance owns its scratch buffers,
 * and a visit stamp makes clearing free, so repeated searches allocate only the result.
 */
export class PathFinder {
  private g = new Float32Array(N * N);
  private from = new Int32Array(N * N);
  private stamp = new Int32Array(N * N);
  private done = new Int32Array(N * N);
  private run = 0;
  private heap = new Int32Array(N * N * 4);
  private keys = new Float32Array(N * N * 4);
  private size = 0;

  private push(i: number, key: number) {
    let c = this.size++;
    const { heap, keys } = this;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (keys[p] <= key) break;
      heap[c] = heap[p]; keys[c] = keys[p]; c = p;
    }
    heap[c] = i; keys[c] = key;
  }
  private pop(): number {
    const { heap, keys } = this;
    const top = heap[0];
    const n = --this.size;
    if (n > 0) {
      const li = heap[n], lk = keys[n];
      let p = 0;
      for (;;) {
        let c = p * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= lk) break;
        heap[p] = heap[c]; keys[p] = keys[c]; p = c;
      }
      heap[p] = li; keys[p] = lk;
    }
    return top;
  }

  /**
   * @param cost cost of stepping from tile a to tile b, or a negative number if impossible
   * @param goal target tile, or a predicate for a nearest-match search
   * @returns tile indices from start to goal inclusive, or null
   */
  find(start: number, goal: number | ((i: number) => boolean), cost: (a: number, b: number) => number, minCost = 0.5, limit = 40000): number[] | null {
    const run = ++this.run;
    const { g, from, stamp, done } = this;
    const target = typeof goal === 'number' ? goal : -1;
    const test = typeof goal === 'function' ? goal : null;
    const gx = target % N, gz = (target / N) | 0;
    const heur = (i: number) => {
      if (target < 0) return 0;
      const dx = Math.abs((i % N) - gx), dz = Math.abs(((i / N) | 0) - gz);
      return (dx + dz) * minCost;
    };
    this.size = 0;
    g[start] = 0; from[start] = -1; stamp[start] = run;
    this.push(start, heur(start));
    let n = 0;
    while (this.size > 0) {
      const i = this.pop();
      if (done[i] === run) continue;
      done[i] = run;
      if (i === target || (test && test(i))) {
        const out: number[] = [];
        for (let p = i; p >= 0; p = from[p]) out.push(p);
        return out.reverse();
      }
      if (++n > limit) return null;
      const x = i % N, z = (i / N) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = z + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const j = nz * N + nx;
        if (done[j] === run) continue;
        const c = cost(i, j);
        if (c < 0) continue;
        const ng = g[i] + c;
        if (stamp[j] !== run || ng < g[j]) {
          g[j] = ng; stamp[j] = run; from[j] = i;
          this.push(j, ng + heur(j));
        }
      }
    }
    return null;
  }
}
