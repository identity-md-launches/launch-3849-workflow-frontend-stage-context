/** Claiming and reading places. No user interface here, so all of it runs in the tests. */
import { bytesToString, isAddressEqual, keccak256, parseEventLogs, type Address, type Hex, type PublicClient, type TransactionReceipt } from "viem";
import { buildTree, proofRoot } from "../../tools/tree.mjs";
import type { Contract } from "./config.ts";
import { PlainError } from "./errors.ts";
import { send, type Clients, type Stage } from "./tx.ts";

export const TOTAL_PLACES = 3000;
const JSON_PREFIX = "data:application/json;base64,";

export interface PlaceMetadata {
  name: string;
  tile: string;
  words: string[];
  $PLACE: number;
  bound_key: string | null;
}
export interface PlaceRecord {
  tokenId: bigint;
  metadata: PlaceMetadata;
  /** The decoded bytes as text, exactly as hashed. */
  json: string;
  /** Keccak-256 of the JSON bytes this page displays. */
  localHash: Hex;
  /** What contentHash(tokenId) returned. */
  contractHash: Hex;
  matches: boolean;
  owner: Address;
}

export function decodeTokenUri(uri: string): { json: string; localHash: Hex; metadata: PlaceMetadata } {
  if (!uri.startsWith(JSON_PREFIX)) throw new PlainError("The contract returned metadata this page cannot read.");
  const bytes = Uint8Array.from(atob(uri.slice(JSON_PREFIX.length)), (c) => c.charCodeAt(0));
  const json = bytesToString(bytes);
  return { json, localHash: keccak256(bytes), metadata: JSON.parse(json) as PlaceMetadata };
}

export async function readPlace(pub: PublicClient, place: Contract, tokenId: bigint, blockNumber?: bigint): Promise<PlaceRecord> {
  const read = (functionName: string) =>
    pub.readContract({ ...place, functionName, args: [tokenId], ...(blockNumber === undefined ? {} : { blockNumber }) });
  const [uri, contractHash, owner] = (await Promise.all([read("tokenURI"), read("contentHash"), read("ownerOf")])) as [string, Hex, Address];
  const decoded = decodeTokenUri(uri);
  return { tokenId, ...decoded, contractHash, matches: decoded.localHash === contractHash, owner };
}

export type Eligibility =
  | { status: "eligible"; proof: Hex[]; nextPlace: number }
  | { status: "claimed"; tokenId: bigint }
  | { status: "not-listed" }
  | { status: "sold-out" }
  | { status: "root-mismatch" };

export interface CollectionState {
  merkleRoot: Hex;
  computedRoot: Hex;
  treasury: Address;
  claimedCount: number;
  eligibility: Eligibility;
}

/** Decides eligibility from the published allowlist and the contract's own state. */
export function decideEligibility(input: {
  account: Address;
  allowlist: string[];
  publishedRoot: string;
  merkleRoot: Hex;
  claimedTokenId: bigint;
  claimedCount: number;
}): { computedRoot: Hex; eligibility: Eligibility } {
  const tree = buildTree(input.allowlist);
  const computedRoot = tree.root as Hex;
  const proof = (tree.proofs as Record<string, Hex[]>)[input.account.toLowerCase()];
  const decide = (): Eligibility => {
    if (input.claimedTokenId !== 0n) return { status: "claimed", tokenId: input.claimedTokenId };
    if (computedRoot !== input.merkleRoot || input.publishedRoot !== input.merkleRoot) return { status: "root-mismatch" };
    if (!proof || proofRoot(input.account, proof) !== input.merkleRoot) return { status: "not-listed" };
    if (input.claimedCount >= TOTAL_PLACES) return { status: "sold-out" };
    return { status: "eligible", proof, nextPlace: input.claimedCount + 1 };
  };
  return { computedRoot, eligibility: decide() };
}

export async function readCollection(
  pub: PublicClient,
  place: Contract,
  account: Address,
  published: { allowlist: string[]; root: string },
): Promise<CollectionState> {
  const read = (functionName: string, args: unknown[] = []) => pub.readContract({ ...place, functionName, args });
  const [code, merkleRoot, treasury, count, claimedTokenId] = (await Promise.all([
    pub.getCode({ address: place.address }),
    read("merkleRoot"),
    read("treasury"),
    read("claimedCount"),
    read("claimedTokenId", [account]),
  ])) as [Hex | undefined, Hex, Address, bigint, bigint];
  if (!code || code === "0x") throw new PlainError("Your wallet found no contract at the collection's address. Check its network settings.");
  const claimedCount = Number(count);
  const decided = decideEligibility({ account, allowlist: published.allowlist, publishedRoot: published.root, merkleRoot, claimedTokenId, claimedCount });
  return { merkleRoot, treasury, claimedCount, ...decided };
}

/** The place a receipt says this account claimed, from the collection's own Claimed event. */
export function claimedPlace(receipt: TransactionReceipt, place: Contract, account: Address): bigint {
  const logs = parseEventLogs({ abi: place.abi, eventName: "Claimed", logs: receipt.logs }) as unknown as {
    address: Address;
    args: { claimant: Address; tokenId: bigint };
  }[];
  const mine = logs.find((log) => isAddressEqual(log.address, place.address) && isAddressEqual(log.args.claimant, account));
  if (!mine) throw new PlainError("The transaction confirmed, but its receipt has no Claimed event for this address. No place was claimed.");
  return mine.args.tokenId;
}

/** A node behind the wallet can lag the receipt by a moment, so a failed read is tried again. */
async function retry<T>(run: () => Promise<T>, tries = 5, wait = 1500): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run();
    } catch (error) {
      if (i === tries) throw error;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

/**
 * Sends claim(proof), then reads the claimed place at the receipt's block.
 * Returns the content hash of the JSON the page displays.
 */
export async function claimPlace(
  clients: Clients,
  place: Contract,
  proof: Hex[],
  onStage: (stage: Stage) => void,
  onClaimed: (record: PlaceRecord, hash: Hex) => void,
): Promise<Hex> {
  const receipt = await send(clients, { ...place, functionName: "claim", args: [proof] }, onStage);
  const tokenId = claimedPlace(receipt, place, clients.account);
  const record = await retry(() => readPlace(clients.pub, place, tokenId, receipt.blockNumber)).catch(() => {
    throw new PlainError(`You claimed Place ${tokenId}, but its metadata could not be read. Reload the page to see it.`);
  });
  onClaimed(record, receipt.transactionHash);
  return record.localHash;
}

/** The contract's rule: 200 basis points of the wei sent, rounded down, to the treasury; the rest to the owner. */
export function splitPayment(value: bigint): { tithe: bigint; toOwner: bigint } {
  const tithe = (value * 200n) / 10_000n;
  return { tithe, toOwner: value - tithe };
}
