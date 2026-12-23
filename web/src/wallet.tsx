import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPublicClient, createWalletClient, custom, getAddress, type Address, type EIP1193Provider, type PublicClient } from "viem";
import { useConnect, useConnection, useConnectors, useDisconnect } from "wagmi";
import type { Deployment } from "./config.ts";
import { explain } from "./errors.ts";
import { switchChain } from "./network.ts";
import { hasInjected, isMobileBrowser, OPEN_IN } from "./open-in.ts";
import type { Clients } from "./tx.ts";
import { CopyButton, explorerLink } from "./ui.tsx";
import { WALLET_ICONS } from "./wallet-icons.ts";

export type Session = {
  deployment: Deployment;
  openWallet: () => void;
  switchError: string | undefined;
  switching: boolean;
  requestSwitch: () => void;
} & ({ phase: "disconnected" | "connecting" } | { phase: "wrong-chain"; account: Address } | { phase: "ready"; account: Address; clients: Clients });

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession needs WalletProvider");
  return session;
}

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export function WalletProvider({ deployment, children }: { deployment: Deployment; children: ReactNode }) {
  const { address, chainId, connector, status } = useConnection();
  const [provider, setProvider] = useState<EIP1193Provider>();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string>();
  const { chain, file } = deployment;

  useEffect(() => {
    let current = true;
    setProvider(undefined);
    setSwitchError(undefined);
    if (address && typeof connector?.getProvider === "function") {
      void connector.getProvider().then((p) => current && setProvider(p as EIP1193Provider));
    }
    return () => {
      current = false;
    };
  }, [address, connector, chainId]);

  const session = useMemo<Session>(() => {
    const requestSwitch = async () => {
      if (!provider) return;
      setSwitching(true);
      setSwitchError(undefined);
      await switchChain(provider, file.walletAddChain).catch((error: unknown) => setSwitchError(explain(error)));
      setSwitching(false);
    };
    const base = { deployment, openWallet: () => setOpen(true), switchError, switching, requestSwitch: () => void requestSwitch() };
    if (!address) return { ...base, phase: status === "connecting" || status === "reconnecting" ? "connecting" : "disconnected" };
    if (!provider) return { ...base, phase: "connecting" };
    if (chainId !== chain.id) return { ...base, phase: "wrong-chain", account: address };
    const transport = custom(provider);
    const pub = createPublicClient({ chain, transport, pollingInterval: 2_000, ccipRead: false }) as PublicClient;
    return { ...base, phase: "ready", account: address, clients: { pub, wallet: createWalletClient({ chain, transport }), account: address } };
  }, [address, chain, chainId, deployment, file, provider, status, switchError, switching]);

  return (
    <SessionContext.Provider value={session}>
      {children}
      <WalletDialog open={open} onClose={() => setOpen(false)} />
    </SessionContext.Provider>
  );
}

/** The header's one wallet control: connect, switch chain, or show who is connected. */
export function WalletButton() {
  const session = useSession();
  if (session.phase === "wrong-chain") {
    return (
      <button className="button" disabled={session.switching} onClick={session.requestSwitch}>
        Switch to {session.deployment.chain.name}
      </button>
    );
  }
  if (session.phase === "ready") {
    return (
      <button className="button" onClick={session.openWallet} aria-label={`Wallet ${shortAddress(getAddress(session.account))}`}>
        <span className="mono">{shortAddress(getAddress(session.account))}</span>
      </button>
    );
  }
  return (
    <button className="button" onClick={session.openWallet}>
      Connect
    </button>
  );
}

function WalletDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { deployment } = useSession();
  const { address } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);

  return (
    <dialog ref={ref} className="sheet" aria-labelledby="wallet-title" onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 id="wallet-title">{address ? "Connected wallet" : "Connect a wallet"}</h2>
          <button className="close" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M3 3l10 10M13 3L3 13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {address ? (
          <>
            <p className="mono break">{getAddress(address)}</p>
            <div className="row">
              <CopyButton value={getAddress(address)} label="Copy address" />
              <a href={explorerLink(deployment, "address", address)} target="_blank" rel="noreferrer">
                View wallet on Etherscan
              </a>
            </div>
            <button
              className="button wide"
              onClick={() => {
                disconnect();
                onClose();
              }}
            >
              Disconnect
            </button>
          </>
        ) : (
          open && <WalletList onConnected={onClose} />
        )}
      </div>
    </dialog>
  );
}

function WalletList({ onConnected }: { onConnected: () => void }) {
  const connectors = useConnectors();
  const { mutate: connect, isPending, variables, error } = useConnect({ mutation: { onSuccess: onConnected } });
  const named = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  // The generic connector is only for a browser whose wallet does not announce itself.
  const listed = named.length ? named : connectors.filter((c) => c.id === "injected" && hasInjected());
  const openIn = !listed.length && isMobileBrowser();
  return (
    <>
      <ul className="wallets">
        {listed.map((connector) => (
          <li key={connector.uid}>
            <button className="wallet" disabled={isPending} onClick={() => connect({ connector })}>
              {connector.icon ? <img src={connector.icon} width={28} height={28} alt="" /> : <GenericWalletIcon />}
              {connector.id === "injected" ? "Browser wallet" : connector.name}
              {isPending && variables?.connector === connector && <span className="quiet">Opening…</span>}
            </button>
          </li>
        ))}
        {openIn &&
          OPEN_IN.map((wallet) => (
            <li key={wallet.id}>
              <a className="wallet" href={wallet.href(location.href)}>
                <img src={`data:image/svg+xml,${encodeURIComponent(WALLET_ICONS[wallet.id] ?? "")}`} width={28} height={28} alt="" />
                Open in {wallet.name}
              </a>
            </li>
          ))}
      </ul>
      {!listed.length && !openIn && <p>No wallet was found in this browser. Install a wallet extension, such as MetaMask or Rabby, then reload this page.</p>}
      <p className="error" role="status">
        {error ? explain(error) : ""}
      </p>
    </>
  );
}

function GenericWalletIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="7" width="20" height="15" rx="3" />
      <path d="M17 14.5h7" />
    </svg>
  );
}
