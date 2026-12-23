import { useState, type FormEvent } from "react";
import { isAddressEqual, parseEventLogs, zeroAddress, type Address, type TransactionReceipt } from "viem";
import { parseAmount } from "../amount.ts";
import { usePlaceRights, useRefresh } from "../data.ts";
import { explain, PlainError } from "../errors.ts";
import { splitPayment } from "../place.ts";
import { send } from "../tx.ts";
import { ActionButton, ActionStatus, AddressLink, Amount, describe, Field, focusInvalid, parseAddress, parsePlace, Segments, useAction } from "../ui.tsx";
import { shortAddress, useSession } from "../wallet.tsx";

/** The collection's Transfer or Approval event for one place in a receipt. */
function placeEvent(receipt: TransactionReceipt, contract: { address: Address; abi: readonly unknown[] }, eventName: "Transfer" | "Approval", tokenId: bigint) {
  const logs = parseEventLogs({ abi: contract.abi as never, eventName: eventName as never, logs: receipt.logs }) as unknown as { address: Address; args: Record<string, unknown> }[];
  const log = logs.find((l) => isAddressEqual(l.address, contract.address) && l.args.tokenId === tokenId);
  if (!log) throw new PlainError(`The transaction confirmed, but its receipt has no ${eventName} event for Place ${tokenId}.`);
  return log.args;
}

export function MovePanel({ place, onPlace }: { place: string; onPlace: (value: string) => void }) {
  const session = useSession();
  const { deployment } = session;
  const [mode, setMode] = useState<"send" | "approve">("send");
  const [to, setTo] = useState("");
  const [payment, setPayment] = useState("");
  const [errors, setErrors] = useState<{ place?: string; to?: string; payment?: string }>({});
  const { progress, run, busy, reset } = useAction();
  const refresh = useRefresh();
  const tokenId = parsePlace(place);
  const rights = usePlaceRights(tokenId);
  const value = payment.trim() ? parseAmount(payment) : 0n;
  const split = splitPayment(value ?? 0n);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (session.phase !== "ready") return;
    const recipient = parseAddress(to);
    const found: typeof errors = {};
    if (tokenId === undefined) found.place = "Enter a place number from 1 to 3000.";
    else if (rights.data && !rights.data.claimed) found.place = "This place is unclaimed, so it cannot be moved yet.";
    else if (rights.data && !(mode === "send" ? rights.data.canMove : rights.data.canManage))
      found.place = mode === "send" ? "Connect the owner, or an address the owner approved, to send this place." : "Connect the owner to approve an address for this place.";
    if (!recipient || recipient === zeroAddress) found.to = "This is not a valid address. Copy it again in full, starting with 0x.";
    if (mode === "send" && value === undefined) found.payment = "Leave this empty, or enter an amount of ETH, such as 0.01, without thousands separators.";
    setErrors(found);
    if (Object.keys(found).length || tokenId === undefined || !recipient || !rights.data) {
      focusInvalid(event.currentTarget);
      return;
    }
    const { place: contract } = deployment;
    const { owner } = rights.data;
    await run(mode === "send" ? `Sending Place ${tokenId}` : `Approving for Place ${tokenId}`, async (onStage) => {
      if (mode === "approve") {
        const receipt = await send(session.clients, { ...contract, functionName: "approve", args: [recipient, tokenId] }, onStage);
        const args = placeEvent(receipt, contract, "Approval", tokenId);
        return { text: `${shortAddress(String(args.approved))} can now move Place ${tokenId}.`, hash: receipt.transactionHash, value: undefined };
      }
      const receipt = await send(session.clients, { ...contract, functionName: "safeTransferFrom", args: [owner, recipient, tokenId], value: value! }, onStage);
      const args = placeEvent(receipt, contract, "Transfer", tokenId);
      return { text: `Place ${tokenId} moved from ${shortAddress(String(args.from))} to ${shortAddress(String(args.to))}.`, hash: receipt.transactionHash, value: undefined };
    }).then(
      () => {
        setTo("");
        setPayment("");
      },
      () => undefined,
    );
    void refresh();
  };

  return (
    <form className="panel" noValidate onSubmit={(event) => void submit(event)}>
      <Segments
        label="Move action"
        value={mode}
        options={[["send", "Send"], ["approve", "Approve"]] as const}
        onChange={(next) => {
          setMode(next);
          setErrors({});
          reset();
        }}
      />
      <Field
        id="move-place"
        label="Place number"
        error={errors.place}
        hint={
          rights.error ? (
            explain(rights.error)
          ) : rights.data ? (
            rights.data.claimed ? (
              <>
                Owner <AddressLink address={rights.data.owner} />
                {rights.data.approved !== zeroAddress && (
                  <>
                    , approved <AddressLink address={rights.data.approved} />
                  </>
                )}
              </>
            ) : (
              "Unclaimed, held by the contract."
            )
          ) : (
            "From 1 to 3000."
          )
        }
      >
        <input {...describe("move-place", errors.place)} inputMode="numeric" autoComplete="off" value={place} onChange={(e) => onPlace(e.target.value)} />
      </Field>
      <Field
        id="move-to"
        label={mode === "send" ? "Send to" : "Address to approve"}
        error={errors.to}
        hint={mode === "send" ? "Check it carefully. A transfer cannot be undone." : "It can move this place once, and pay you in the same transaction."}
      >
        <input {...describe("move-to", errors.to)} className="mono" autoComplete="off" spellCheck={false} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      {mode === "send" && (
        <Field
          id="move-payment"
          label="Payment to the owner in ETH (optional)"
          error={errors.payment}
          hint={
            value ? (
              <>
                <Amount value={split.toOwner} unit="ETH" /> to the owner, <Amount value={split.tithe} unit="ETH" /> tithe to the treasury.
              </>
            ) : (
              "The contract sends 2% of any payment to the treasury and the rest to the owner."
            )
          }
        >
          <input {...describe("move-payment", errors.payment)} inputMode="decimal" autoComplete="off" placeholder="0.01" value={payment} onChange={(e) => setPayment(e.target.value)} />
        </Field>
      )}
      <ActionButton busy={busy} busyLabel={mode === "send" ? "Sending…" : "Approving…"} disabled={tokenId !== undefined && !rights.data}>
        {mode === "send" ? "Send place" : "Approve address"}
      </ActionButton>
      <ActionStatus progress={progress} />
    </form>
  );
}
