// Screenshot every main screen for a role at given widths: node tests/e2e/tour.mjs <label> <role> [widths]
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { signIn } from "./shots.mjs";
const [label = "tour", role = "manager", w = "390,1440"] = process.argv.slice(2);
const base = process.env.BASE ?? "http://localhost:3000", out = `tests/e2e/artifacts/${label}`;
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage();
  await signIn(page, base, role);
  await page.goto(base + "/app/rfqs", { waitUntil: "networkidle0" });
  const rfqs = await page.$$eval('a[href^="/app/rfqs/"]', as => [...new Set(as.map(a => a.getAttribute("href")).filter(h => /\/app\/rfqs\/[0-9a-f-]{36}$/.test(h)))]);
  await page.goto(base + "/app/approvals", { waitUntil: "networkidle0" });
  const approvals = await page.$$eval('a[href^="/app/approvals/"]', as => [...new Set(as.map(a => a.getAttribute("href")))]);
  await page.goto(base + "/app/orders", { waitUntil: "networkidle0" });
  const orders = await page.$$eval('a[href^="/app/orders/"]', as => [...new Set(as.map(a => a.getAttribute("href")))]);
  const routes = ["/app", "/app/rfqs", "/app/rfqs/new", ...rfqs, "/app/approvals", ...approvals.slice(0, 2), "/app/orders", ...orders.slice(0, 1), "/app/settings/members", "/app/settings/policy"];
  for (const width of w.split(",").map(Number)) {
    await page.setViewport({ width, height: width < 600 ? 844 : 900 });
    for (const [i, r] of routes.entries()) {
      await page.goto(base + r, { waitUntil: "networkidle0" }).catch(() => {});
      await new Promise(res => setTimeout(res, 500));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const title = await page.evaluate(() => document.querySelector("h1")?.textContent?.slice(0, 60) ?? "");
      const file = `${out}/${String(i).padStart(2, "0")}-${width}.png`;
      await page.screenshot({ path: file, fullPage: true });
      console.log(`${file} ${r} "${title}"${overflow > 0 ? ` OVERFLOW ${overflow}px` : ""}`);
    }
  }
} finally { await browser.close(); }
