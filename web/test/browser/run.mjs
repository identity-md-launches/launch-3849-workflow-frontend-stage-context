/**
 * Drives the exported site in Chromium against local forks of Sepolia, so claims, transfers and swaps
 * run the deployed code. Nothing is broadcast to the public network.
 *
 *   IMD_PLAYWRIGHT=/path/to/playwright/index.mjs npm run test:browser
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { decodeFunctionData, encodeFunctionData, erc20Abi, keccak256, parseAbi, toBytes } from "viem";
import { DIST, fork, launch, open, serve, shot, sideways } from "./harness.mjs";

const manifest = JSON.parse(await readFile(`${DIST}imd-deployment.json`, "utf8"));
const at = (name) => manifest.contracts.find((c) => c.name === name).address;
const PLACE = at("PersonalSuperpositionToken");
const TOKEN = at("LaunchToken");
const [LISTED] = JSON.parse(await readFile(`${DIST}data/allowlist.json`, "utf8"));
// Fork-only accounts, funded and impersonated by anvil. They hold nothing anywhere else.
const BUYER = "0x1111111111111111111111111111111111111111";
const SECOND = "0x2222222222222222222222222222222222222222";
const MISTYPED = "0x293a101C65A367263141E0F354f1c6fCD190CEf4";
const SEPOLIA = "0xaa36a7";
const CLAIMED_HASH = "0xbe4e0524561afcfe2d5b9d79e825379c0d1c56a51ba77c18ec3158588776f42a";
const CLAIMED_JSON = `{"name":"Place 1","tile":"aperiodic-01","words":["arc","arc","arc"],"$PLACE":1,"bound_key":"${LISTED}"}`;
const TEN_ETH = "0x8ac7230489e80000";
const placeAbi = parseAbi(["function ownerOf(uint256) view returns (address)", "function claim(bytes32[] proof) returns (uint256)"]);

const results = [];
async function check(name, run) {
  const started = Date.now();
  try {
    await run();
    results.push(true);
    console.log(`ok   ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL ${name}\n     ${String(error.stack ?? error).slice(0, 1200)}`);
  }
}
const wallet = (account, extra = {}) => ({ account, chainId: SEPOLIA, chains: [SEPOLIA], connected: true, ...extra });
/** Reconnects a wallet the page has not seen before through the visible controls. */
async function connect(page) {
  await page.getByRole("banner").getByRole("button", { name: "Connect" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Test Wallet" }).click();
}
const balance = async (rpc, account) => BigInt(await rpc("eth_getBalance", [account, "latest"]));
const tokens = async (rpc, account) => BigInt(await rpc("eth_call", [{ to: TOKEN, data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [account] }) }, "latest"]));
const ownerOf = async (rpc, id) => `0x${(await rpc("eth_call", [{ to: PLACE, data: encodeFunctionData({ abi: placeAbi, functionName: "ownerOf", args: [id] }) }, "latest"])).slice(26)}`;
const clean = (log) => {
  assert.deepEqual(log.external, [], "no request leaves the page's origin");
  assert.deepEqual(log.errors, [], "no console errors");
};

const site = await serve();
const browser = await launch();

async function withoutChain() {
  await check("disconnected: main action on the first 390 screen, nothing read", async () => {
    const { page, log, close } = await open(browser, site.url, { viewport: { width: 390, height: 844 } });
    const box = await page.getByRole("button", { name: "Connect wallet" }).first().boundingBox();
    assert.ok(box.y + box.height < 844);
    await page.getByText("Connect a wallet on Sepolia to read this place").waitFor();
    await page.getByText("The list has 1 address. Connect a wallet to check yours.").waitFor();
    await page.getByText("Select a tile, or enter its number below.").waitFor();
    await shot(page, "disconnected-390");
    assert.equal(await sideways(page), 0);
    clean(log);
    await close();
  });
  await check("no wallet installed: the dialog says what to do, Escape returns focus", async () => {
    const { page, close } = await open(browser, site.url);
    const button = page.getByRole("banner").getByRole("button", { name: "Connect" });
    await button.press("Enter");
    await page.getByText("No wallet was found in this browser").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.ok(await button.evaluate((el) => el === document.activeElement));
    await close();
  });
  await check("phone browser: wallets open this page", async () => {
    const userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
    const { page, close } = await open(browser, site.url, { viewport: { width: 390, height: 844 }, context: { userAgent, isMobile: true, hasTouch: true } });
    await page.getByRole("banner").getByRole("button", { name: "Connect" }).click();
    const links = page.getByRole("dialog").getByRole("link");
    assert.deepEqual(await links.allInnerTexts(), ["Open in MetaMask", "Open in Coinbase Wallet", "Open in Phantom"]);
    assert.ok((await links.first().getAttribute("href")).startsWith("https://link.metamask.io/dapp/127.0.0.1"));
    await shot(page, "phone-sheet-390");
    await close();
  });
  await check("an ABI that does not match its hash stops the page", async () => {
    const { page, close } = await open(browser, site.url, { before: (p) => p.route("**/abi/LaunchToken.json", (r) => r.fulfill({ json: [] })) });
    await page.getByText("The ABI for LaunchToken does not match its published hash").waitFor();
    assert.equal(await page.getByRole("button").count(), 0);
    await close();
  });
}

async function refusals() {
  const chain = await fork();
  const { rpc } = chain;
  try {
    await check("wrong chain: switch fails with 4902, the chain is added, then switched; not listed", async () => {
      const w = wallet(BUYER, { connected: false, chainId: "0x1", chains: ["0x1"] });
      const { page, log, close } = await open(browser, site.url, { rpc, wallet: w });
      await connect(page);
      await page.getByText("Your wallet is on another network").waitFor();
      assert.equal(await page.getByRole("button", { name: /^Claim/ }).count(), 0);
      await page.getByRole("banner").getByRole("button", { name: "Switch to Sepolia" }).click();
      await page.getByRole("heading", { name: "This address is not listed" }).waitFor();
      assert.equal(await page.getByRole("link", { name: "published allowlist" }).getAttribute("href"), "data/allowlist.json");
      const chainCalls = log.requests.filter((r) => /EthereumChain/.test(r.method));
      assert.deepEqual(chainCalls.map((r) => r.method), ["wallet_switchEthereumChain", "wallet_addEthereumChain", "wallet_switchEthereumChain"]);
      assert.deepEqual(chainCalls[1].params, [manifest.walletAddChain]);
      assert.equal(await page.getByRole("button", { name: /^Claim/ }).count(), 0);
      await assert.rejects(page.evaluate(() => window.claimPlace()), /eligible wallet/);
      assert.ok(!log.requests.some((r) => r.method === "eth_sendTransaction"));
      await shot(page, "not-listed-1280");
      clean(log);
      await close();
    });
    await check("connection declined: the dialog says so and stays open", async () => {
      const { page, close } = await open(browser, site.url, { rpc, wallet: wallet(BUYER, { connected: false, reject: true }) });
      await connect(page);
      await page.getByRole("dialog").getByText("You declined the request in your wallet").waitFor();
      await close();
    });
    await check("an allowlist that does not match the contract's root turns claiming off", async () => {
      const w = wallet(LISTED, { connected: false });
      const { page, close } = await open(browser, site.url, { rpc, wallet: w, before: (p) => p.route("**/data/allowlist.json", (r) => r.fulfill({ json: [LISTED, BUYER] })) });
      await page.getByText("The list has 2 addresses. Connect a wallet to check yours.").waitFor();
      await connect(page);
      await page.getByRole("heading", { name: "Claiming is off" }).waitFor();
      assert.equal(await page.getByRole("button", { name: /^Claim/ }).count(), 0);
      await close();
    });
    await check("wallet network failure: an error with a retry that works", async () => {
      const w = wallet(LISTED, { connected: false, offline: true });
      const { page, close } = await open(browser, site.url, { rpc, wallet: w });
      await connect(page);
      await page.getByRole("heading", { name: "Unable to check your address" }).waitFor();
      w.offline = false;
      await page.getByRole("button", { name: "Check again" }).click();
      await page.getByRole("heading", { name: "You are eligible" }).waitFor();
      await close();
    });

  } finally {
    chain.close();
  }
}

async function claiming() {
  const chain = await fork();
  const { rpc } = chain;
  try {
    const w = wallet(LISTED, { connected: false });
    const { page, log } = await open(browser, site.url, { rpc, wallet: w, viewport: { width: 390, height: 844 } });
    await check("eligible: says so, and says the wallet needs Sepolia ETH", async () => {
      await connect(page);
      await page.getByRole("heading", { name: "You are eligible" }).waitFor();
      await page.getByText("This wallet has no Sepolia ETH").waitFor();
      await rpc("anvil_setBalance", [LISTED, TEN_ETH]);
      await page.evaluate(() => scrollTo(0, 0));
      await shot(page, "eligible-390");
      assert.equal(await sideways(page), 0);
    });
    await check("claim declined in the wallet: reported, still claimable", async () => {
      w.reject = true;
      await page.getByRole("button", { name: "Claim Place 1" }).click();
      await page.getByText("You declined the request in your wallet. Nothing was sent.").waitFor();
      w.reject = false;
      assert.ok(await page.getByRole("button", { name: "Claim Place 1" }).isEnabled());
    });
    const snapshot = await rpc("evm_snapshot");
    await check("claimPlace() returns the Keccak-256 of the displayed JSON", async () => {
      const returned = await page.evaluate(() => window.claimPlace());
      const card = page.locator(".claim .card");
      await card.getByText("Show the hashed JSON").click();
      const displayed = await card.locator("pre").innerText();
      assert.equal(displayed, CLAIMED_JSON);
      assert.equal(returned, keccak256(toBytes(displayed)));
      assert.equal(returned, CLAIMED_HASH);
      await rpc("evm_revert", [snapshot]);
    });
    await check("claim by the button: wallet call, receipt, metadata, hash check", async () => {
      await page.reload();
      await page.getByRole("button", { name: "Claim Place 1" }).click();
      await page.getByText("Claim confirmed for Place 1.").waitFor();
      const sent = log.requests.filter((r) => r.method === "eth_sendTransaction").at(-1).params[0];
      assert.equal(sent.to.toLowerCase(), PLACE);
      assert.equal(BigInt(sent.value ?? 0), 0n);
      assert.equal(sent.gas, undefined);
      assert.deepEqual(decodeFunctionData({ abi: placeAbi, data: sent.data }).args, [[]]);
      assert.equal(await ownerOf(rpc, 1n), LISTED);
      const card = page.locator(".claim .card");
      for (const text of ["aperiodic-01", "arc, arc, arc", CLAIMED_HASH, "Equals contentHash(1)"]) await card.getByText(text, { exact: true }).waitFor();
      assert.equal((await card.getByRole("link").first().innerText()).toLowerCase(), LISTED);
      await page.getByText("1 of 3,000 claimed").waitFor();
      assert.equal(await page.getByRole("button", { name: /^Claim/ }).count(), 0);
      await shot(page, "claimed-390", { fullPage: true });
      for (const width of [320, 390, 640, 960, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await sideways(page), 0, `no sideways scroll at ${width}`);
        if (width === 1440 || width === 320) await shot(page, `claimed-${width}`, { fullPage: true });
      }
    });
    await check("reload: reconnecting asks for no approval, and already claimed is reported before any transaction", async () => {
      await page.addInitScript(() => {
        window.__states = new Set();
        new MutationObserver(() => window.__states.add(document.querySelector(".claim-state")?.textContent)).observe(document, { childList: true, subtree: true, characterData: true });
      });
      await page.reload();
      await page.getByRole("heading", { name: "You claimed Place 1" }).waitFor();
      const states = await page.evaluate(() => [...window.__states]);
      assert.ok(states.includes("Connecting…Waiting for your wallet."), `states seen: ${JSON.stringify(states)}`);
      assert.ok(!states.some((s) => /approve/i.test(s ?? "")));
      await assert.rejects(page.evaluate(() => window.claimPlace()));
    });
    await check("move: address and payment errors, then approve a buyer", async () => {
      // A full-length address whose last digit is wrong, so only its checksum fails.
      await page.getByLabel("Send to").first().fill(MISTYPED);
      await page.getByRole("button", { name: "Send place" }).click();
      await page.getByText("This is not a valid address. Copy it again in full, starting with 0x.").waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), "move-to");
      const payment = page.getByLabel("Payment to the owner in ETH (optional)");
      await payment.fill("0,01");
      await page.getByText("0.0098 ETH to the owner, 0.0002 ETH tithe to the treasury.").waitFor();
      await payment.fill("1,000");
      await page.getByRole("button", { name: "Send place" }).click();
      await page.getByText("such as 0.01, without thousands separators.").waitFor();
      await payment.fill("");
      await page.getByRole("radio", { name: "Approve" }).check();
      await page.getByLabel("Address to approve").fill(BUYER);
      await page.getByRole("button", { name: "Approve address" }).click();
      await page.getByText("0x1111…1111 can now move Place 1.").waitFor();
    });
    clean(log);
    await page.context().close();

    await rpc("anvil_setBalance", [BUYER, TEN_ETH]);
    await rpc("anvil_setBalance", [SECOND, TEN_ETH]);
    await check("a place the wallet cannot move is refused before a transaction", async () => {
      const { page: p, log: l, close } = await open(browser, site.url, { rpc, wallet: wallet(SECOND, { connected: false }) });
      await connect(p);
      await p.getByLabel("Send to").first().fill(SECOND);
      await p.getByRole("button", { name: "Send place" }).click();
      await p.getByText("Connect the owner, or an address the owner approved").waitFor();
      await p.getByLabel("Place number").nth(1).fill("2");
      await p.getByText("Unclaimed, held by the contract.").waitFor();
      assert.ok(!l.requests.some((r) => r.method === "eth_sendTransaction"));
      await close();
    });
    await check("buyer sends with 0.5 ETH: moved, and the sender paid it", async () => {
      const { page: p, close } = await open(browser, site.url, { rpc, wallet: wallet(BUYER, { connected: false }) });
      await connect(p);
      await p.getByLabel("Send to").first().fill(BUYER);
      await p.getByLabel("Payment to the owner in ETH (optional)").fill("0.5");
      await p.getByText("0.01 ETH tithe to the treasury").waitFor();
      const before = await balance(rpc, LISTED);
      await p.getByRole("button", { name: "Send place" }).click();
      await p.getByText("Place 1 moved from 0x293a…CEf3 to 0x1111…1111.").waitFor();
      assert.equal((await balance(rpc, LISTED)) - before, 5n * 10n ** 17n);
      // The first claimant stays bound, and the hash is unchanged after the transfer.
      await p.locator("#places").getByText(CLAIMED_HASH).waitFor();
      await p.getByRole("radio", { name: "Approve" }).check();
      await p.getByLabel("Address to approve").fill(SECOND);
      await p.getByRole("button", { name: "Approve address" }).click();
      await p.getByText("0x2222…2222 can now move Place 1.").waitFor();
      await close();
    });
    await check("the displayed split is what the contract pays: 10001 wei gives 200 and 9801", async () => {
      const { page: p, close } = await open(browser, site.url, { rpc, wallet: wallet(SECOND, { connected: false }) });
      await connect(p);
      await p.getByLabel("Send to").first().fill(SECOND);
      await p.getByLabel("Payment to the owner in ETH (optional)").fill("0.000000000000010001");
      const [treasury, seller] = [await balance(rpc, LISTED), await balance(rpc, BUYER)];
      await p.getByRole("button", { name: "Send place" }).click();
      await p.getByText(/Place 1 moved from/).waitFor();
      assert.equal((await balance(rpc, LISTED)) - treasury, 200n);
      assert.equal((await balance(rpc, BUYER)) - seller, 9801n);
      await close();
    });
  } finally {
    chain.close();
  }
}

async function trading() {
  const chain = await fork();
  const { rpc } = chain;
  try {
    await rpc("anvil_setBalance", [BUYER, TEN_ETH]);
    const { page, log, close } = await open(browser, site.url, { rpc, wallet: wallet(BUYER, { connected: false }) });
    const trade = page.locator("#trade");
    const side = (name) => trade.getByRole("group", { name: "Trade action" }).getByRole("radio", { name }).check();
    await connect(page);
    await check("buy: more than the balance is refused in the form", async () => {
      await trade.getByText("Balance 10 ETH").waitFor();
      await trade.getByLabel("ETH to spend").fill("11");
      await trade.getByText("You receive about").waitFor();
      await trade.getByRole("button", { name: "Buy P$T" }).click();
      await trade.getByText("This is more than your balance").waitFor();
    });
    await check("buy: quote, swap, and the amounts from the Swap event", async () => {
      await trade.getByLabel("ETH to spend").fill("0.01");
      await trade.getByText(/P\$T$/).nth(1).waitFor();
      const before = await tokens(rpc, BUYER);
      await trade.getByRole("button", { name: "Buy P$T" }).click();
      const outcome = await trade.getByText(/^Paid 0\.01 ETH and received/).innerText();
      const gained = (await tokens(rpc, BUYER)) - before;
      assert.ok(gained > 0n);
      const shown = Number(/received ([\d,.]+) P\$T/.exec(outcome)[1].replaceAll(",", ""));
      assert.ok(Math.abs(shown - Number(gained) / 1e18) < 0.01);
      const sent = log.requests.filter((r) => r.method === "eth_sendTransaction").at(-1).params[0];
      assert.equal(sent.to.toLowerCase(), manifest.network.uniswapV4.universalRouter);
      assert.equal(BigInt(sent.value), 10n ** 16n);
      await trade.scrollIntoViewIfNeeded();
      await shot(page, "trade-1280");
    });
    await check("buy: a decimal comma spends what was typed, and 1,000 is refused", async () => {
      await trade.getByLabel("ETH to spend").fill("1,000");
      await trade.getByRole("button", { name: "Buy P$T" }).click();
      await trade.getByText("Enter an amount of ETH, such as 0.01, without thousands separators.").waitFor();
      await trade.getByLabel("ETH to spend").fill("0,02");
      await trade.getByRole("button", { name: "Buy P$T" }).click();
      await trade.getByText(/^Paid [\d.]+ ETH and received/).waitFor();
      const sent = log.requests.filter((r) => r.method === "eth_sendTransaction").at(-1).params[0];
      assert.equal(BigInt(sent.value), 2n * 10n ** 16n);
    });
    await check("buy: the balance error names an amount the balance check accepts", async () => {
      await rpc("anvil_setBalance", [BUYER, `0x${(123456789n * 10n ** 9n).toString(16)}`]);
      await page.reload();
      await trade.getByText("Balance 0.123457 ETH").waitFor();
      await trade.getByLabel("ETH to spend").fill("0.2");
      await trade.getByRole("button", { name: "Buy P$T" }).click();
      const error = await trade.getByText("This is more than your balance.").innerText();
      const limit = /Enter ([\d.]+) ETH or less/.exec(error)[1];
      assert.equal(limit, "0.123456789");
      await trade.getByLabel("ETH to spend").fill(limit);
      await trade.getByRole("button", { name: "Buy P$T" }).click();
      // Past the balance check. The network fee then stops it, with its own message.
      await trade.getByText("does not have enough ETH for the amount and network fee").waitFor();
      assert.equal(await trade.getByText("This is more than your balance.").count(), 0);
      await rpc("anvil_setBalance", [BUYER, TEN_ETH]);
      await page.reload();
      await trade.getByText("Balance 10 ETH").waitFor();
    });
    await check("sell: both approvals as their own steps, then the swap", async () => {
      await side("Sell");
      await trade.getByLabel("P$T to sell").fill("100000");
      const button = trade.locator("button.primary");
      for (const [label, done] of [["Approve P$T for Permit2", /^Permit2 can use 100,000 P\$T/], ["Allow the router", /^The router can use 100,000 P\$T/], ["Sell P$T", /^Paid 100,000 P\$T and received/]]) {
        await trade.getByRole("button", { name: label }).click();
        await trade.getByText(done).waitFor();
        assert.equal(await button.count(), 1);
      }
    });
    await check("sell: an amount the pool cannot fill shows a plain reason", async () => {
      await rpc("evm_mine");
      const holder = LISTED;
      await rpc("anvil_setBalance", [holder, TEN_ETH]);
      await rpc("eth_sendTransaction", [{ from: holder, to: TOKEN, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [BUYER, 10n ** 25n] }) }]);
      await trade.getByLabel("P$T to sell").fill("9000000");
      await trade.getByText("The pool cannot fill this amount").waitFor();
    });
    await check("send P$T: the amount from the Transfer event", async () => {
      await side("Send");
      await trade.getByLabel("P$T to send").fill("25");
      await trade.getByLabel("Send to").fill(MISTYPED);
      await trade.getByRole("button", { name: "Send P$T" }).click();
      await trade.getByText("This is not a valid address. Copy it again in full, starting with 0x.").waitFor();
      await trade.getByLabel("Send to").fill(SECOND);
      await trade.getByRole("button", { name: "Send P$T" }).click();
      await trade.getByText("Sent 25 P$T to 0x2222…2222.").waitFor();
      assert.equal(await tokens(rpc, SECOND), 25n * 10n ** 18n);
    });
    await check("account change in the wallet is followed; disconnect works", async () => {
      await page.evaluate((a) => window.__emit("accountsChanged", [a]), SECOND);
      await page.getByRole("banner").getByRole("button", { name: "Wallet 0x2222…2222" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
      await page.getByRole("banner").getByRole("button", { name: "Connect" }).waitFor();
      clean(log);
    });
    await close();
  } finally {
    chain.close();
  }
}

try {
  await Promise.all([withoutChain(), refusals(), claiming(), trading()]);
} finally {
  await browser.close();
  site.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
