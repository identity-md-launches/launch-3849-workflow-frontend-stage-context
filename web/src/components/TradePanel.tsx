import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { formatUnits, isAddressEqual, parseEventLogs, zeroAddress, type Abi, type Address, type TransactionReceipt } from "viem";
import { parseAmount } from "../amount.ts";
import { permit2Abi, quoterAbi, routerAbi } from "../config.ts";
import { useBalances, usePool, useRefresh } from "../data.ts";
import { explain, PlainError } from "../errors.ts";
import { encodeSwap, minimumOut, priceImpact, spotPrice, swapOutcome } from "../swap.ts";
import { send } from "../tx.ts";
import { ActionButton, ActionStatus, Amount, describe, Field, focusInvalid, formatAmount, parseAddress, Segments, useAction } from "../ui.tsx";
import { shortAddress, useSession } from "../wallet.tsx";

type Mode = "buy" | "sell" | "send";
const APPROVAL_SECONDS = 86_400n;
const DEADLINE_SECONDS = 1_200n;

function useDebounced<T>(value: T, delay = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

function eventArgs(receipt: TransactionReceipt, address: Address, abi: Abi, eventName: string, message: string) {
  const logs = parseEventLogs({ abi, eventName, logs: receipt.logs }) as unknown as { address: Address; args: Record<string, unknown> }[];
  const log = logs.find((l) => isAddressEqual(l.address, address));
  if (!log) throw new PlainError(message);
  return log.args;
}

export function TradePanel() {
  const session = useSession();
  const { deployment } = session;
  const { poolKey, network } = deployment.file;
  const { universalRouter, quoter, permit2, poolManager, extendedSwapParams } = network.uniswapV4;
  const [mode, setMode] = useState<Mode>("buy");
  const [text, setText] = useState("");
  const [to, setTo] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [errors, setErrors] = useState<{ amount?: string; to?: string }>({});
  const { progress, run, busy, reset } = useAction();
  const balances = useBalances();
  const pool = usePool();
  const refresh = useRefresh();

  const swapping = mode !== "send";
  // Native ETH sorts first in this pool, but the order is read from the key rather than assumed.
  const ethIsZero = poolKey.currency0 === zeroAddress;
  const zeroForOne = (mode === "buy") === ethIsZero;
  const unitIn = mode === "buy" ? "ETH" : "P$T";
  const unitOut = mode === "buy" ? "P$T" : "ETH";
  const amount = parseAmount(text);
  const settled = useDebounced(amount);
  const ready = session.phase === "ready" ? session : undefined;

  const quote = useQuery({
    queryKey: ["live", "quote", zeroForOne, String(settled)],
    enabled: !!ready && !!pool.data && swapping && !!settled,
    refetchInterval: 15_000,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { result } = await ready!.clients.pub.simulateContract({
        address: quoter,
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey, zeroForOne, exactAmount: settled!, hookData: "0x" }],
        account: ready!.account,
      });
      return { amountIn: settled!, zeroForOne, amountOut: result[0] };
    },
  });
  const quoted = quote.data && quote.data.amountIn === amount && quote.data.zeroForOne === zeroForOne && !quote.error ? quote.data.amountOut : undefined;
  const atLeast = quoted === undefined ? undefined : minimumOut(quoted, slippage);
  const impact = quoted !== undefined && amount && pool.data ? priceImpact(zeroForOne, amount, quoted, pool.data.sqrtPriceX96, poolKey.fee) : undefined;

  const allowances = pool.data;
  const needsToken = mode === "sell" && !!amount && !!allowances && allowances.toPermit2 < amount;
  const needsRouter = mode === "sell" && !!amount && !!allowances && (allowances.routerAmount < amount || allowances.routerExpires <= allowances.now + DEADLINE_SECONDS);
  const step = needsToken ? "token" : needsRouter ? "router" : "swap";
  const balance = mode === "buy" ? balances.data?.eth : balances.data?.token;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready) return;
    const recipient = parseAddress(to);
    const found: typeof errors = {};
    if (!amount) found.amount = `Enter an amount of ${unitIn}, such as ${mode === "buy" ? "0.01" : "1000"}, without thousands separators.`;
    else if (balance !== undefined && amount > balance) found.amount = `This is more than your balance. Enter ${formatUnits(balance, 18)} ${unitIn} or less.`;
    if (mode === "send" && (!recipient || recipient === zeroAddress)) found.to = "This is not a valid address. Copy it again in full, starting with 0x.";
    setErrors(found);
    if (Object.keys(found).length || !amount) return focusInvalid(event.currentTarget);

    const { clients, account } = ready;
    const { token } = deployment;
    // An empty amount after success, so a second press cannot repeat the transaction.
    const clear = () => setText("");
    if (mode === "send") {
      await run("Sending P$T", async (onStage) => {
        const receipt = await send(clients, { ...token, functionName: "transfer", args: [recipient!, amount] }, onStage);
        const args = eventArgs(receipt, token.address, token.abi, "Transfer", "The transaction confirmed, but its receipt shows no P$T transfer.");
        return { text: `Sent ${formatAmount(args.value as bigint)} P$T to ${shortAddress(String(args.to))}.`, hash: receipt.transactionHash, value: undefined };
      }).then(clear, () => undefined);
    } else if (step === "token") {
      await run("Approving P$T", async (onStage) => {
        const receipt = await send(clients, { ...token, functionName: "approve", args: [permit2, amount] }, onStage);
        const args = eventArgs(receipt, token.address, token.abi, "Approval", "The transaction confirmed, but its receipt shows no approval.");
        return { text: `Permit2 can use ${formatAmount(args.value as bigint)} P$T. Next, allow the router.`, hash: receipt.transactionHash, value: undefined };
      }).catch(() => undefined);
    } else if (step === "router") {
      await run("Allowing the router", async (onStage) => {
        const { timestamp } = await clients.pub.getBlock();
        const call = { address: permit2, abi: permit2Abi as Abi, functionName: "approve", args: [token.address, universalRouter, amount, Number(timestamp + APPROVAL_SECONDS)] };
        const receipt = await send(clients, call, onStage);
        const args = eventArgs(receipt, permit2, permit2Abi as Abi, "Approval", "The transaction confirmed, but its receipt shows no router approval.");
        return { text: `The router can use ${formatAmount(args.amount as bigint)} P$T for one day. Now sell.`, hash: receipt.transactionHash, value: undefined };
      }).catch(() => undefined);
    } else {
      if (atLeast === undefined) return;
      await run(mode === "buy" ? "Buying P$T" : "Selling P$T", async (onStage) => {
        const { timestamp } = await clients.pub.getBlock();
        const { commands, inputs } = encodeSwap({ poolKey, zeroForOne, amountIn: amount, minimumOut: atLeast, extended: extendedSwapParams });
        const receipt = await send(
          { ...clients, account },
          { address: universalRouter, abi: routerAbi as Abi, functionName: "execute", args: [commands, inputs, timestamp + DEADLINE_SECONDS], value: mode === "buy" ? amount : 0n },
          onStage,
        );
        const { paid, received } = swapOutcome(receipt, poolManager, poolKey, zeroForOne);
        return { text: `Paid ${formatAmount(paid)} ${unitIn} and received ${formatAmount(received)} ${unitOut}.`, hash: receipt.transactionHash, value: undefined };
      }).then(clear, () => undefined);
    }
    await refresh();
  };

  const label = mode === "send" ? "Send P$T" : mode === "buy" ? "Buy P$T" : step === "token" ? "Approve P$T for Permit2" : step === "router" ? "Allow the router" : "Sell P$T";
  const waitingForQuote = swapping && step === "swap" && !!amount && atLeast === undefined;
  return (
    <form className="panel" noValidate onSubmit={(event) => void submit(event)}>
      <Segments
        label="Trade action"
        value={mode}
        options={[["buy", "Buy"], ["sell", "Sell"], ["send", "Send"]] as const}
        onChange={(next) => {
          setMode(next);
          setText("");
          setErrors({});
          reset();
        }}
      />
      <Field
        id="trade-amount"
        label={mode === "buy" ? "ETH to spend" : mode === "sell" ? "P$T to sell" : "P$T to send"}
        error={errors.amount}
        hint={ready ? <>Balance <Amount value={balance} unit={unitIn} /></> : "Your balance shows once a wallet is connected."}
      >
        <input {...describe("trade-amount", errors.amount)} inputMode="decimal" autoComplete="off" placeholder={mode === "buy" ? "0.01" : "1000"} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {mode === "send" ? (
        <Field id="trade-to" label="Send to" error={errors.to} hint="Check it carefully. A transfer cannot be undone.">
          <input {...describe("trade-to", errors.to)} className="mono" autoComplete="off" spellCheck={false} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      ) : (
        <>
          <Field id="trade-slippage" label="Slippage limit" hint="The swap reverts if the price moves further than this.">
            <select {...describe("trade-slippage")} value={slippage} onChange={(e) => setSlippage(Number(e.target.value))}>
              <option value={50}>0.5%</option>
              <option value={100}>1%</option>
              <option value={300}>3%</option>
            </select>
          </Field>
          <dl className="facts" aria-live="polite">
            <dt>You receive about</dt>
            <dd className="number">{quoted !== undefined ? `${formatAmount(quoted)} ${unitOut}` : amount && ready && !quote.error && !pool.error ? "Getting a quote…" : "–"}</dd>
            <dt>At least</dt>
            <dd className="number">{atLeast !== undefined ? `${formatAmount(atLeast)} ${unitOut}` : "–"}</dd>
            <dt>Pool price</dt>
            <dd className="number">{pool.data ? `1 ETH = ${(ethIsZero ? spotPrice(pool.data.sqrtPriceX96) : 1 / spotPrice(pool.data.sqrtPriceX96)).toLocaleString("en-US", { maximumFractionDigits: 0 })} P$T` : "–"}</dd>
            <dt>Price impact</dt>
            <dd className="number">{impact !== undefined ? `${(impact * 100).toFixed(2)}%${impact > 0.05 ? " (high)" : ""}` : "–"}</dd>
            <dt>Pool fee</dt>
            <dd className="number">{poolKey.fee / 10_000}%</dd>
          </dl>
        </>
      )}
      {(pool.error || (quote.error && amount && swapping)) && <p className="error">{explain(pool.error ?? quote.error)}</p>}
      {mode === "sell" && step !== "swap" && <p className="note">{step === "token" ? "Step 1 of 3. Permit2 may take up to this amount of P$T." : "Step 2 of 3. The Uniswap router may use this amount for one day."}</p>}
      <ActionButton busy={busy} busyLabel="Waiting…" disabled={waitingForQuote || (swapping && !pool.data)}>
        {label}
      </ActionButton>
      <ActionStatus progress={progress} />
    </form>
  );
}
