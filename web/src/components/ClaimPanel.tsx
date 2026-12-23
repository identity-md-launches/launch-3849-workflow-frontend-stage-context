import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Hex } from "viem";
import { ALLOWLIST_FILE } from "../config.ts";
import { useBalances, useCollection, usePlace, usePublished, useRefresh } from "../data.ts";
import { explain, PlainError } from "../errors.ts";
import { claimPlace } from "../place.ts";
import { ActionButton, ActionStatus, useAction } from "../ui.tsx";
import { useSession } from "../wallet.tsx";
import { PlaceCard } from "./PlaceCard.tsx";

declare global {
  interface Window {
    /** Runs the page's claim and resolves to the Keccak-256 content hash of the JSON it displays. */
    claimPlace?: () => Promise<Hex>;
  }
}

export function ClaimPanel() {
  const session = useSession();
  const { deployment } = session;
  const clients = session.phase === "ready" ? session.clients : undefined;
  const collection = useCollection();
  const listed = usePublished().data?.allowlist.length;
  const balances = useBalances();
  const queries = useQueryClient();
  const refresh = useRefresh();
  const { progress, run, busy } = useAction();
  const [justClaimed, setJustClaimed] = useState<bigint>();
  const eligibility = collection.data?.eligibility;
  const claimedId = justClaimed ?? (eligibility?.status === "claimed" ? eligibility.tokenId : undefined);
  const claimed = usePlace(claimedId);

  const claim = useCallback(async (): Promise<Hex> => {
    if (!clients || eligibility?.status !== "eligible") throw new PlainError("Connect an eligible wallet on Sepolia first.");
    return run("Claiming your place", async (onStage) => {
      let result = { text: "" as ReactNode, hash: "0x" as Hex };
      const value = await claimPlace(clients, deployment.place, eligibility.proof, onStage, (record, hash) => {
        queries.setQueryData(["live", "place", String(record.tokenId)], record);
        setJustClaimed(record.tokenId);
        result = { text: `Claim confirmed for ${record.metadata.name}.`, hash };
      });
      return { ...result, value };
    }).finally(() => void refresh());
  }, [clients, deployment, eligibility, queries, refresh, run]);

  useEffect(() => {
    window.claimPlace = claim;
    return () => {
      delete window.claimPlace;
    };
  }, [claim]);

  const [title, detail] = ((): [string, ReactNode] => {
    if (claimedId !== undefined) return [`You claimed Place ${claimedId}`, "Each address can claim once, even after its place moves on."];
    if (session.phase === "disconnected") return ["Are you on the list?", `${listed === undefined ? "" : `The list has ${listed} ${listed === 1 ? "address" : "addresses"}. `}Connect a wallet to check yours. Nothing is sent until you confirm it.`];
    if (session.phase === "connecting") return ["Connecting…", "Waiting for your wallet."];
    if (session.phase === "wrong-chain") return [`Your wallet is on another network`, `Places live on ${deployment.chain.name}. Switch to check your address.`];
    if (collection.error) return ["Unable to check your address", explain(collection.error)];
    if (!eligibility) return ["Checking your address…", "Building your proof and comparing it with the contract."];
    switch (eligibility.status) {
      case "eligible":
        return ["You are eligible", `You get the lowest unclaimed place, now Place ${eligibility.nextPlace}. You pay only the network fee, and each address can claim once.`];
      case "not-listed":
        return [
          "This address is not listed",
          <>
            Only addresses on the <a href={ALLOWLIST_FILE}>published allowlist</a> can claim. If you hold a listed address, switch to it in your wallet.
          </>,
        ];
      case "sold-out":
        return ["Every place is claimed", "All 3,000 places have been claimed."];
      case "root-mismatch":
        return ["Claiming is off", "The published allowlist does not match the contract’s Merkle root, so this page cannot build a valid proof."];
      default:
        return ["", ""];
    }
  })();

  const showButton = claimedId === undefined && (session.phase !== "ready" || eligibility?.status === "eligible");
  return (
    <div className="claim">
      <div role="status" className="claim-state">
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      {showButton && (
        <ActionButton type="button" busy={busy} busyLabel="Claiming…" onClick={() => void claim().catch(() => undefined)}>
          Claim Place {eligibility?.status === "eligible" ? eligibility.nextPlace : ""}
        </ActionButton>
      )}
      {session.phase === "ready" && collection.error && (
        <button className="button" onClick={() => void refresh()}>
          Check again
        </button>
      )}
      {eligibility?.status === "eligible" && !busy && balances.data?.eth === 0n && (
        <p className="note">
          This wallet has no Sepolia ETH for the network fee. Get some from a{" "}
          <a href={deployment.file.network.faucets[0]} target="_blank" rel="noreferrer">
            Sepolia faucet
          </a>
          .
        </p>
      )}
      <ActionStatus progress={progress} />
      {claimedId !== undefined &&
        (claimed.data ? <PlaceCard record={claimed.data} contract={deployment.place.address} /> : <p>{claimed.error ? explain(claimed.error) : "Reading your place from the contract…"}</p>)}
    </div>
  );
}
