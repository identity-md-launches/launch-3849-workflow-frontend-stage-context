/**
 * The map: a kite-and-dart Penrose patch with exactly one tile per place, numbered outward from
 * the centre. It is this site's drawing of the collection, not contract data.
 */
export type Point = [number, number];
export interface Tile {
  kind: "kite" | "dart";
  points: Point[];
  x: number;
  y: number;
}

/**
 * Half of a tile, cut along its axis of symmetry a-b.
 * 0, half a kite: a is the tail, b the front, c the side. 1, half a dart: a is the tip, b the notch, c the wing.
 */
type Half = [0 | 1, Point, Point, Point];

const PHI = (1 + Math.sqrt(5)) / 2;
const toward = (a: Point, b: Point): Point => [a[0] + (b[0] - a[0]) / PHI, a[1] + (b[1] - a[1]) / PHI];

function subdivide(halves: Half[]): Half[] {
  const out: Half[] = [];
  for (const [kind, a, b, c] of halves) {
    if (kind === 0) {
      const q = toward(c, a);
      const r = toward(a, b);
      out.push([0, c, r, b], [0, c, r, q], [1, a, q, r]);
    } else {
      const q = toward(a, c);
      out.push([0, a, b, q], [1, c, q, b]);
    }
  }
  return out;
}

/** Returns `count` tiles in a disc of radius 1, ordered from the centre outward. */
export function penroseTiles(count: number, levels = 8): Tile[] {
  const at = (degrees: number): Point => [Math.sin((degrees * Math.PI) / 180), -Math.cos((degrees * Math.PI) / 180)];
  let halves: Half[] = [];
  for (let i = 0; i < 5; i++) {
    for (const side of [-36, 36]) halves.push([0, [0, 0], at(72 * i), at(72 * i + side)]);
  }
  for (let i = 0; i < levels; i++) {
    halves = subdivide(halves);
    // Only the inner part of the last patch is kept, so drop halves that cannot reach it.
    if (i >= 3) halves = halves.filter(([, a]) => Math.hypot(a[0], a[1]) < 0.75);
  }

  // Two mirrored halves share the tile's axis, edge AB. Join them back into one kite or dart.
  const key = (p: Point) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
  const waiting = new Map<string, Half>();
  const tiles: Tile[] = [];
  for (const half of halves) {
    const [kind, a, b, c] = half;
    const axis = `${kind}|${[key(a), key(b)].sort().join("|")}`;
    const other = waiting.get(axis);
    if (!other) {
      waiting.set(axis, half);
      continue;
    }
    waiting.delete(axis);
    const points: Point[] = [a, c, b, other[3]];
    tiles.push({
      kind: kind === 0 ? "kite" : "dart",
      points,
      x: points.reduce((sum, p) => sum + p[0], 0) / 4,
      y: points.reduce((sum, p) => sum + p[1], 0) / 4,
    });
  }
  const order = (t: Tile) => Math.round(Math.hypot(t.x, t.y) * 1e5);
  const angle = (t: Tile) => (Math.atan2(t.x, -t.y) + 2 * Math.PI + 1e-6) % (2 * Math.PI);
  tiles.sort((s, t) => order(s) - order(t) || angle(s) - angle(t));
  const kept = tiles.slice(0, count);
  const reach = Math.max(...kept.flatMap((t) => t.points.map((p) => Math.hypot(p[0], p[1]))));
  const scale = (p: Point): Point => [p[0] / reach, p[1] / reach];
  return kept.map((t) => ({ kind: t.kind, points: t.points.map(scale), x: t.x / reach, y: t.y / reach }));
}

/** The index of the tile under a point, or -1. */
export function tileAt(tiles: Tile[], x: number, y: number): number {
  return tiles.findIndex(({ points }) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i]!;
      const [xj, yj] = points[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}
