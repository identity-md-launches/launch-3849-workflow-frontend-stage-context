import { WaitForTransactionReceiptTimeoutError, type Abi, type Address, type Hex, type PublicClient, type TransactionReceipt, type WalletClient } from "viem";
import { PlainError } from "./errors.ts";

/** Both clients talk to the visitor's wallet. The site has no RPC connection of its own. */
export interface Clients {
  pub: PublicClient;
  wallet: WalletClient;
  account: Address;
}
export type Stage = { step: "simulate" } | { step: "sign" } | { step: "confirm"; hash: Hex };
export interface Call {
  address: Address;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
  value?: bigint;
}

/** Simulates, asks the wallet to sign, then waits. It returns the receipt, never the simulation's result. */
export async function send({ pub, wallet, account }: Clients, call: Call, onStage: (stage: Stage) => void): Promise<TransactionReceipt> {
  onStage({ step: "simulate" });
  await pub.simulateContract({ ...call, account });
  onStage({ step: "sign" });
  const hash = await wallet.writeContract({ ...call, account, chain: pub.chain });
  onStage({ step: "confirm", hash });
  let replaced: "cancelled" | "replaced" | "repriced" | undefined;
  const receipt = await pub
    .waitForTransactionReceipt({
      hash,
      timeout: 600_000,
      onReplaced: (r) => {
        replaced = r.reason;
        onStage({ step: "confirm", hash: r.transaction.hash });
      },
    })
    .catch((error: unknown) => {
      if (error instanceof WaitForTransactionReceiptTimeoutError) {
        throw new PlainError("Not confirmed after 10 minutes. It can still confirm. Follow it on Etherscan before sending another.");
      }
      throw error;
    });
  if (replaced === "cancelled" || replaced === "replaced") {
    throw new PlainError("Your wallet replaced this transaction with a different one, so this action did not happen.");
  }
  if (receipt.status !== "success") throw new PlainError("The transaction was mined but reverted. Nothing changed except the network fee.");
  return receipt;
}
