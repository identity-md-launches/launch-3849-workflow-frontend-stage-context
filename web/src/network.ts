import type { EIP1193Provider } from "viem";
import type { AddChain } from "./config.ts";
import { isRejection } from "./errors.ts";

type Request = (args: { method: string; params?: unknown }) => Promise<unknown>;

function unknownChain(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown; data?: { originalError?: { code?: unknown } } } | undefined;
  return e?.code === 4902 || e?.data?.originalError?.code === 4902 || /4902|unrecogni[sz]ed chain|unknown chain|wallet_addEthereumChain|chain.*not.*(added|found|configured)/i.test(String(e?.message ?? ""));
}

/** Switches the wallet's chain. A wallet that does not know the chain is offered it, then switched again. */
export async function switchChain(provider: Pick<EIP1193Provider, "request">, add: AddChain): Promise<void> {
  const request = provider.request as Request;
  const change = () => request({ method: "wallet_switchEthereumChain", params: [{ chainId: add.chainId }] });
  try {
    await change();
  } catch (error) {
    if (isRejection(error) || !unknownChain(error)) throw error;
    await request({ method: "wallet_addEthereumChain", params: [add] });
    await change();
  }
}
