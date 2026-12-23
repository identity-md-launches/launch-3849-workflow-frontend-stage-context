import { useCallback, useEffect, useState, type ReactNode } from "react";
import { formatUnits, getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import type { Deployment } from "./config.ts";
import { explain } from "./errors.ts";
import type { Stage } from "./tx.ts";
import { shortAddress, useSession } from "./wallet.tsx";

export const explorerLink = (d: Deployment, kind: "address" | "tx", value: string) => `${d.file.network.explorer}/${kind}/${value}`;

/** Trims a token amount for reading. The full value stays in the title attribute. */
export function formatAmount(value: bigint, decimals = 18, digits = 6): string {
  const text = formatUnits(value, decimals);
  const number = Number(text);
  if (value !== 0n && Math.abs(number) < 10 ** -digits) return `<${10 ** -digits >= 1e-6 ? (10 ** -digits).toFixed(digits) : 10 ** -digits}`;
  return number.toLocaleString("en-US", { maximumFractionDigits: Math.abs(number) >= 1000 ? 2 : digits });
}

export function Amount({ value, unit }: { value: bigint | undefined; unit: string }) {
  if (value === undefined) return <span className="quiet">Loading…</span>;
  return (
    <span className="number" title={`${formatUnits(value, 18)} ${unit}`}>
      {formatAmount(value)} {unit}
    </span>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => void navigator.clipboard.writeText(value).then(() => setCopied("yes"), () => setCopied("no"));
  return (
    <button type="button" className="button small" onClick={copy}>
      <span aria-live="polite">{copied === "yes" ? "Copied" : copied === "no" ? "Select and copy it" : label}</span>
    </button>
  );
}

export function AddressLink({ address, full }: { address: string; full?: boolean }) {
  const { deployment } = useSession();
  const value = getAddress(address);
  return (
    <a className="mono break" href={explorerLink(deployment, "address", value)} target="_blank" rel="noreferrer" title={value} aria-label={`${value} on Etherscan`}>
      {full ? value : shortAddress(value)}
    </a>
  );
}

type Progress = { kind: "idle" } | { kind: "busy"; stage: Stage; action: string } | { kind: "done"; text: ReactNode; hash: Hex } | { kind: "failed"; text: string; hash?: Hex };

/** One transaction at a time, with its own progress, for the control that starts it. */
export function useAction() {
  const [progress, setProgress] = useState<Progress>({ kind: "idle" });
  const run = useCallback(async <T,>(action: string, work: (onStage: (stage: Stage) => void) => Promise<{ text: ReactNode; hash: Hex; value: T }>): Promise<T> => {
    let hash: Hex | undefined;
    setProgress({ kind: "busy", stage: { step: "simulate" }, action });
    try {
      const result = await work((stage) => {
        if (stage.step === "confirm") hash = stage.hash;
        setProgress({ kind: "busy", stage, action });
      });
      setProgress({ kind: "done", text: result.text, hash: result.hash });
      return result.value;
    } catch (error) {
      setProgress({ kind: "failed", text: explain(error), ...(hash ? { hash } : {}) });
      throw error;
    }
  }, []);
  return { progress, run, busy: progress.kind === "busy", reset: useCallback(() => setProgress({ kind: "idle" }), []) };
}

/** Always rendered, so a screen reader hears each change. */
export function ActionStatus({ progress }: { progress: Progress }) {
  const { deployment } = useSession();
  const hash = progress.kind === "busy" ? (progress.stage.step === "confirm" ? progress.stage.hash : undefined) : progress.kind === "idle" ? undefined : progress.hash;
  const busyText = progress.kind === "busy" && { simulate: "Checking the transaction…", sign: "Confirm in your wallet.", confirm: `${progress.action}. Waiting for confirmation…` }[progress.stage.step];
  return (
    <div className={`status ${progress.kind}`} role="status">
      {progress.kind !== "idle" && (
        <>
          <p>{progress.kind === "busy" ? busyText : progress.text}</p>
          {hash && (
            <a href={explorerLink(deployment, "tx", hash)} target="_blank" rel="noreferrer">
              View transaction on Etherscan
            </a>
          )}
        </>
      )}
    </div>
  );
}

/** Shows the next step that is possible: connect, switch chain, or the action itself. */
export function ActionButton({ children, busy, busyLabel, disabled, type = "submit", onClick }: { children: ReactNode; busy: boolean; busyLabel: string; disabled?: boolean; type?: "submit" | "button"; onClick?: () => void }) {
  const session = useSession();
  if (session.phase === "disconnected" || session.phase === "connecting") {
    return (
      <button type="button" className="button primary" onClick={session.openWallet}>
        Connect wallet
      </button>
    );
  }
  if (session.phase === "wrong-chain") {
    return (
      <>
        <button type="button" className="button primary" onClick={session.requestSwitch} disabled={session.switching}>
          Switch to {session.deployment.chain.name}
        </button>
        {session.switchError && <p className="error">{session.switchError}</p>}
      </>
    );
  }
  return (
    <button type={type} className="button primary" onClick={onClick} disabled={busy || disabled}>
      {busy && <span className="spinner" aria-hidden="true" />}
      {busy ? busyLabel : children}
    </button>
  );
}

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string | undefined; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <div className="hint" id={`${id}-hint`}>
          {hint}
        </div>
      )}
      {error && (
        <p className="error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
export const describe = (id: string, error?: string) => ({ id, name: id, "aria-invalid": error ? true : undefined, "aria-describedby": `${id}-hint${error ? ` ${id}-error` : ""}` });

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <fieldset className="segments">
      <legend className="visually-hidden">{label}</legend>
      {options.map(([key, text]) => (
        <label key={key}>
          <input type="radio" name={label} checked={value === key} onChange={() => onChange(key)} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function parseAmount(text: string): bigint | undefined {
  const clean = text.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(clean) || !/\d/.test(clean) || (clean.split(".")[1]?.length ?? 0) > 18) return undefined;
  const value = parseUnits(clean, 18);
  return value < 2n ** 127n ? value : undefined;
}
export const parseAddress = (text: string): Address | undefined => (isAddress(text.trim(), { strict: true }) ? getAddress(text.trim()) : undefined);
export const parsePlace = (text: string): bigint | undefined => (/^\d{1,4}$/.test(text.trim()) && +text >= 1 && +text <= 3000 ? BigInt(text.trim()) : undefined);

/** Moves focus to the first field that failed. */
export function focusInvalid(form: HTMLFormElement) {
  requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
}
