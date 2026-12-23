/** Draws public/og.png from the site's own map, type and colours. Run it only when those change. */
import { fileURLToPath } from "node:url";
import { launch, open, serve } from "../test/browser/harness.mjs";

const site = await serve();
const browser = await launch();
const { page } = await open(browser, site.url, { viewport: { width: 1200, height: 630 }, context: { colorScheme: "light" } });
await page.evaluate(() => {
  const map = document.querySelector(".map svg");
  const lit = map.querySelector(".map-selected");
  lit.style.cssText = "fill:#f4b633;stroke:#f4b633;stroke-width:9";
  const card = document.createElement("div");
  card.className = "map";
  card.style.cssText = "position:fixed;inset:0;z-index:9;display:grid;grid-template:630px/590px 1fr;padding:0 0 0 64px;gap:0;justify-items:start;align-content:start;align-items:center;overflow:hidden";
  card.innerHTML = '<div><p style="font-size:92px;font-weight:800;line-height:1.02;letter-spacing:-.03em">Claim<br>your place</p><p style="font-size:30px;margin-top:28px;line-height:1.35">3,000 places on Sepolia.<br>One claim for each listed address.</p></div>';
  map.style.cssText = "width:720px;max-width:none;height:720px;margin-block:-45px";
  card.append(map);
  document.body.append(card);
});
await page.screenshot({ path: fileURLToPath(new URL("../public/og.png", import.meta.url)) });
await browser.close();
site.close();
