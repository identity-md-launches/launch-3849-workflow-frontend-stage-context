/** Checks dist/ against the committed handoff: identifiers, ABI hashes, every asset hash and the size limits. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { abiHash } from "../src/config.ts";

const web = fileURLToPath(new URL("..", import.meta.url));
const dist = join(web, "../dist");
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const manifest = await json(join(dist, "imd-deployment.json"));
const handoff = await json(join(web, "deployment/handoff.json"));
const network = await json(join(web, "deployment/network.json"));

assert.deepEqual(
  Object.keys(manifest).sort(),
  ["assets", "attestationHash", "chainId", "contracts", "launchId", "network", "poolKey", "sourceCommit", "version", "walletAddChain"],
);
for (const key of ["launchId", "chainId", "sourceCommit", "attestationHash", "poolKey"]) assert.deepEqual(manifest[key], handoff[key], key);
assert.equal(JSON.stringify(manifest.network), JSON.stringify(network.network));
assert.equal(JSON.stringify(manifest.walletAddChain), JSON.stringify(network.walletAddChain));
assert.deepEqual(
  manifest.contracts.map(({ name, address, abiHash }) => ({ name, address, abiHash })),
  handoff.contracts.map(({ name, address, abiHash }) => ({ name, address, abiHash })),
);
for (const { abiPath, abiHash: expected } of manifest.contracts) assert.equal(abiHash(await json(join(dist, abiPath))), expected, abiPath);

const present = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile())
  .map((e) => relative(dist, join(e.parentPath, e.name)))
  .filter((p) => p !== "imd-deployment.json")
  .sort();
assert.deepEqual(manifest.assets.map((a) => a.path), present);
assert.ok(present.length <= 128, "at most 128 assets");
let total = 0;
for (const { path, sha256 } of manifest.assets) {
  const bytes = await readFile(join(dist, path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, path);
  assert.ok(bytes.length <= 8 * 1024 * 1024, `${path} is over 8 MiB`);
  total += bytes.length;
}
const html = await readFile(join(dist, "index.html"), "utf8");
assert.ok(!/(src|href)="(\/|https?:)/.test(html), "index.html uses relative paths");
console.log(`dist/ matches the handoff: ${present.length} assets, ${(total / 1024).toFixed(0)} KiB`);
