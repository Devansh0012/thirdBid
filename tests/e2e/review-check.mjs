// Review page checks on /try (no account): read, conflict blocks, resolve, confirm, stale-text reset, keyboard reachability.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
const base = process.env.BASE ?? "http://localhost:3000", out = "tests/e2e/artifacts/review";
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const results = [];
const check = (name, ok, detail = "") => { results.push([ok ? "PASS" : "FAIL", name, detail]); };
async function setValue(page, sel, v) {
  await page.$eval(sel, (el, v) => { el.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })); }, v);
  await page.type(sel, v);
}
const clickText = (page, t) => page.evaluate(t => { const b = [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(t)); b?.click(); return !!b; }, t);
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 900 });
    await page.goto(base + "/try", { waitUntil: "networkidle0" });
    await clickText(page, "Read request");
    await page.waitForSelector("#decisions");
    await page.screenshot({ path: `${out}/try-read-${width}.png`, fullPage: true });
    const s = await page.evaluate(() => ({
      decisions: [...document.querySelectorAll("#decisions + ol > li")].map(li => li.querySelector("p")?.textContent),
      calc: document.body.innerText.match(/20 × ₹65,000 = ₹13,00,000/)?.[0] ?? null,
      checkboxDisabled: document.querySelector('input[type="checkbox"]')?.disabled,
      recorded: document.querySelector("#recorded")?.parentElement?.innerText ?? "",
    }));
    check(`${width}: budget conflict surfaced as a decision`, s.decisions.some(d => /budget/i.test(d ?? "")), JSON.stringify(s.decisions));
    check(`${width}: confirmation blocked while conflict open`, s.checkboxDisabled === true);
    check(`${width}: invite count recorded, not enforced`, /invite/i.test(s.recorded), s.recorded.slice(0, 160));
    // Resolve the budget conflict by typing a value
    await page.type("#field-maxTotalPaise", "900000");
    const after = await page.evaluate(() => ({ value: document.querySelector("#field-maxTotalPaise").value, head: document.querySelector("#decisions").textContent }));
    check(`${width}: typing a full budget keeps focus in place (no jump)`, after.value === "900000" && /1 of 2 left/.test(after.head), JSON.stringify(after));
    // Fill any remaining decisions generically
    for (let i = 0; i < 8; i++) {
      const k = await page.evaluate(() => { const li = [...document.querySelectorAll("#decisions + ol > li")].find(li => !li.textContent.includes("Decided")); return li ? (li.querySelector("input[type=radio]")?.name ?? li.querySelector("input[id^=field-]")?.id ?? null) : null; });
      if (!k) break;
      if (k === "field-requireWarranty" || k === "field-requireGstInvoice") await page.$eval(`input[name="${k}"][value="yes"]`, el => el.click());
      else if (k === "field-itemDescription") await page.type("#" + k, "Laptop, 16 GB RAM");
      else if (k === "field-deliveryCity") await page.type("#" + k, "Pune");
      else if (k === "field-deliverByDate") await page.$eval("#" + k, el => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "2027-01-29"); el.dispatchEvent(new Event("input", { bubbles: true })); });
      else await page.type("#" + k, "3");
    }
    const ready = await page.$eval('input[type="checkbox"]', el => !el.disabled);
    check(`${width}: confirmation enabled after all decisions resolved`, ready);
    await page.click('input[type="checkbox"]');
    check(`${width}: confirmed`, await page.$eval('input[type="checkbox"]', el => el.checked));
    // Edit a value after confirming → confirmation resets
    await setValue(page, "#field-maxAdvancePercent", "25");
    check(`${width}: editing a value resets confirmation`, !(await page.$eval('input[type="checkbox"]', el => el.checked)));
    await page.click('input[type="checkbox"]');
    // Edit the source text → stale, blocked
    if (width === 390) await clickText(page, "Show original request");
    await clickText(page, "Edit text");
    await page.type("#request-text", " Also need bags.");
    const stale = await page.evaluate(() => ({ banner: /text changed after it was read/i.test(document.body.innerText) }));
    const cbState = await page.$eval('input[type="checkbox"]', el => ({ checked: el.checked, disabled: el.disabled }));
    check(`${width}: editing request text invalidates confirmation`, stale.banner && !cbState.checked && cbState.disabled, JSON.stringify(cbState));
    // Re-read keeps the buyer's edit
    await clickText(page, "Read again");
    await new Promise(r => setTimeout(r, 300));
    const kept = await page.$eval("#field-maxAdvancePercent", el => el.value);
    check(`${width}: re-read keeps buyer correction`, kept === "25", kept);
    await page.screenshot({ path: `${out}/try-resolved-${width}.png`, fullPage: true });
    // R5-02 regression: a decided field must reopen when a re-read brings new evidence for it.
    await page.$eval('input[name="field-requireWarranty"][value="yes"]', el => el.click());
    if (width === 390) await clickText(page, "Show original request");
    await clickText(page, "Edit text");
    await page.type("#request-text", " Warranty not needed.");
    await clickText(page, "Read again");
    await new Promise(r => setTimeout(r, 400));
    const reopen = await page.evaluate(() => ({ text: document.body.innerText, cb: document.querySelector('#confirm ~ label input[type="checkbox"], input[type="checkbox"]')?.disabled }));
    check(`${width}: R5-02 decided field reopens when its evidence changes`, /changed here since you set this value/.test(reopen.text) && reopen.cb === true);
    // R5b: removing the evidence and re-reading twice must not clear a reopened decision without a buyer action.
    for (let n = 0; n < 2; n++) {
      if (width === 390) await clickText(page, "Show original request");
      await clickText(page, "Edit text");
      await page.$eval("#request-text", el => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; set.call(el, el.value.replace(" Warranty not needed.", "") + (el.value.endsWith(" ") ? "" : " ")); el.dispatchEvent(new Event("input", { bubbles: true })); });
      await clickText(page, "Read again");
      await new Promise(r => setTimeout(r, 400));
    }
    const still = await page.evaluate(() => ({ text: document.body.innerText, cb: document.querySelector('input[type="checkbox"]')?.disabled }));
    check(`${width}: R5b reopened decision survives later re-reads until the buyer acts`, /changed here since you set this value/.test(still.text) && still.cb === true);
    // Keyboard: an evidence highlight is reachable with Tab and Enter selects its field.
    if (width === 1440) {
      await page.goto(base + "/try", { waitUntil: "networkidle0" });
      await clickText(page, "Read request");
      await page.waitForSelector("#decisions");
      let reached = null;
      for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press("Tab"); reached = await page.evaluate(() => document.activeElement?.tagName === "MARK" ? document.activeElement.textContent : null); }
      if (reached) await page.keyboard.press("Enter");
      const focused = await page.evaluate(() => document.activeElement?.id ?? "");
      check(`${width}: Tab reaches an evidence highlight and Enter moves to its field`, !!reached && focused.startsWith("field-"), `${reached} → ${focused}`);
    }
    // Layout
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${width}: no horizontal overflow`, overflow <= 0, `${overflow}px`);
    await page.close();
  }
} finally { await browser.close(); }
for (const r of results) console.log(r.join(" | "));
console.log(`${results.filter(r => r[0] === "PASS").length}/${results.length} passed`);
process.exitCode = results.some(r => r[0] === "FAIL") ? 1 : 0;
