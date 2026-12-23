import { memo, useMemo, type MouseEvent } from "react";
import { penroseTiles, tileAt, type Tile } from "../penrose.ts";
import { TOTAL_PLACES } from "../place.ts";

const SIZE = 1000;
const at = (n: number) => ((n + 1) * SIZE) / 2;
const outline = (t: Tile) => `M${t.points.map(([x, y]) => `${at(x).toFixed(1)} ${at(y).toFixed(1)}`).join("L")}Z`;

const Field = memo(function Field({ tiles, claimed }: { tiles: Tile[]; claimed: number }) {
  const path = (kind: Tile["kind"]) => tiles.slice(claimed).filter((t) => t.kind === kind).map(outline).join("");
  return (
    <>
      <path className="map-kite" d={path("kite")} />
      <path className="map-dart" d={path("dart")} />
      <path className="map-claimed" d={tiles.slice(0, claimed).map(outline).join("")} />
    </>
  );
});

/** One Penrose tile per place, claimed places filled. Selecting by number in the form below does the same job. */
export function PlaceMap({ claimed, next, selected, onSelect }: { claimed: number | undefined; next: number | undefined; selected: number; onSelect: (place: number) => void }) {
  const tiles = useMemo(() => penroseTiles(TOTAL_PLACES), []);
  const locate = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return tileAt(tiles, ((event.clientX - box.left) / box.width) * 2 - 1, ((event.clientY - box.top) / box.height) * 2 - 1) + 1;
  };
  const chosen = tiles[selected - 1];
  const upcoming = next ? tiles[next - 1] : undefined;
  return (
    <figure className="map">
      <svg
        viewBox={`-4 -4 ${SIZE + 8} ${SIZE + 8}`}
        role="img"
        aria-label={claimed === undefined ? "Map of 3,000 places" : `Map of 3,000 places, ${claimed} claimed`}
        onClick={(event) => {
          const place = locate(event);
          if (place) onSelect(place);
        }}
      >
        <Field tiles={tiles} claimed={claimed ?? 0} />
        {upcoming && <path className="map-next" d={outline(upcoming)} />}
        {chosen && <path className="map-selected" d={outline(chosen)} />}
      </svg>
      <figcaption>
        <strong className="number">{claimed === undefined ? "3,000 places" : `${claimed.toLocaleString("en-US")} of 3,000 claimed`}</strong>
        <span>One tile per place, numbered from the centre. Claimed places turn amber. Select a tile, or enter its number below.</span>
      </figcaption>
    </figure>
  );
}
