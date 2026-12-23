# Frontend validation

Checked on 2026-12-23 against the final export in `dist/`. This is the builder's own report, not an independent review.

**Result: complete for the stated scope.** The limitations are listed at the end.

## What ran

| Check | Result |
|---|---|
| `npm ci`, then `npm run build` (typecheck, bundle, manifest) | Passed. Two builds gave the same manifest hash. |
| `npm run check:export` | Passed. 19 assets, about 1.1 MB, all hashes and identifiers match the handoff. |
| `npm test` | 13 of 13 passed |
| `npm run test:browser` | 23 of 23 passed |
| Design probe, `taste.mjs`, at 320, 390 and 1440 wide | 16 of 16 passed |
| axe-core, light and dark, at 390 wide: disconnected, dialog open, eligible with a quote and form errors | No violations. It could not judge the contrast of the slippage menu because of its arrow image; that pair is computed below. |
| `npm audit` | No known vulnerabilities |
| Exported generator run from `dist/` | Output equals `data/tree.json` |

The browser suite runs headless Chromium on the export at a subpath, against local anvil forks of live Sepolia. The deployed bytecode and pool therefore did the work, and nothing was broadcast publicly. The test wallet announces itself by EIP-6963 and replaces the page's gas with its own estimate times 1.1, as Rainbow does. All writes took effect under that rule.

## Covered behaviour

* **Before claiming:** no wallet, phone browser, declined connection, wrong chain with error 4902 (switch, add, switch), not listed, eligible, no ETH for the fee, root mismatch, unreachable wallet network, and an ABI with the wrong hash.
* **Claiming:** declined, confirmed, and already claimed after a reload. The place ID comes from the `Claimed` event. The content hash was `0xbe4e0524561afcfe2d5b9d79e825379c0d1c56a51ba77c18ec3158588776f42a`, equal to `contentHash(1)` and to the vector in [claim.md](claim.md). `window.claimPlace()` returned the same value.
* **Moving a place:** field errors, approval, a transfer by an approved buyer, and refusal of a wallet with no rights. A payment of 10,001 wei gave the treasury 200 and the seller 9,801. The first claimant stayed in `bound_key`.
* **P$T:** a balance error, a buy, a sell with both approvals as separate steps, an amount the pool cannot fill, and a send. Reported amounts came from the receipt's events and matched balance changes.
* **Third parties:** the pages driven through connected flows made no request outside their own origin and logged no console errors.

## Better Interface review

| Domain | Coverage |
|---|---|
| Accessibility | Checked: labels, names, tab order, visible focus, dialog focus return, live regions, reduced motion. Not verified: a screen reader. |
| Layout | Checked at 320, 390, 640, 960, 1280 and 1440 wide, and with text at 200% in a 640 px window. No sideways scroll. Not verified: native browser zoom and right-to-left. |
| Writing | Checked: verb-first buttons, one term per idea, errors that say what to do. |
| Typography | Checked: five sizes, three weights, hashes and addresses wrap. |
| Colors | Checked in both themes. Lowest computed text contrast is 4.81:1, on disabled buttons. Slippage menu text is 13.46:1 light and 13.64:1 dark. Lowest field border is 3.24:1. |
| UI | Checked: rest, busy, done, failed and disabled states. Hover and press were read from source only. |

Findings, all fixed and rechecked:

| Severity | Finding | Fix |
|---|---|---|
| High | A completed buy, sell or send left its amount in the form, so a second press would repeat it | `web/src/components/TradePanel.tsx:97` clears it. The move form clears too. |
| Medium | An unfillable quote showed the name `UnexpectedRevertBytes` | `web/src/errors.ts:40` reads the wrapped reason |
| Medium | A claimed place appeared twice in full on the page | `web/src/App.tsx:84` links to the first card |
| Medium | viem can follow an off-chain lookup to an outside server | `web/src/wallet.tsx:63` turns that off |
| Low | Tabular figures left wide gaps around commas | `web/src/styles.css:131` no longer asks for them |
| Low | The slippage menu's arrow touched its edge | `web/src/styles.css:365` |
| Low | The kite lay on its side, unlike the mark | `web/src/components/PlaceCard.tsx:6` |

## Choices made from the brief

* **DESIGN.md is in `docs/`.** The criteria ask for it at the repository root, but the allowed paths are `web/`, `dist/` and `docs/`, and a file outside them is rejected.
* **Injected wallets only.** The brief asks for an injected wallet and no third-party systems, so Coinbase Smart Wallet is left out. Phones get plain links that open the page in MetaMask, Coinbase Wallet or Phantom. Rabby is left out because no documented link was supplied.
* **No reads before connecting.** The brief sends all chain reads through the wallet, so there is no public RPC fallback.
* **Collection-wide operator approval has no control.** `setApprovalForAll` is for marketplaces. Approving one address for one place is on the page.
* **Tile pictures** exist for `aperiodic-01` to `aperiodic-04` only, drawn from published geometry. The project's own artwork was not supplied. The map is this site's drawing, not contract data.

## Contract and pool facts to know

* Only Place 1 can be claimed, by the one listed address, which is also the treasury. On 2026-12-23 it was unclaimed and that address held no Sepolia ETH, so it needs some for the network fee.
* The pool held no ETH in range on that date, so nobody can sell P$T until someone buys. The page explains this when a sale cannot be quoted.
* A transfer's payment split has no event. The page states the rule and previews it, and reports only the move from the receipt.

## Not tested

* A real wallet extension, a phone, the phone wallet links, or Firefox and Safari.
* A transaction on public Sepolia, and a replaced, cancelled or very slow one.
* The hosted IPFS or ENS address. `og:image` is a relative path until that address is known, and some services will not show a preview image until it is absolute.
