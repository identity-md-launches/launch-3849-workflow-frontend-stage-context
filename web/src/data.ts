import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Address, Hex } from "viem";
import { ALLOWLIST_FILE, getJson, permit2Abi, stateViewAbi, TREE_FILE } from "./config.ts";
import { PlainError } from "./errors.ts";
import { readCollection, readPlace } from "./place.ts";
import { poolId } from "./swap.ts";
import { useSession } from "./wallet.tsx";

const LIVE = { refetchInterval: 15_000, retry: 1 } as const;

/** Reads are off until a wallet is connected on the right chain, because every read goes through it. */
function useLive() {
  const session = useSession();
  const ready = session.phase === "ready" ? session : undefined;
  return { deployment: session.deployment, account: ready?.account, clients: ready?.clients, enabled: !!ready };
}

export const usePublished = () =>
  useQuery({
    queryKey: ["published"],
    staleTime: Infinity,
    queryFn: async () => {
      const [allowlist, tree] = await Promise.all([getJson<string[]>(ALLOWLIST_FILE), getJson<{ root: Hex }>(TREE_FILE)]);
      return { allowlist, root: tree.root };
    },
  });

export function useCollection() {
  const { deployment, account, clients, enabled } = useLive();
  const published = usePublished();
  const query = useQuery({
    ...LIVE,
    queryKey: ["live", "collection", account],
    enabled: enabled && !!published.data,
    queryFn: () => readCollection(clients!.pub, deployment.place, account!, published.data!),
  });
  return { ...query, error: query.error ?? published.error };
}

export function usePlace(tokenId: bigint | undefined) {
  const { deployment, clients, enabled } = useLive();
  return useQuery({
    ...LIVE,
    queryKey: ["live", "place", String(tokenId)],
    enabled: enabled && tokenId !== undefined,
    queryFn: () => readPlace(clients!.pub, deployment.place, tokenId!),
  });
}

export function useBalances() {
  const { deployment, account, clients, enabled } = useLive();
  return useQuery({
    ...LIVE,
    queryKey: ["live", "balances", account],
    enabled,
    queryFn: async () => {
      const [eth, token] = await Promise.all([
        clients!.pub.getBalance({ address: account! }),
        clients!.pub.readContract({ ...deployment.token, functionName: "balanceOf", args: [account!] }) as Promise<bigint>,
      ]);
      return { eth, token };
    },
  });
}

export function usePool() {
  const { deployment, account, clients, enabled } = useLive();
  const { poolKey, network } = deployment.file;
  const { stateView, universalRouter, permit2 } = network.uniswapV4;
  return useQuery({
    ...LIVE,
    queryKey: ["live", "pool", account],
    enabled,
    queryFn: async () => {
      const { pub } = clients!;
      const token = deployment.token;
      const [slot0, toPermit2, toRouter, block, ...codes] = await Promise.all([
        pub.readContract({ address: stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId(poolKey)] }),
        pub.readContract({ ...token, functionName: "allowance", args: [account!, permit2] }) as Promise<bigint>,
        pub.readContract({ address: permit2, abi: permit2Abi, functionName: "allowance", args: [account!, token.address, universalRouter] }),
        pub.getBlock(),
        pub.getCode({ address: token.address }),
        pub.getCode({ address: universalRouter }),
      ]);
      if (codes.some((code) => !code || code === "0x")) throw new PlainError("Your wallet found no contract at the token or router address. Check its network settings.");
      if (slot0[0] === 0n) throw new PlainError("The P$T pool is not open yet, so trading is off.");
      return { sqrtPriceX96: slot0[0], toPermit2, routerAmount: toRouter[0], routerExpires: BigInt(toRouter[1]), now: block.timestamp };
    },
  });
}

/** Reads who can move a place. */
export function usePlaceRights(tokenId: bigint | undefined) {
  const { deployment, account, clients, enabled } = useLive();
  return useQuery({
    ...LIVE,
    queryKey: ["live", "rights", String(tokenId), account],
    enabled: enabled && tokenId !== undefined,
    queryFn: async () => {
      const read = (functionName: string, args: unknown[]) => clients!.pub.readContract({ ...deployment.place, functionName, args });
      const [owner, approved] = (await Promise.all([read("ownerOf", [tokenId!]), read("getApproved", [tokenId!])])) as [Address, Address];
      const operator = (await read("isApprovedForAll", [owner, account!])) as boolean;
      const is = (a: string) => a.toLowerCase() === account!.toLowerCase();
      return { owner, approved, claimed: owner.toLowerCase() !== deployment.place.address.toLowerCase(), canManage: is(owner) || operator, canMove: is(owner) || operator || is(approved) };
    },
  });
}

/** Reads everything live again after a transaction. */
export function useRefresh() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: ["live"] }), [client]);
}
