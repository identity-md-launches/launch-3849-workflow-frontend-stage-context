# PLACE claim site

A static page for the Personal Superposition Token contracts on Sepolia. It checks whether an address is listed, claims a place, shows the place's on-chain metadata and content hash, moves places, and trades P$T.

Vite, React and TypeScript, with wagmi and viem. The export in `../dist` needs no server and works from a gateway subpath.

## Configuration

There is one runtime configuration: `dist/imd-deployment.json`. It holds the addresses, chain, ABI paths and hashes, pool key, public RPC URLs and Uniswap addresses. `src/config.ts` loads it, loads each ABI it names, and stops the page if an ABI does not match its hash.

`npm run build` writes that file from these inputs:

| Input | Purpose |
|---|---|
| `deployment/handoff.json` | The attested deployment handoff, copied unchanged |
| `deployment/network.json` | The network block and `wallet_addEthereumChain` parameters, copied unchanged |
| `../docs/abi/*.json` | ABIs from the deployed source commit |
| `../data`, `../tools` | Allowlist, tree and generator, published beside the page |

The page has no RPC connection. Every chain read goes through the connected wallet, so nothing is read before one connects. The RPC URLs are only offered to a wallet that does not know Sepolia. There are no keys, project IDs, analytics, remote fonts or hosted APIs.

## Commands

Run these in `web/` with Node.js 22.18 or later.

```sh
npm ci
npm run build          # typecheck, bundle, copy data, write the manifest
npm run check:export   # every hash, identifier and limit in dist/
npm test               # amounts, eligibility, hashing, events, tithe, swap encoding, chain switching
npm run preview        # serve dist/
npm run dev            # needs one build first, for the deployment file and ABIs
```

The browser suite also needs Foundry's `anvil` and Playwright with Chromium, installed outside this repository. It forks Sepolia locally and broadcasts nothing publicly.

```sh
IMD_PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs npm run test:browser
```

Set `FORK_URL` to use another Sepolia RPC, and `SHOTS` to an existing directory to keep screenshots. The suite starts three forks at once, so a rate-limited RPC can make checks time out. If it does, run one `anvil --fork-url <rpc>` yourself and set `FORK_URL` to its address, so the forks share its cache. `node scripts/share-image.mjs` redraws `public/og.png` with the same Playwright setting.

Always rebuild after a change. The manifest records the SHA-256 of every exported file, so editing `dist/` by hand breaks it.

## The page's claim function

`window.claimPlace()` runs the same claim as the button. It resolves to the Keccak-256 of the JSON bytes the page displays, and rejects when the connected wallet is not eligible, declines, or the claim fails. The wallet still asks for confirmation.

## Documentation

* [Deployment receipt](../docs/deployment-receipt.md)
* [Design](../docs/DESIGN.md)
* [Validation and limitations](../docs/frontend-validation.md)
