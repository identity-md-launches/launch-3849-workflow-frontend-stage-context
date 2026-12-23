/** A local Sepolia fork, a static server on a subpath, and a wallet that announces itself by EIP-6963. */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DIST = fileURLToPath(new URL("../../../dist/", import.meta.url));
const FORK_URL = process.env.FORK_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const { chromium } = await import(process.env.IMD_PLAYWRIGHT ? pathToFileURL(process.env.IMD_PLAYWRIGHT).href : "playwright");

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };
export async function serve() {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname.replace(/^\/ipfs\/preview\//, "");
    const file = resolve(DIST, path || "index.html");
    if (path.startsWith("/") || !(file + sep).startsWith(resolve(DIST))) return res.writeHead(404).end();
    await readFile(file).then(
      (body) => res.setHeader("content-type", MIME[extname(file)] ?? "application/octet-stream").end(body),
      () => res.writeHead(404).end(),
    );
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}/ipfs/preview/`, close: () => server.close() };
}

export const launch = () => chromium.launch({ headless: true });

export async function fork() {
  const child = spawn("anvil", ["--fork-url", FORK_URL, "--port", "0", "--auto-impersonate", "--no-rate-limit"], { stdio: ["ignore", "pipe", "pipe"] });
  const port = await new Promise((done, fail) => {
    let log = "";
    const read = (chunk) => {
      log += chunk;
      const found = /Listening on 127\.0\.0\.1:(\d+)/.exec(log);
      if (found) done(found[1]);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("exit", () => fail(new Error(`anvil stopped: ${log.slice(-600)}`)));
    setTimeout(() => fail(new Error(`anvil did not start: ${log.slice(-600)}`)), 40_000).unref();
  });
  let id = 0;
  const rpc = async (method, params = []) => {
    const response = await fetch(`http://127.0.0.1:${port}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
    const { result, error } = await response.json();
    if (error) throw Object.assign(new Error(error.message), error);
    return result;
  };
  return { rpc, close: () => child.kill() };
}

/**
 * Opens the export with a wallet. `wallet` is live: tests change its account, chain and behaviour.
 * Like Rainbow, the wallet replaces the page's gas with its own estimate times 1.1.
 */
export async function open(browser, url, { rpc, wallet, viewport = { width: 1280, height: 900 }, context: options = {}, before } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...options });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  const log = { errors: [], external: [], requests: [] };
  page.on("pageerror", (e) => log.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && log.errors.push(m.text()));
  page.on("request", (r) => !/^(data|blob):/.test(r.url()) && !r.url().startsWith(new URL(url).origin) && log.external.push(r.url()));
  if (wallet) {
    await page.exposeFunction("__wallet", async (method, params) => {
      log.requests.push({ method, params });
      try {
        return { result: await answer(rpc, wallet, method, params) };
      } catch (error) {
        return { error: { code: error.code ?? -32603, message: error.message, data: error.data } };
      }
    });
    await page.addInitScript(() => {
      const listeners = {};
      const provider = {
        on: (name, fn) => void (listeners[name] ??= new Set()).add(fn),
        removeListener: (name, fn) => void listeners[name]?.delete(fn),
        request: async ({ method, params }) => {
          const { result, error } = await window.__wallet(method, params);
          if (error) throw Object.assign(new Error(error.message), error);
          return result;
        },
      };
      window.__emit = (name, value) => listeners[name]?.forEach((fn) => fn(value));
      const icon = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28'><rect width='28' height='28' fill='%23567'/></svg>";
      const announce = () =>
        window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "7a0f3f9e-0000-4000-8000-000000000001", name: "Test Wallet", icon, rdns: "test.wallet" }, provider }) }));
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
    });
    wallet.emit = (name, value) => page.evaluate(([n, v]) => window.__emit(n, v), [name, value]);
  }
  await before?.(page);
  await page.goto(url);
  await page.getByRole("heading", { level: 1 }).waitFor();
  return { page, log, close: () => context.close() };
}

async function answer(rpc, wallet, method, params) {
  const rejected = () => Object.assign(new Error("User rejected the request."), { code: 4001 });
  switch (method) {
    case "eth_requestAccounts":
      if (wallet.reject) throw rejected();
      wallet.connected = true;
      return [wallet.account];
    case "eth_accounts":
      return wallet.connected ? [wallet.account] : [];
    case "eth_chainId":
      return wallet.chainId;
    case "wallet_requestPermissions":
    case "wallet_revokePermissions":
      throw Object.assign(new Error("Unsupported method"), { code: -32601 });
    case "wallet_switchEthereumChain":
      if (!wallet.chains.includes(params[0].chainId)) throw Object.assign(new Error("Unrecognized chain ID"), { code: 4902 });
      wallet.chainId = params[0].chainId;
      await wallet.emit("chainChanged", wallet.chainId);
      return null;
    case "wallet_addEthereumChain":
      wallet.chains.push(params[0].chainId);
      return null;
    case "eth_sendTransaction": {
      if (wallet.reject) throw rejected();
      const { gas: _page, ...tx } = params[0];
      const gas = (BigInt(await rpc("eth_estimateGas", [tx])) * 11n) / 10n;
      return rpc(method, [{ ...tx, gas: `0x${gas.toString(16)}` }]);
    }
    default:
      if (wallet.offline) throw Object.assign(new Error("The network is unreachable"), { code: -32000 });
      return rpc(method, params);
  }
}

/** Nothing scrolls sideways, and no element sticks out of the page. */
export const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
export const shot = (page, name, options = {}) => (process.env.SHOTS ? page.screenshot({ path: join(process.env.SHOTS, `${name}.png`), ...options }) : undefined);
