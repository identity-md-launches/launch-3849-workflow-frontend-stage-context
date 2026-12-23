import { AddressLink } from "../ui.tsx";
import type { PlaceRecord } from "../place.ts";

const rad = Math.PI / 180;
const PHI = (1 + Math.sqrt(5)) / 2;
/** Tail or tip at the bottom, as in the site's mark. */
const wing = (sign: 1 | -1) => [sign * PHI * Math.sin(36 * rad), -PHI * Math.cos(36 * rad)];
const hex = (points: number[][]) => points.map(([x = 0, y = 0]) => [x + y / 2, (Math.sqrt(3) / 2) * y]);
/** The published geometry of the shapes the collection's tile names stand for. Other tiles have no picture here. */
const SHAPES: Record<string, { label: string; points: number[][] }> = {
  "aperiodic-01": { label: "Penrose kite", points: [[0, 0], wing(1), [0, -PHI], wing(-1)] },
  "aperiodic-02": { label: "Penrose dart", points: [[0, 0], wing(1), [0, -1], wing(-1)] },
  "aperiodic-03": { label: "Pinwheel triangle", points: [[0, 0], [2, 0], [2, 1]] },
  "aperiodic-04": {
    label: "The hat",
    points: hex([[0, 0], [-1, -1], [0, -2], [2, -2], [2, -1], [4, -2], [5, -1], [4, 0], [3, 0], [2, 2], [0, 3], [0, 2], [-1, 2]]),
  },
};

function TileShape({ tile }: { tile: string }) {
  const shape = SHAPES[tile];
  if (!shape) return null;
  const xs = shape.points.map((p) => p[0]!);
  const ys = shape.points.map((p) => p[1]!);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  const pad = Math.max(w, h) * 0.04;
  return (
    <svg className="tile-shape" viewBox={`${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`} role="img" aria-label={shape.label}>
      <polygon points={shape.points.map((p) => p.join(",")).join(" ")} />
    </svg>
  );
}

export function PlaceCard({ record, contract }: { record: PlaceRecord; contract: string }) {
  const { metadata, tokenId, localHash, contractHash, matches, json, owner } = record;
  const unclaimed = owner.toLowerCase() === contract.toLowerCase();
  return (
    <div className="card">
      <div className="card-head">
        <h3>{metadata.name}</h3>
        <TileShape tile={metadata.tile} />
      </div>
      <dl className="facts">
        <dt>Tile</dt>
        <dd>{metadata.tile}</dd>
        <dt>Words</dt>
        <dd>{metadata.words.join(", ")}</dd>
        <dt>$PLACE</dt>
        <dd className="number">{String(metadata.$PLACE)}</dd>
        <dt>Bound key</dt>
        <dd>{metadata.bound_key === null ? "null (not claimed yet)" : <AddressLink address={metadata.bound_key} full />}</dd>
        <dt>Owner</dt>
        <dd>{unclaimed ? "The contract, until claimed" : <AddressLink address={owner} />}</dd>
        <dt>Content hash</dt>
        <dd>
          <span className="mono break">{localHash}</span>
          <span className={matches ? "verdict good" : "verdict bad"}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={matches ? "M3 8.5l3.2 3.2L13 5" : "M4 4l8 8M12 4l-8 8"} />
            </svg>
            {matches ? `Equals contentHash(${tokenId})` : `Does not equal contentHash(${tokenId}), which is ${contractHash}`}
          </span>
        </dd>
      </dl>
      <details>
        <summary>Show the hashed JSON</summary>
        <pre>{json}</pre>
      </details>
    </div>
  );
}
