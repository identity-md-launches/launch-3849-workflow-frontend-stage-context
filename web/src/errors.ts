import { BaseError, ContractFunctionRevertedError, decodeErrorResult, isHex, InsufficientFundsError, UserRejectedRequestError } from "viem";
import { quoterAbi, routerAbi } from "./config.ts";

/** A failure whose message is already written for the visitor. */
export class PlainError extends Error {}

const REVERTS: Record<string, string> = {
  AlreadyClaimed: "This address has already claimed. Each address can claim once.",
  SoldOut: "All 3,000 places are claimed.",
  InvalidProof: "This address is not on the allowlist, so the contract refused the claim.",
  InvalidAddress: "The contract does not accept that address. Use a different one.",
  InvalidTokenId: "Enter a place number from 1 to 3000.",
  UnclaimedPlace: "This place is unclaimed, so it cannot be moved yet.",
  IncorrectOwner: "This place changed owner. Reload the page and try again.",
  Unauthorized: "Only the owner or an approved address can do this. Connect one of those.",
  UnsafeRecipient: "The receiving contract cannot hold a place. Use another address.",
  PaymentFailed: "The owner or treasury refused the payment. Send the place with no payment instead.",
  ReentrantTransfer: "Another transfer is still settling. Try again.",
  InsufficientBalance: "The P$T balance is too low. Enter a smaller amount.",
  InsufficientAllowance: "The approval is too small for this amount. Approve again.",
  AllowanceExpired: "The approval expired. Approve again.",
  NotEnoughLiquidity: "The pool cannot fill this amount. Try a smaller one, or buy first if the pool holds no ETH yet.",
  V4TooLittleReceived: "The price moved past your slippage limit. Get a new quote or raise the limit.",
  TransactionDeadlinePassed: "The swap took too long to confirm. Try again.",
};

export function isRejection(error: unknown): boolean {
  if (error instanceof BaseError && error.walk((e) => e instanceof UserRejectedRequestError)) return true;
  for (let e = error as { code?: unknown; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === 4001) return true;
  }
  return false;
}

/** The name of the custom error a call reverted with, if the ABI knows it. */
export function revertName(error: unknown): string | undefined {
  if (!(error instanceof BaseError)) return undefined;
  const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
  if (!(reverted instanceof ContractFunctionRevertedError)) return undefined;
  // Uniswap's quoter and router wrap the pool's own error in bytes. The inner one is the reason.
  for (const value of [...(reverted.data?.args ?? []), reverted.raw]) {
    if (!isHex(value) || value.length < 10) continue;
    try {
      const inner = decodeErrorResult({ abi: [...quoterAbi, ...routerAbi], data: value });
      if (REVERTS[inner.errorName]) return inner.errorName;
    } catch {
      // Not an error these ABIs know.
    }
  }
  return reverted.data?.errorName ?? reverted.reason;
}

export function explain(error: unknown): string {
  if (error instanceof PlainError) return error.message;
  if (isRejection(error)) return "You declined the request in your wallet. Nothing was sent.";
  const name = revertName(error);
  if (name && REVERTS[name]) return REVERTS[name];
  if (name) return `The contract refused this: ${name}.`;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof InsufficientFundsError)) {
      return "This wallet does not have enough ETH for the amount and network fee.";
    }
    return `${error.shortMessage.replace(/\s+/g, " ").slice(0, 200)} Check your wallet and try again.`;
  }
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
  return `${message.slice(0, 200)}. Check your wallet and try again.`;
}
