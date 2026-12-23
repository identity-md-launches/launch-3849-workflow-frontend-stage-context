/**
 * Finishes the static export: copies the ABIs, tree data and generator beside the page, then writes
 * dist/imd-deployment.json from the committed handoff with the SHA-256 of every other exported file.
 */
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
const root = join(web, "..");
const dist = join(root, "dist");
const json = async (path) => JSON.parse(await readFile(path, "utf8"));

const handoff = await json(join(web, "deployment/handoff.json"));
const { network, walletAddChain } = await json(join(web, "deployment/network.json"));

await mkdir(join(dist, "abi"), { recursive: true });
const contracts = [];
for (const { name, address, abiHash } of handoff.contracts) {
  const abiPath = `abi/${name}.json`;
  await writeFile(join(dist, abiPath), `${JSON.stringify(await json(join(root, "docs", abiPath)), null, 2)}\n`);
  contracts.push({ name, address, abiHash, abiPath });
}
for (const path of [
  "data/allowlist.json",
  "data/tree.json",
  "tools/generate-tree.mjs",
  "tools/tree.mjs",
  "tools/vendor/noble-hashes",
]) {
  await mkdir(dirname(join(dist, path)), { recursive: true });
  await cp(join(root, path), join(dist, path), { recursive: true });
}

const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
  .filter((path) => path !== "imd-deployment.json")
  .sort();
const assets = [];
for (const path of files) {
  assets.push({ path, sha256: createHash("sha256").update(await readFile(join(dist, path))).digest("hex") });
}

const { launchId, chainId, sourceCommit, attestationHash, poolKey } = handoff;
const manifest = { version: 1, launchId, chainId, sourceCommit, attestationHash, contracts, assets, poolKey, network, walletAddChain };
await writeFile(join(dist, "imd-deployment.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Exported ${assets.length + 1} files to dist/`);
