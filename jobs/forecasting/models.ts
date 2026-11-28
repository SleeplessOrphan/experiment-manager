import { seededRandom } from "../../manager/random";

/** Model settings the loop may choose, within the ranges in RANGES. */
export type ModelConfig =
  | { type: "logistic"; l2: number; epochs: number; learningRate: number }
  | { type: "boosted"; trees: number; depth: number; learningRate: number; minLeaf: number; subsample: number };

export const RANGES = {
  logistic: { l2: [0, 10], epochs: [20, 1000], learningRate: [0.001, 1] },
  boosted: { trees: [5, 300], depth: [1, 3], learningRate: [0.01, 0.3], minLeaf: [20, 1000], subsample: [0.3, 1] },
} as const;

export interface Model {
  predict(x: number[]): number;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** Plain logistic regression with an L2 penalty, trained by full-batch gradient descent. */
function trainLogistic(X: number[][], y: number[], c: { l2: number; epochs: number; learningRate: number }): Model {
  const d = X[0].length;
  const w = new Array(d).fill(0);
  let b = 0;
  const n = X.length;
  for (let e = 0; e < c.epochs; e++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const err = sigmoid(z) - y[i];
      for (let j = 0; j < d; j++) gw[j] += err * X[i][j];
      gb += err;
    }
    for (let j = 0; j < d; j++) w[j] -= c.learningRate * (gw[j] / n + c.l2 * w[j] / n);
    b -= c.learningRate * (gb / n);
  }
  return { predict: (x) => sigmoid(b + x.reduce((s, v, j) => s + v * w[j], 0)) };
}

type Node = { leaf: number } | { feature: number; threshold: number; left: Node; right: Node };

/** Gradient-boosted decision trees on log loss, with 32 quantile bins per feature. */
function trainBoosted(
  X: number[][],
  y: number[],
  c: { trees: number; depth: number; learningRate: number; minLeaf: number; subsample: number },
  seed: number,
): Model {
  const n = X.length;
  const d = X[0].length;
  const rand = seededRandom(seed);
  const thresholds = Array.from({ length: d }, (_, j) => {
    const sorted = X.map((r) => r[j]).sort((a, b) => a - b);
    return [...new Set(Array.from({ length: 31 }, (_, k) => sorted[Math.floor(((k + 1) * n) / 32)]))];
  });
  const prior = Math.min(0.99, Math.max(0.01, y.reduce((a, b) => a + b, 0) / n));
  const base = Math.log(prior / (1 - prior));
  const margin = new Array(n).fill(base);
  const trees: Node[] = [];

  const build = (rows: number[], g: number[], h: number[], depth: number): Node => {
    const G = rows.reduce((s, i) => s + g[i], 0);
    const H = rows.reduce((s, i) => s + h[i], 0);
    const leaf = { leaf: -G / (H + 1) };
    if (depth === 0 || rows.length < 2 * c.minLeaf) return leaf;
    let best = { gain: 0, feature: -1, threshold: 0 };
    const parent = (G * G) / (H + 1);
    for (let j = 0; j < d; j++) {
      for (const th of thresholds[j]) {
        let gl = 0, hl = 0, nl = 0;
        for (const i of rows) if (X[i][j] <= th) { gl += g[i]; hl += h[i]; nl++; }
        if (nl < c.minLeaf || rows.length - nl < c.minLeaf) continue;
        const gr = G - gl, hr = H - hl;
        const gain = (gl * gl) / (hl + 1) + (gr * gr) / (hr + 1) - parent;
        if (gain > best.gain) best = { gain, feature: j, threshold: th };
      }
    }
    if (best.feature < 0) return leaf;
    const left = rows.filter((i) => X[i][best.feature] <= best.threshold);
    const right = rows.filter((i) => X[i][best.feature] > best.threshold);
    return { feature: best.feature, threshold: best.threshold, left: build(left, g, h, depth - 1), right: build(right, g, h, depth - 1) };
  };
  const evalTree = (node: Node, x: number[]): number =>
    "leaf" in node ? node.leaf : evalTree(x[node.feature] <= node.threshold ? node.left : node.right, x);

  for (let t = 0; t < c.trees; t++) {
    const g = new Array(n), h = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = sigmoid(margin[i]);
      g[i] = p - y[i];
      h[i] = p * (1 - p);
    }
    const rows = Array.from({ length: n }, (_, i) => i).filter(() => rand() < c.subsample);
    const tree = build(rows, g, h, c.depth);
    trees.push(tree);
    for (let i = 0; i < n; i++) margin[i] += c.learningRate * evalTree(tree, X[i]);
  }
  return { predict: (x) => sigmoid(trees.reduce((s, tr) => s + c.learningRate * evalTree(tr, x), base)) };
}

export function train(X: number[][], y: number[], c: ModelConfig, seed: number): Model {
  return c.type === "logistic" ? trainLogistic(X, y, c) : trainBoosted(X, y, c, seed);
}

/** Returns a reason the settings are out of range, or null. */
export function checkModel(c: ModelConfig): string | null {
  const ranges = RANGES[c.type] as Record<string, readonly [number, number]> | undefined;
  if (!ranges) return `Unknown model type ${(c as { type: string }).type}`;
  for (const [k, [lo, hi]] of Object.entries(ranges)) {
    const v = (c as unknown as Record<string, number>)[k];
    if (typeof v !== "number" || !(v >= lo && v <= hi)) return `${c.type} ${k} must be between ${lo} and ${hi}`;
  }
  if (c.type === "boosted" && !Number.isInteger(c.depth)) return "boosted depth must be a whole number";
  return null;
}
