/** Uniswap v4 swap encoding and reading. No user interface here, so all of it runs in the tests. */
import { encodeAbiParameters, isAddressEqual, keccak256, parseEventLogs, type Address, type Hex, type TransactionReceipt } from "viem";
import { poolManagerAbi, type PoolKey } from "./config.ts";
import { PlainError } from "./errors.ts";

const poolKeyType = {
  type: "tuple",
  components: [
    { name: "currency0", type: "address" },
    { name: "currency1", type: "address" },
    { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" },
    { name: "hooks", type: "address" },
  ],
} as const;

export const poolId = (key: PoolKey): Hex => keccak256(encodeAbiParameters([poolKeyType], [key]));

const V4_SWAP = "0x10";
/** SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL. */
const ACTIONS = "0x060c0f";

export function encodeSwap(input: {
  poolKey: PoolKey;
  zeroForOne: boolean;
  amountIn: bigint;
  minimumOut: bigint;
  extended?: boolean | undefined;
}): { commands: Hex; inputs: [Hex] } {
  const { poolKey, zeroForOne, amountIn, minimumOut } = input;
  const head = [{ ...poolKeyType, name: "poolKey" }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }] as const;
  const swap = input.extended
    ? encodeAbiParameters(
        [{ type: "tuple", components: [...head, { name: "minHopPriceX36", type: "uint256" }, { name: "hookData", type: "bytes" }] }],
        [{ poolKey, zeroForOne, amountIn, amountOutMinimum: minimumOut, minHopPriceX36: 0n, hookData: "0x" }],
      )
    : encodeAbiParameters(
        [{ type: "tuple", components: [...head, { name: "hookData", type: "bytes" }] }],
        [{ poolKey, zeroForOne, amountIn, amountOutMinimum: minimumOut, hookData: "0x" }],
      );
  const [currencyIn, currencyOut] = zeroForOne ? [poolKey.currency0, poolKey.currency1] : [poolKey.currency1, poolKey.currency0];
  const amount = (currency: Address, value: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [currency, value]);
  const params = [swap, amount(currencyIn, amountIn), amount(currencyOut, minimumOut)];
  return { commands: V4_SWAP, inputs: [encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [ACTIONS, params])] };
}

export const minimumOut = (quoted: bigint, slippageBps: number) => (quoted * BigInt(10_000 - slippageBps)) / 10_000n;

/** Currency1 (P$T) per currency0 (ETH) at the pool's current price. Both have 18 decimals. */
export const spotPrice = (sqrtPriceX96: bigint) => (Number(sqrtPriceX96) / 2 ** 96) ** 2;

/** How much worse the quote is than the current price, after the pool fee, from 0 to 1. */
export function priceImpact(zeroForOne: boolean, amountIn: bigint, amountOut: bigint, sqrtPriceX96: bigint, fee: number): number {
  const spot = spotPrice(sqrtPriceX96);
  const ideal = Number(amountIn) * (1 - fee / 1e6) * (zeroForOne ? spot : 1 / spot);
  return ideal > 0 ? Math.max(0, 1 - Number(amountOut) / ideal) : 0;
}

/** What the pool actually exchanged, from the PoolManager's Swap event in this receipt. */
export function swapOutcome(receipt: TransactionReceipt, poolManager: Address, key: PoolKey, zeroForOne: boolean): { paid: bigint; received: bigint } {
  const id = poolId(key);
  const log = parseEventLogs({ abi: poolManagerAbi, eventName: "Swap", logs: receipt.logs }).find(
    (l) => isAddressEqual(l.address, poolManager) && l.args.id === id,
  );
  if (!log) throw new PlainError("The transaction confirmed, but its receipt shows no swap in this pool. Check your balances.");
  const { amount0, amount1 } = log.args;
  return zeroForOne ? { paid: -amount0, received: amount1 } : { paid: -amount1, received: amount0 };
}
