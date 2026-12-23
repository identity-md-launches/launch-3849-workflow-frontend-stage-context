import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decodeAbiParameters, encodeAbiParameters, encodeEventTopics, encodeFunctionData, encodePacked, keccak256, toBytes, UserRejectedRequestError } from "viem";
import { buildTree, proofRoot } from "../../tools/tree.mjs";
import { parseAmount } from "../src/amount.ts";
import { abiHash, poolManagerAbi } from "../src/config.ts";
import { explain } from "../src/errors.ts";
import { switchChain } from "../src/network.ts";
import { penroseTiles, tileAt } from "../src/penrose.ts";
import { claimedPlace, claimPlace, decideEligibility, decodeTokenUri, splitPayment } from "../src/place.ts";
import { encodeSwap, minimumOut, poolId, swapOutcome } from "../src/swap.ts";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const handoff = json("../deployment/handoff.json");
const { walletAddChain, network } = json("../deployment/network.json");
const abi = json("../../docs/abi/PersonalSuperpositionToken.json");
const allowlist = json("../../data/allowlist.json");
const place = { address: handoff.contracts[1].address, abi };
const LISTED = allowlist[0];
const OTHER = "0x1111111111111111111111111111111111111111";
const root = json("../../data/tree.json").root;
const base = { account: LISTED, allowlist, publishedRoot: root, merkleRoot: root, claimedTokenId: 0n, claimedCount: 0 };

test("committed ABIs match the handoff's hashes", () => {
  for (const { name, abiHash: expected } of handoff.contracts) assert.equal(abiHash(json(`../../docs/abi/${name}.json`)), expected);
});

test("eligibility: listed, not listed, claimed, sold out, and either root wrong", () => {
  const status = (change) => decideEligibility({ ...base, ...change }).eligibility;
  assert.deepEqual(status({}), { status: "eligible", proof: [], nextPlace: 1 });
  assert.equal(status({ account: OTHER }).status, "not-listed");
  assert.deepEqual(status({ claimedTokenId: 7n }), { status: "claimed", tokenId: 7n });
  assert.equal(status({ claimedCount: 3000 }).status, "sold-out");
  assert.equal(status({ publishedRoot: `0x${"00".repeat(32)}` }).status, "root-mismatch");
  assert.equal(status({ allowlist: [LISTED, OTHER] }).status, "root-mismatch");
});

test("proofs for a longer list fold to the root by the contract's rule", () => {
  const list = Array.from({ length: 7 }, (_, i) => `0x${String(i + 1).repeat(40)}`);
  const tree = buildTree(list);
  for (const account of list) {
    let node = keccak256(encodePacked(["address"], [account]));
    for (const sibling of tree.proofs[account]) node = keccak256(node < sibling ? `${node}${sibling.slice(2)}` : `${sibling}${node.slice(2)}`);
    assert.equal(node, tree.root);
    assert.equal(proofRoot(account, tree.proofs[account]), tree.root);
  }
});

const text = `{"name":"Place 1","tile":"aperiodic-01","words":["arc","arc","arc"],"$PLACE":1,"bound_key":"${LISTED}"}`;
const uri = `data:application/json;base64,${btoa(text)}`;
const HASH = "0xbe4e0524561afcfe2d5b9d79e825379c0d1c56a51ba77c18ec3158588776f42a";
test("metadata is hashed as the decoded bytes", () => {
  const decoded = decodeTokenUri(uri);
  assert.equal(decoded.json, text);
  assert.equal(decoded.localHash, HASH);
  assert.throws(() => decodeTokenUri("https://example.com/1.json"));
});

const claimedLog = (address, claimant, id) => ({ address, data: "0x", topics: encodeEventTopics({ abi, eventName: "Claimed", args: { claimant, tokenId: id } }) });
test("the claimed place comes only from this collection's event for this account", () => {
  const receipt = (...logs) => ({ logs });
  assert.equal(claimedPlace(receipt(claimedLog(OTHER, LISTED, 9n), claimedLog(place.address, OTHER, 8n), claimedLog(place.address, LISTED, 3n)), place, LISTED), 3n);
  assert.throws(() => claimedPlace(receipt(claimedLog(place.address, OTHER, 8n)), place, LISTED), /no Claimed event/);
});

test("claimPlace reports the receipt, not the simulation, and reads at its block", async () => {
  const run = async (receipt) => {
    const reads = [];
    const pub = {
      simulateContract: async () => ({ result: 99n }),
      waitForTransactionReceipt: async () => receipt,
      readContract: async ({ functionName, args, blockNumber }) => {
        reads.push([functionName, args[0], blockNumber]);
        return { tokenURI: uri, contentHash: HASH, ownerOf: LISTED }[functionName];
      },
    };
    const records = [];
    const hash = await claimPlace({ pub, wallet: { writeContract: async () => "0xabc" }, account: LISTED }, place, [], () => {}, (r) => records.push(r));
    return { hash, reads, records };
  };
  const done = await run({ status: "success", blockNumber: 5n, transactionHash: "0xabc", logs: [claimedLog(place.address, LISTED, 1n)] });
  assert.equal(done.hash, HASH);
  assert.equal(done.records[0].matches, true);
  assert.ok(done.reads.every(([, id, block]) => id === 1n && block === 5n));
  await assert.rejects(run({ status: "success", blockNumber: 5n, logs: [] }), /No place was claimed/);
  await assert.rejects(run({ status: "reverted", blockNumber: 5n, logs: [] }), /reverted/);
});

test("amounts: a decimal comma counts, and an ambiguous amount is refused", () => {
  const eth = (text) => BigInt(Math.round(Number(text) * 1e6)) * 10n ** 12n;
  for (const [typed, value] of [["0,01", "0.01"], ["0.01", "0.01"], ["0,125", "0.125"], ["1,5", "1.5"], [",5", "0.5"], [".5", "0.5"], ["1.", "1"], ["1.000", "1"], [" 1000 ", "1000"], ["1234,567", "1234.567"], ["0", "0"]]) assert.equal(parseAmount(typed), eth(value), typed);
  assert.equal(parseAmount("0,000000000000000001"), 1n);
  for (const typed of ["1,000", "12,345", "1,000.5", "1.000,5", "1,000,000", "0,0,1", "", ".", ",", "-1", "1e3", "1 000", `0.${"0".repeat(18)}1`]) assert.equal(parseAmount(typed), undefined, typed);
});

test("the tithe matches the contract's rounding", () => {
  for (const [value, tithe] of [[0n, 0n], [1n, 0n], [49n, 0n], [50n, 1n], [99n, 1n], [10001n, 200n], [10n ** 18n, 2n * 10n ** 16n]]) {
    assert.deepEqual(splitPayment(value), { tithe, toOwner: value - tithe });
  }
});

test("swap encoding: actions, tuple and settlement currencies", () => {
  const { poolKey } = handoff;
  const { commands, inputs } = encodeSwap({ poolKey, zeroForOne: false, amountIn: 5n, minimumOut: 3n });
  assert.equal(commands, "0x10");
  const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], inputs[0]);
  assert.equal(actions, "0x060c0f");
  const pair = [{ type: "address" }, { type: "uint256" }];
  assert.deepEqual(decodeAbiParameters(pair, params[1]).map(String).map((s) => s.toLowerCase()), [poolKey.currency1, "5"]);
  assert.deepEqual(decodeAbiParameters(pair, params[2]).map(String), [poolKey.currency0, "3"]);
  const extended = encodeSwap({ poolKey, zeroForOne: false, amountIn: 5n, minimumOut: 3n, extended: true });
  assert.ok(extended.inputs[0].length > inputs[0].length);
  assert.equal(poolId(poolKey), "0x0681919c2e7d9c0224a33ee4e37e88ef0e775838d118916ff0c3ae1afc4649e2");
  assert.equal(minimumOut(1000n, 100), 990n);
});

test("swap outcome comes from this pool's Swap event", () => {
  const { poolKey } = handoff;
  const log = (id, a0, a1) => ({
    address: network.uniswapV4.poolManager,
    topics: encodeEventTopics({ abi: poolManagerAbi, eventName: "Swap", args: { id, sender: OTHER } }),
    data: encodeAbiParameters(["int128", "int128", "uint160", "uint128", "int24", "uint24"].map((type) => ({ type })), [a0, a1, 1n, 1n, 0, 0]),
  });
  const receipt = { logs: [log(`0x${"11".repeat(32)}`, -1n, 1n), log(poolId(poolKey), -10n, 400n)] };
  assert.deepEqual(swapOutcome(receipt, network.uniswapV4.poolManager, poolKey, true), { paid: 10n, received: 400n });
  assert.throws(() => swapOutcome({ logs: [] }, network.uniswapV4.poolManager, poolKey, true), /no swap/);
});

test("switching: known chain, unknown chain, and a visitor who declines", async () => {
  const run = async (answers) => {
    const calls = [];
    const request = async ({ method, params }) => {
      calls.push([method, params]);
      const next = answers.shift();
      if (next) throw Object.assign(new Error(next.message ?? "x"), next);
    };
    await switchChain({ request }, walletAddChain).catch((e) => calls.push(e.code));
    return calls.map((c) => (Array.isArray(c) ? c[0] : c));
  };
  const [change, add] = ["wallet_switchEthereumChain", "wallet_addEthereumChain"];
  assert.deepEqual(await run([]), [change]);
  assert.deepEqual(await run([{ code: 4902 }]), [change, add, change]);
  assert.deepEqual(await run([{ code: -32603, data: { originalError: { code: 4902 } } }]), [change, add, change]);
  assert.deepEqual(await run([{ code: 4001 }]), [change, 4001]);
  assert.deepEqual(await run([{ code: 4902 }, { code: 4001 }]), [change, add, 4001]);
});

test("a declined request reads as declined", () => {
  assert.match(explain(new UserRejectedRequestError(new Error("no"))), /declined/);
  assert.match(explain({ code: 4001 }), /declined/);
});

test("the map has 3,000 separate tiles and finds the one under a point", () => {
  const tiles = penroseTiles(3000);
  assert.equal(tiles.length, 3000);
  assert.equal(new Set(tiles.map((t) => `${t.x.toFixed(5)},${t.y.toFixed(5)}`)).size, 3000);
  for (const i of [0, 1, 1499, 2999]) assert.equal(tileAt(tiles, tiles[i].x, tiles[i].y), i);
  assert.equal(tileAt(tiles, 2, 2), -1);
});

test("a claim call encodes the proof and nothing else", () => {
  assert.equal(encodeFunctionData({ abi, functionName: "claim", args: [[]] }).length, 2 + 8 + 128);
  assert.equal(keccak256(toBytes("Claimed(address,uint256)")), "0xd8138f8a3f377c5259ca548e70e4c2de94f129f5a11036a15b69513cba2b426a");
});
