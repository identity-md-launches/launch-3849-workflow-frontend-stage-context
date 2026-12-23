import { useState } from "react";
import { ALLOWLIST_FILE, TREE_FILE } from "./config.ts";
import { ClaimPanel } from "./components/ClaimPanel.tsx";
import { MovePanel } from "./components/MovePanel.tsx";
import { PlaceCard } from "./components/PlaceCard.tsx";
import { PlaceMap } from "./components/PlaceMap.tsx";
import { TradePanel } from "./components/TradePanel.tsx";
import { useCollection, usePlace, usePublished } from "./data.ts";
import { explain } from "./errors.ts";
import { AddressLink, describe, Field, parsePlace } from "./ui.tsx";
import { useSession, WalletButton } from "./wallet.tsx";

const GENERATOR_FILES = [
  ["tools/generate-tree.mjs", "Generator script"],
  ["tools/tree.mjs", "Tree module"],
  ["tools/vendor/noble-hashes/sha3.js", "Keccak, sha3.js"],
  ["tools/vendor/noble-hashes/_u64.js", "Keccak, _u64.js"],
  ["tools/vendor/noble-hashes/utils.js", "Keccak, utils.js"],
  ["tools/vendor/noble-hashes/package.json", "Keccak, package.json"],
  ["tools/vendor/noble-hashes/LICENSE", "Keccak licence"],
] as const;

export function App() {
  const session = useSession();
  const { deployment } = session;
  const { file, place, token, chain } = deployment;
  const collection = useCollection();
  const published = usePublished();
  const [lookup, setLookup] = useState("1");
  const [move, setMove] = useState("1");
  const tokenId = parsePlace(lookup);
  const shown = usePlace(tokenId);
  const state = collection.data;
  const account = "account" in session ? session.account : "none";
  const lookupError = lookup.trim() && tokenId === undefined ? "Enter a place number from 1 to 3000." : undefined;

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header>
        <a className="brand" href="#main">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M12 23 L2.6 10.1 L12 7 L21.4 10.1 Z" fill="currentColor" />
          </svg>
          P$T places
        </a>
        <nav aria-label="Page">
          <a href="#places">Places</a>
          <a href="#trade">Trade</a>
          <a href="#contract">Contract</a>
        </nav>
        <WalletButton />
      </header>
      <main id="main" tabIndex={-1}>
        <section className="hero" id="claim" aria-label="Claim">
          <div className="hero-text">
            <h1>Claim your place</h1>
            <p className="lead">The Personal Superposition Token collection gives each listed address one of 3,000 places on {chain.name}.</p>
            <ClaimPanel key={account} />
          </div>
          <PlaceMap
            claimed={state?.claimedCount}
            next={state && state.claimedCount < 3000 ? state.claimedCount + 1 : undefined}
            selected={Number(tokenId ?? 0)}
            onSelect={(n) => {
              setLookup(String(n));
              document.getElementById("places")?.scrollIntoView();
            }}
          />
        </section>

        <section className="split" id="places" aria-labelledby="places-title">
          <div>
            <h2 id="places-title">Look up a place</h2>
            <Field id="lookup" label="Place number" hint="From 1 to 3000." error={lookupError}>
              <input {...describe("lookup", lookupError)} inputMode="numeric" autoComplete="off" value={lookup} onChange={(e) => setLookup(e.target.value)} />
            </Field>
            {session.phase !== "ready" ? (
              <p className="empty">Connect a wallet on {chain.name} to read this place. The page reads the chain only through your wallet.</p>
            ) : state?.eligibility.status === "claimed" && state.eligibility.tokenId === tokenId ? (
              <p className="empty">
                You claimed this place. <a href="#claim">See its metadata and content hash</a>.
              </p>
            ) : shown.data ? (
              <PlaceCard record={shown.data} contract={place.address} />
            ) : (
              tokenId !== undefined && <p className="empty">{shown.error ? explain(shown.error) : "Reading the contract…"}</p>
            )}
          </div>
          <div>
            <h2>Move a place</h2>
            <MovePanel key={account} place={move} onPlace={setMove} />
          </div>
        </section>

        <section className="split" id="trade" aria-labelledby="trade-title">
          <div>
            <h2 id="trade-title">Trade P$T</h2>
            <p>P$T is a separate token with a Uniswap v4 pool against ETH. Holding it gives no claim to a place.</p>
            <p>These are test network tokens, so no dollar value is shown.</p>
          </div>
          <TradePanel key={account} />
        </section>

        <section className="split" id="contract" aria-labelledby="contract-title">
          <div>
            <h2 id="contract-title">Check the contract</h2>
            <dl className="facts">
              <dt>Places contract</dt>
              <dd>
                <AddressLink address={place.address} full />
              </dd>
              <dt>P$T token</dt>
              <dd>
                <AddressLink address={token.address} full />
              </dd>
              <dt>Treasury</dt>
              <dd>{state ? <AddressLink address={state.treasury} full /> : <span className="quiet">Connect to read</span>}</dd>
              <dt>Root in the contract</dt>
              <dd>{state ? <span className="mono break">{state.merkleRoot}</span> : <span className="quiet">Connect to read</span>}</dd>
              <dt>Published root</dt>
              <dd>
                <span className="mono break">{published.data?.root ?? "Loading…"}</span>
                {state && <span className={state.merkleRoot === published.data?.root ? "verdict good" : "verdict bad"}>{state.merkleRoot === published.data?.root ? "Equals the contract’s root" : "Does not equal the contract’s root"}</span>}
              </dd>
            </dl>
          </div>
          <div>
            <h2>Rebuild the list</h2>
            <p>
              The allowlist has {published.data ? `${published.data.allowlist.length} ${published.data.allowlist.length === 1 ? "address" : "addresses"}` : "its addresses"} and is fixed for ever. Places beyond that number stay with the contract.
            </p>
            <ul className="files">
              <li>
                <a href={ALLOWLIST_FILE}>Allowlist</a>
              </li>
              <li>
                <a href={TREE_FILE}>Root and proofs</a>
              </li>
              {GENERATOR_FILES.map(([path, name]) => (
                <li key={path}>
                  <a href={path}>{name}</a>
                </li>
              ))}
            </ul>
            <p>Keep the script’s folders as they are, then run this with Node.js. It needs no network.</p>
            <pre>node tools/generate-tree.mjs data/allowlist.json</pre>
          </div>
        </section>
      </main>
      <footer>
        <p>
          Source commit <span className="mono break">{file.sourceCommit}</span>
        </p>
      </footer>
    </>
  );
}
