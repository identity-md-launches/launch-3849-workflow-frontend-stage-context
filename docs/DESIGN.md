# Design

This describes the claim site in [web/](../web/README.md). It lives in `docs/` because the assignment did not allow new files at the repository root. All tokens and styles are in `web/src/styles.css`.

## Overview

The audience is someone with a wallet who wants to know one thing: can I claim? The first screen answers that beside a disc of 3,000 Penrose tiles, one for each place. Claimed places turn amber, so the picture is contract state rather than decoration.

System rules: one deep green field per page, flat surfaces, large plain headings, and one filled button per task. The split hero belongs to this page only.

## Colors

Primitives are hex values named by hue (`--green-50` to `--green-950`, `--mint-*`, `--amber-400`, `--red-*`). Components use roles, which switch theme with `light-dark()` and the system preference.

| Role | Light | Dark | Use |
|---|---|---|---|
| `--color-page` | `#eaf0e8` | `#0d1a15` | Page background |
| `--color-surface` | `#f7faf5` | `#15261f` | Cards, fields, dialog, plain buttons |
| `--color-text` | `#12302a` | `#eaf0e8` | Text |
| `--color-text-quiet` | `#4a6257` | `#a9c4b6` | Hints and data labels |
| `--color-line` | `#d3dfd3` | `#2b4238` | Dividers, segment track, code, disabled buttons |
| `--color-field-line` | `#6f8a7c` | `#6f8a7c` | Field and button borders |
| `--color-accent` | `#0b6b4c` | `#7fd9b2` | Primary buttons, links, good results |
| `--color-on-accent` | `#f7faf5` | `#0d1a15` | Text on the accent |
| `--color-error` | `#a3271b` | `#ff9d8f` | Errors, always with text |
| `--color-focus` | `#12302a` | `#eaf0e8` | Focus ring |

The map keeps `--map-ground`, `--map-kite`, `--map-dart`, `--map-claimed` and `--map-mark` in both themes. Amber means a claimed place, or the shape of a place's tile. It is never an action.

## Typography

Schibsted Grotesk (variable, 400 to 900, Latin) is bundled at `web/src/schibsted-grotesk-latin-wght-normal.woff2`, with `system-ui` as fallback. Its licence is exported at `licenses/schibsted-grotesk.txt`. Addresses, hashes and code use the system monospace stack in `--mono`.

| Token | Size | Weight | Use |
|---|---|---|---|
| `--text-title` | 40 to 76 px, fluid | 800 | The one `h1` |
| `--text-heading` | 28 px | 650 | `h2`, and the claim state |
| `--text-lead` | 20 px | 400 or 650 | Lead line from 700 px, `h3`, map count |
| `--text-body` | 16 px | 400 or 650 | Text, fields, buttons, labels |
| `--text-small` | 14 px | 400 or 650 | Hints, errors, addresses, hashes |

Body line height is 1.5, headings 1.2, the title 1.02. Paragraphs stop at 62 characters. Hashes and addresses wrap and are never cut. Tabular figures are not used, because this font then sets commas and points at full digit width.

## Layout

`--gutter` runs from 16 to 56 px and sets every edge. Sections use `.split`: one column, then two equal columns from 960 px. The hero uses the same split, with the map filling its half to the screen edge. The claim always comes before the map in reading order.

* Under 640 px, data lists stack each label over its value and the wallet dialog is a bottom sheet.
* Under 700 px, the header's section links are hidden. The page order is the navigation.
* Groups are 16 to 20 px apart inside, 48 to 72 px apart between columns, and 64 to 88 px above sections.

## Elevation & Depth

Flat. Cards differ from the page by surface color only. The native dialog is the only overlay, with a dark green backdrop. There are no shadows.

## Shapes

Fields and buttons use `--radius` (10 px). Cards and the dialog use `--radius-panel` (16 px). The segment track adds its 4 px padding to the inner radius. The kite is the mark, the favicon and the first tile.

## Components

| Component | Source | Notes |
|---|---|---|
| `ActionButton` | `src/ui.tsx` | Shows the next possible step: connect, switch network, or the action. Has busy and disabled states. |
| `ActionStatus`, `useAction` | `src/ui.tsx` | Progress for one transaction: checking, wallet, confirming, done, failed. It is a live region beside its button, with an explorer link. |
| `Field`, `describe` | `src/ui.tsx` | Label, hint and error tied to the input. A failed submit focuses the first invalid field. Amounts accept a decimal point or comma and refuse an ambiguous one (`src/amount.ts`). |
| `Segments` | `src/ui.tsx` | Native radio group drawn as a segmented control, so arrow keys work. |
| `AddressLink`, `Amount`, `CopyButton` | `src/ui.tsx` | Checksummed addresses with an explorer link, and amounts with the full value in the title. |
| `WalletButton` and its dialog | `src/wallet.tsx` | One header control. Native `<dialog>`, so focus is held inside and returned on close. |
| `PlaceCard` | `src/components/PlaceCard.tsx` | Metadata, owner, hash verdict and the exact JSON. |
| `PlaceMap` | `src/components/PlaceMap.tsx` | The disc. Clicking a tile fills the lookup field, which is the keyboard path. |

Buttons are `.button`, plus `.primary`, `.small` or `.wide`. Hover styles apply only where hover exists. Presses scale to 0.96 and the spinner turns only when reduced motion is not requested.

## Do's and Don'ts

* Start a new section with `.split` and an `h2`. Put explanation or data first and the form second.
* Give each form one `ActionButton` and one `ActionStatus`. Put a further choice in `Segments`.
* Report a transaction from its receipt or a fresh read, never from a simulation or a quote.
* Use role tokens in components, not primitives. Do not use amber for buttons or warnings.
* Do not put a card inside a card, or add a border and a shadow to one surface.
