// Release E2E on a production build with the disposable local stack (`npm run stack:local`, seed, build, start).
// Two organisations (Acme manager + finance, Orbit manager), three isolated supplier sessions per round.
// Round ORDER: A asks 100% advance, revises to 30% → 3 eligible → recommend → concurrent approvals → one PO.
// Round HOLD: A does not revise → 2 eligible of 3 → hold; recommend refused.
// Usage: node tests/e2e/release-e2e.mjs   (≈4 minutes: bidding windows are real server deadlines)
import puppeteer from "puppeteer-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { signIn } from "./shots.mjs";

const base = process.env.BASE ?? "http://localhost:3000";
const out = "tests/e2e/artifacts/release";
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => { results.push({ status: ok ? "PASS" : "FAIL", name, detail: String(detail).slice(0, 300) }); console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? " | " + String(detail).slice(0, 200) : ""}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const istNow = (offsetMin = 0) => new Date(Date.now() + 330 * 60_000 + offsetMin * 60_000).toISOString();
const delivery = istNow(60 * 24 * 21).slice(0, 10); // three weeks out
const arrival = istNow(60 * 24 * 18).slice(0, 10);
const RUN = Date.now().toString(36);
const LONG = "Shri Venkateshwara Precision Engineering & Industrial Automation Solutions Private Limited";
// Same headers the app sends: the user and organisation this tab shows (contract C5.1).
const api = (page, path, init = {}) => page.evaluate(async (path, init) => {
  if (window.__shown === undefined) {
    const me = await fetch("/api/me").then(r => r.ok ? r.json() : null).catch(() => null);
    window.__shown = me?.activeOrgId ? { "x-quotient-org": me.activeOrgId, "x-quotient-user": me.user.id } : null;
  }
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(window.__shown ?? {}) }, credentials: "same-origin" });
  return { status: r.status, text: await r.text() };
}, path, init);
/** Every object anywhere in a JSON value. */
const objects = v => v && typeof v === "object" ? [v, ...Object.values(v).flatMap(objects)] : [];
const SENSITIVE = /paise|price|advance|eligib|finding|supplier|revision|bid|result|latest|decision|total/i;
const ALLOWED = new Set(["minEligible"]); // an eligible-quote count on an open round would itself leak
/** Keys anywhere under an object tied to an open round that could carry quote data. */
const leakyKeys = o => objects(o).flatMap(x => Object.keys(x)).filter(k => SENSITIVE.test(k) && !ALLOWED.has(k));
// Negative controls: the checker must catch a nested leak and a direct one.
if (!leakyKeys({ id: "x", results: [{ latest: { totalPaise: 1 } }] }).length || !leakyKeys({ rfqId: "x", unitPricePaise: 1 }).length || !leakyKeys({ id: "x", eligibleCount: 2 }).length) throw new Error("Leak checker is broken");
const clickText = (page, t) => page.evaluate(t => { const b = [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(t) && !b.disabled); b?.click(); return !!b; }, t);

const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const t0 = Date.now();
try {
  const mctx = await browser.createBrowserContext();
  const manager = await mctx.newPage();
  await manager.setViewport({ width: 1440, height: 900 });
  await signIn(manager, base, "manager");
  check("manager signed in", manager.url().includes("/app"), manager.url());

  async function createRequest(label) {
    await manager.goto(base + "/app/rfqs/new", { waitUntil: "networkidle0" });
    await manager.evaluate(() => Object.keys(sessionStorage).forEach(k => sessionStorage.removeItem(k)));
    await manager.reload({ waitUntil: "networkidle0" });
    const text = `We need 50 laptops, 15-inch, 16 GB RAM, delivered to Bengaluru by ${delivery}. Budget ₹60 lakh for the whole order. Maximum 30% advance. Manufacturer warranty and GST invoice required. We need 3 eligible quotes.`;
    await manager.type("#request-text", text);
    await clickText(manager, "Read request");
    await manager.waitForSelector("#rules", { timeout: 15000 });
    const open = await manager.evaluate(() => document.querySelector("#decisions")?.textContent ?? "none");
    // Fill any remaining decision generically, mirroring a buyer answering the questions.
    for (let i = 0; i < 9; i++) {
      const k = await manager.evaluate(() => { const li = [...document.querySelectorAll("#decisions + ol > li")].find(li => !li.textContent.includes("Decided")); return li ? (li.querySelector("input[type=radio]")?.name ?? li.querySelector("input[id^=field-]")?.id ?? null) : null; });
      if (!k) break;
      if (k.startsWith("field-require")) await manager.$eval(`input[name="${k}"][value="yes"]`, el => el.click());
      else if (k === "field-itemDescription") await manager.type("#" + k, "Laptop, 15-inch, 16 GB RAM");
      else await manager.type("#" + k, "3");
    }
    await manager.$eval('input[maxlength="120"]', el => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })); });
    await manager.type('input[maxlength="120"]', `E2E ${label} ${RUN}`);
    const calc = await manager.evaluate(() => document.body.innerText.includes("₹60,00,000"));
    await manager.$eval('input[type="checkbox"]', el => el.click());
    const saved = manager.waitForNavigation({ waitUntil: "networkidle0" });
    await clickText(manager, "Save confirmed request");
    await saved;
    const id = manager.url().split("/").pop();
    const created = JSON.parse((await api(manager, `/api/rfqs/${id}`)).text);
    const p = created.policy ?? {};
    check(`${label}: request created through review page with the confirmed policy`, /^[0-9a-f-]{36}$/.test(id) && calc && /laptop/i.test(p.itemDescription ?? "") && Object.keys(p).length === 9 && p.quantity === 50 && p.maxTotalPaise === 600_000_000 && p.maxAdvancePercent === 30 && p.requireWarranty === true && p.requireGstInvoice === true && p.minEligibleSuppliers === 3 && p.deliverByDate === delivery && p.deliveryCity === "Bengaluru",
      `decisions: ${open.slice(0, 60)} · ${JSON.stringify(p).slice(0, 160)}`);
    return id;
  }

  async function openRound(id, label) {
    await manager.goto(`${base}/app/rfqs/${id}`, { waitUntil: "networkidle0" });
    await manager.waitForFunction(() => /Search not set up|No matches|Search unavailable|Live directory|Saved directory|Fictional/.test(document.body.innerText), { timeout: 20000 });
    const status = await manager.evaluate(() => document.body.innerText.match(/Search not set up|No matches|Search unavailable|Live directory data|Saved directory data|Fictional demo data/)?.[0]);
    const selectedCount = await manager.evaluate(() => { const el = [...document.querySelectorAll("div")].find(d => d.textContent?.trim().startsWith("Suppliers selected") && d.children.length <= 3); return el?.textContent?.match(/Suppliers selected\s*(\d+)/)?.[1] ?? null; });
    check(`${label}: discovery honest state, nothing pre-selected`, status === "Search not set up" && selectedCount === "0", `${status}; selected ${selectedCount}`);
    for (const name of [`${LONG} (${label} ${RUN})`, `Birch Hardware ${label} ${RUN}`, `Cobalt Supply ${label} ${RUN}`]) {
      await manager.type('input[placeholder="Add a supplier you know"]', name);
      await clickText(manager, "Add");
      await manager.waitForFunction(n => document.body.innerText.includes(n.slice(0, 40)), {}, name);
    }
    // Deadline: today (IST) at now + 3 minutes, typed in IST.
    const closeAt = istNow(3);
    await manager.$eval('input[aria-label="Closing date"]', (el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); }, closeAt.slice(0, 10));
    await manager.$eval('input[aria-label="Closing time"]', (el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); }, closeAt.slice(11, 16));
    const opened = manager.waitForResponse(r => r.url().endsWith(`/api/rfqs/${id}/open`));
    await clickText(manager, "Freeze rules and create");
    const res = await opened;
    const body = await res.json();
    const chosen = new Date(`${closeAt.slice(0, 16)}:00+05:30`).getTime();
    const drift = Math.abs(new Date(body.closesAt).getTime() - chosen);
    check(`${label}: round opened with 3 private links, closing at exactly the chosen IST minute`, res.status() === 200 && body.invitations?.length === 3 && drift === 0, `${res.status()} closes ${body.closesAt} drift ${Math.round(drift / 1000)} s`);
    await manager.screenshot({ path: `${out}/${label}-opened-1440.png`, fullPage: true });
    return { closesAt: body.closesAt, links: body.invitations.map(i => base + i.url) };
  }

  async function supplier(link, label, who) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(link, { waitUntil: "networkidle0" });
    await page.waitForFunction(() => location.pathname === "/supplier", { timeout: 15000 });
    return { ctx, page, who, label };
  }
  const bid = (s, unit, adv, rev) => api(s.page, "/api/supplier/bids", { method: "POST", body: JSON.stringify({ expectedRevision: rev, matchesSpecAndQuantity: true, unitPricePaise: unit, arrivalDate: arrival, advancePercent: adv, manufacturerWarranty: true, gstInvoice: true }) });

  const orderId = await createRequest("order");
  const holdId = await createRequest("hold");
  const order = await openRound(orderId, "order");
  const hold = await openRound(holdId, "hold");

  const rounds = {};
  for (const [label, r] of [["order", order], ["hold", hold]]) {
    const [A, B, C] = [await supplier(r.links[0], label, "A"), await supplier(r.links[1], label, "B"), await supplier(r.links[2], label, "C")];
    rounds[label] = { A, B, C, ...r };
    const a1 = await bid(A, 10_400_000, 100, 0);
    const b1 = await bid(B, 10_800_000, 20, 0);
    const c1 = await bid(C, 11_200_000, 0, 0);
    const a = JSON.parse(a1.text);
    check(`${label}: A at 100% advance is ineligible with the 30% finding`, a1.status === 201 && a.eligibility === "INELIGIBLE" && a.findings.some(f => f.rule === "ADVANCE" && f.status === "FAIL"), a.eligibility);
    check(`${label}: B and C accepted`, b1.status === 201 && c1.status === 201);
    const rctx = await browser.createBrowserContext();
    const rp = await rctx.newPage();
    await rp.goto(r.links[1], { waitUntil: "networkidle0" });
    await sleep(2500);
    const reused = await rp.evaluate(() => ({ path: location.pathname, text: document.body.innerText }));
    const view = await api(rp, "/api/supplier/rfq");
    check(`${label}: reused invitation link opens no supplier session`, reused.path !== "/supplier" && view.status === 401 && /already opened|used|expired|invalid|no longer/i.test(reused.text), `${reused.path} · api ${view.status} · ${reused.text.replace(/\s+/g, " ").slice(0, 100)}`);
    await rctx.close();
  }

  // Supplier A revises through the mobile UI in the ORDER round.
  const A = rounds.order.A.page;
  await A.reload({ waitUntil: "networkidle0" });
  await A.screenshot({ path: `${out}/supplier-A-finding-390.png`, fullPage: true });
  const revised = await clickText(A, "Revise to 30% advance");
  await sleep(300);
  const submitted = A.waitForResponse(r => r.url().endsWith("/api/supplier/bids"));
  await clickText(A, "Submit revision");
  const rev2 = await submitted;
  const rev2body = await rev2.json();
  check("order: A revised to 30% on a 390 px phone; total unchanged", revised && rev2.status() === 201 && rev2body.revision === 2 && rev2body.eligibility === "ELIGIBLE" && rev2body.totalPaise === 520_000_000 && rev2body.advancePaise === 156_000_000, `rev ${rev2body.revision} ${rev2body.eligibility} total ${rev2body.totalPaise} upfront ${rev2body.advancePaise}`);
  await A.screenshot({ path: `${out}/supplier-A-revised-390.png`, fullPage: true });
  const stale = await bid(rounds.order.A, 10_400_000, 10, 1);
  check("order: stale revision rejected", stale.status === 409, stale.text);

  // Confidentiality while bidding is open, including raw API responses.
  for (const label of ["order", "hold"]) {
    const id = label === "order" ? orderId : holdId;
    const view = await api(manager, `/api/rfqs/${id}`);
    const leaks = ["unitPricePaise", "totalPaise", "advancePaise", "10400000", "10800000", "11200000", "520000000", "findings"].filter(s => view.text.includes(s));
    check(`${label}: buyer API while open has no prices or findings`, view.status === 200 && leaks.length === 0 && JSON.parse(view.text).state === "OPEN", `leaks: ${leaks.join(",") || "none"}`);
    // Seeded history legitimately contains closed-round amounts, so look for anything tied to this open round.
    const dashRes = await api(manager, "/api/dashboard");
    const dash = JSON.parse(dashRes.text);
    const tied = objects(dash).filter(o => Object.values(o).includes(id));
    const priced = tied.filter(o => leakyKeys(o).length);
    const names = [`Birch Hardware ${label} ${RUN}`, `Cobalt Supply ${label} ${RUN}`, `(${label} ${RUN})`].filter(n => JSON.stringify(dash).includes(n));
    check(`${label}: dashboard API while open has no amounts or supplier names for this round`, dashRes.status === 200 && tied.length > 0 && priced.length === 0 && names.length === 0, `objects ${tied.length}, priced ${priced.length}, names ${names.join("|") || "none"}`);
    const supB = await api(rounds[label].B.page, "/api/supplier/rfq");
    check(`${label}: supplier B sees only its own quote`, supB.status === 200 && supB.text.includes(`Birch Hardware ${label} ${RUN}`) && !supB.text.includes("10400000") && !supB.text.includes("11200000") && !supB.text.includes(`Cobalt Supply ${label}`), supB.status);
    const asBuyer = await api(rounds[label].A.page, `/api/rfqs/${id}`);
    check(`${label}: supplier session on buyer API is refused`, asBuyer.status === 401 || asBuyer.status === 403, asBuyer.status);
  }
  await manager.goto(`${base}/app/rfqs/${orderId}`, { waitUntil: "networkidle0" });
  await manager.screenshot({ path: `${out}/buyer-open-1440.png`, fullPage: true });

  // Second organisation cannot see Acme's request.
  const octx = await browser.createBrowserContext();
  const orbit = await octx.newPage();
  await signIn(orbit, base, "orbit");
  const cross = await api(orbit, `/api/rfqs/${orderId}`);
  check("Orbit manager gets 404 on Acme request", cross.status === 404, cross.status);
  const orbitList = await api(orbit, "/api/rfqs");
  check("Acme request absent from Orbit list", orbitList.status === 200 && Array.isArray(JSON.parse(orbitList.text)) && !orbitList.text.includes(orderId), orbitList.status);

  // Wait for the server deadline.
  const closeMs = Math.max(new Date(order.closesAt).getTime(), new Date(hold.closesAt).getTime()) - Date.now();
  console.log(`waiting ${Math.ceil(closeMs / 1000)} s for the server deadline…`);
  await sleep(Math.max(0, closeMs) + 2500);
  const late = await bid(rounds.order.C, 11_000_000, 0, 1);
  check("late bid after the deadline rejected", late.status === 409 && late.text.includes("CLOSED"), late.text.slice(0, 80));

  // ORDER: recommended, recommend → finance approves twice concurrently → one PO.
  const ov = JSON.parse((await api(manager, `/api/rfqs/${orderId}`)).text);
  check("order: 3 eligible, A revision 2 recommended", ov.decision?.status === "RECOMMENDED" && ov.decision.eligibleCount === 3 && ov.decision.bidVersionId === rev2body.id, JSON.stringify(ov.decision).slice(0, 160));
  await manager.goto(`${base}/app/rfqs/${orderId}`, { waitUntil: "networkidle0" });
  await manager.screenshot({ path: `${out}/buyer-closed-order-1440.png`, fullPage: true });
  const rec = manager.waitForResponse(r => r.url().endsWith(`/api/rfqs/${orderId}/recommend`));
  await clickText(manager, "Request finance approval");
  const recRes = await rec;
  const approval = await recRes.json();
  check("order: manager recommended through the UI", recRes.status() === 200 || recRes.status() === 201, recRes.status());
  const self = await api(manager, `/api/approvals/${approval.id}/decision`, { method: "POST", body: JSON.stringify({ decision: "APPROVE" }) });
  check("manager cannot approve own recommendation", self.status === 403, self.status);

  const fctx = await browser.createBrowserContext();
  const finance = await fctx.newPage();
  await finance.setViewport({ width: 390, height: 844 });
  await signIn(finance, base, "finance");
  await finance.goto(`${base}/app/approvals/${approval.id}`, { waitUntil: "networkidle0" });
  await finance.screenshot({ path: `${out}/finance-approval-390.png`, fullPage: true });
  await api(finance, "/api/me"); // primes this tab's session headers
  const [d1, d2] = await finance.evaluate(async id => Promise.all([1, 2].map(() => fetch(`/api/approvals/${id}/decision`, { method: "POST", headers: { "content-type": "application/json", ...window.__shown }, body: JSON.stringify({ decision: "APPROVE" }) }).then(async r => ({ status: r.status, body: await r.json() })))), approval.id);
  const po1 = d1.body.order?.poNumber, po2 = d2.body.order?.poNumber;
  check("two simultaneous approvals both succeed and return one PO", d1.status === 200 && d2.status === 200 && po1 && po1 === po2, `${d1.status}/${d2.status} ${po1} ${po2}`);
  await finance.reload({ waitUntil: "networkidle0" });
  const again = await api(finance, `/api/approvals/${approval.id}/decision`, { method: "POST", body: JSON.stringify({ decision: "APPROVE" }) });
  const orders = JSON.parse((await api(finance, "/api/orders")).text);
  const forRfq = orders.filter(o => o.rfqId === orderId);
  check("repeat approval after refresh returns the same single order", forRfq.length === 1 && forRfq[0].poNumber === po1 && again.status === 200 && JSON.parse(again.text).order?.poNumber === po1, `${again.status} orders=${forRfq.length}`);
  check("order record is a sandbox PO for ₹52,00,000 with ₹15,60,000 upfront", forRfq[0]?.poNumber?.startsWith("SANDBOX-") && forRfq[0].totalPaise === 520_000_000 && forRfq[0].advancePaise === 156_000_000, JSON.stringify(forRfq[0] ?? {}).slice(0, 160));
  await finance.goto(`${base}/app/orders/${encodeURIComponent(po1)}`, { waitUntil: "networkidle0" });
  await finance.screenshot({ path: `${out}/po-390.png`, fullPage: true });
  const aOrder = await api(rounds.order.A.page, "/api/supplier/order");
  const bOrder = await api(rounds.order.B.page, "/api/supplier/order");
  check("winning supplier sees the order; another supplier gets 404", aOrder.status === 200 && aOrder.text.includes(po1) && bOrder.status === 404 && !bOrder.text.includes(po1), `${aOrder.status}/${bOrder.status}`);

  // HOLD: two eligible of three.
  const hv = JSON.parse((await api(manager, `/api/rfqs/${holdId}`)).text);
  check("hold: 2 eligible of 3 keeps the request on hold", hv.decision?.status === "HOLD" && hv.decision.reasons.includes("INSUFFICIENT_ELIGIBLE") && hv.decision.eligibleCount === 2, JSON.stringify(hv.decision).slice(0, 160));
  await manager.goto(`${base}/app/rfqs/${holdId}`, { waitUntil: "networkidle0" });
  const holdUi = await manager.evaluate(() => ({ text: document.body.innerText, rec: [...document.querySelectorAll("button")].some(b => b.textContent.includes("Request finance approval")) }));
  check("hold: UI explains the hold and offers no approval request", /On hold/i.test(holdUi.text) && /Next step/.test(holdUi.text) && !holdUi.rec);
  await manager.screenshot({ path: `${out}/buyer-hold-1440.png`, fullPage: true });
  const anyBid = hv.results?.find(r => r.latest)?.latest?.id;
  const forced = await api(manager, `/api/rfqs/${holdId}/recommend`, { method: "POST", body: JSON.stringify({ bidVersionId: anyBid ?? "00000000-0000-0000-0000-000000000000" }) });
  check("hold: recommend via API is refused with APPROVAL_BLOCKED", forced.status === 409 && JSON.parse(forced.text).error?.code === "APPROVAL_BLOCKED", `${forced.status} ${forced.text.slice(0, 80)}`);

  // Dashboard answers "what needs my action" for both roles.
  await manager.goto(base + "/app", { waitUntil: "networkidle0" });
  const mdash = await manager.evaluate(() => document.body.innerText);
  check("manager dashboard lists the hold with its reason", /On hold/.test(mdash) && /Not enough eligible quotes/.test(mdash));
  await manager.screenshot({ path: `${out}/dashboard-manager-1440.png`, fullPage: true });
  await finance.goto(base + "/app", { waitUntil: "networkidle0" });
  await finance.screenshot({ path: `${out}/dashboard-finance-390.png`, fullPage: true });

  // Cross-origin write is refused (CSRF check) even with a valid session cookie.
  const csrf = (await api(manager, "/api/rfqs", { method: "POST", body: "{}" })).status;
  const noHeaders = await manager.evaluate(async () => (await fetch("/api/rfqs", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status);
  check("a call without the shown user/org headers is refused (409)", noHeaders === 409, noHeaders);
  check("same-origin write still works (validation error, not origin error)", csrf === 422, csrf);
  const cookies = (await manager.cookies()).map(c => `${c.name}=${c.value}`).join("; ");
  const me = JSON.parse((await api(manager, "/api/me")).text);
  const evil = await fetch(base + "/api/rfqs", { method: "POST", headers: { cookie: cookies, origin: "https://attacker.example", "sec-fetch-site": "cross-site", "content-type": "application/json", "x-quotient-org": me.activeOrgId, "x-quotient-user": me.user.id }, body: "{}" });
  check("cross-origin write with a valid session cookie is refused", evil.status === 403, evil.status);
} catch (e) {
  check("script error", false, e.stack ?? e.message);
} finally {
  await browser.close();
  const pass = results.filter(r => r.status === "PASS").length;
  console.log(`\n${pass}/${results.length} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
  writeFileSync(`${out}/results.json`, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  process.exitCode = pass === results.length ? 0 : 1;
}
