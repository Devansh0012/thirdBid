// R5-01: a tab must never act for an organisation it is not showing. One user, two organisations, two tabs.
import puppeteer from "puppeteer-core";
const base = "http://localhost:3000";
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} | ${n}${d ? " | " + String(d).slice(0, 200) : ""}`); };
const clickText = (page, t) => page.evaluate(t => { const b = [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(t) && !b.disabled); b?.click(); return !!b; }, t);
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
try {
  const ctx = await browser.createBrowserContext();
  const a = await ctx.newPage();
  await a.setViewport({ width: 1440, height: 900 });
  await a.goto(base + "/sign-up", { waitUntil: "networkidle0" });
  const email = `tabs${Date.now()}@quotient.example`;
  for (const el of await a.$$("input")) { const t = await el.evaluate(e => e.type); await el.type(t === "email" ? email : t === "password" ? "Two-tabs-pass-1234" : "Tab Tester"); }
  await Promise.all([a.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), a.click('button[type="submit"]')]);
  await (await a.$("input")).type("Org One Traders");
  await Promise.all([a.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), a.click('button[type="submit"]')]);
  const one = await a.evaluate(() => fetch("/api/me").then(r => r.json()));
  // Second organisation for the same user (created through the API the onboarding page uses).
  const two = await a.evaluate(async () => (await fetch("/api/orgs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Org Two Industries" }) })).json());
  const orgTwo = two.orgId ?? two.id ?? two.organization?.id;
  await a.evaluate(async id => fetch("/api/me/active-org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: id }) }), one.memberships[0].orgId);
  // Tab A: fill a confirmed draft while showing Org One.
  await a.goto(base + "/app/rfqs/new", { waitUntil: "networkidle0" });
  const shownOrg = await a.evaluate(() => document.body.innerText.includes("Org One Traders"));
  await a.type("#request-text", "We need 10 laptops for Pune by 29 January 2027. Budget ₹8 lakh. Maximum 20% advance. GST invoice and warranty required. We need 2 eligible quotes.");
  await clickText(a, "Read request");
  await a.waitForSelector("#rules");
  for (let i = 0; i < 9; i++) {
    const k = await a.evaluate(() => { const li = [...document.querySelectorAll("#decisions + ol > li")].find(li => !li.textContent.includes("Decided")); return li ? (li.querySelector("input[type=radio]")?.name ?? li.querySelector("input[id^=field-]")?.id ?? null) : null; });
    if (!k) break;
    if (k.startsWith("field-require")) await a.$eval(`input[name="${k}"][value="yes"]`, el => el.click()); else await a.type("#" + k, k === "field-itemDescription" ? "Laptop" : "2");
  }
  await a.$eval('input[type="checkbox"]', el => el.click());
  // Tab B (same browser profile, so the same cookies) switches to Org Two without telling tab A.
  const b = await ctx.newPage();
  await b.goto(base + "/app", { waitUntil: "networkidle0" });
  await b.evaluate(async id => fetch("/api/me/active-org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: id }) }), orgTwo);
  // Tab A saves. The server must refuse, and tab A must move to a fresh view.
  const res = a.waitForResponse(r => r.url().endsWith("/api/rfqs") && r.request().method() === "POST");
  await clickText(a, "Save confirmed request");
  const saved = await res;
  const body = await saved.json().catch(() => ({}));
  await a.waitForFunction(() => location.search.includes("changed=org"), { timeout: 10000 }).catch(() => {});
  check("tab A showed Org One", shownOrg);
  check("save from the stale tab is refused (status-only: 409; the code ORG_CHANGED is asserted in server tests because the body is unreadable after the reload)", saved.status() === 409, `${saved.status()} ${JSON.stringify(body).slice(0, 80)}`);
  check("stale tab reloads and says why", a.url().includes("changed=org") && /changed in another tab/.test(await a.evaluate(() => document.body.innerText)), a.url());
  const twoList = await b.evaluate(() => fetch("/api/me").then(r => r.json()).then(me => fetch("/api/rfqs", { headers: { "x-quotient-org": me.activeOrgId, "x-quotient-user": me.user.id } })).then(r => r.json()));
  check("nothing was created in Org Two", Array.isArray(twoList) && twoList.length === 0, JSON.stringify(twoList).slice(0, 80));
  // Real UI switch in tab B (account menu) must reload tab A onto the organisation B chose.
  await a.goto(base + "/app", { waitUntil: "networkidle0" });
  await b.goto(base + "/app", { waitUntil: "networkidle0" });
  const before = await b.evaluate(() => fetch("/api/me").then(r => r.json()).then(m => m.activeOrgId));
  const target = before === orgTwo ? one.memberships[0].orgId : orgTwo;
  const targetName = target === orgTwo ? "Org Two Industries" : "Org One Traders";
  const nav = a.waitForNavigation({ timeout: 10000 }).catch(() => null);
  await b.click('button[aria-label$="account menu"]');
  await b.evaluate(name => [...document.querySelectorAll("button")].find(x => x.textContent.includes(name))?.click(), targetName);
  await nav;
  await a.waitForFunction(n => document.body.innerText.includes(n), { timeout: 10000 }, targetName).catch(() => {});
  const after = await a.evaluate(() => fetch("/api/me").then(r => r.json()).then(m => m.activeOrgId));
  check("switching organisation in tab B's menu reloads tab A onto the chosen organisation", a.url().includes("changed=org") && after === target && (await a.evaluate(n => document.body.innerText.includes(n), targetName)), `${a.url()} → ${targetName}`);
} catch (e) { check("script error", false, e.stack); }
finally { await browser.close(); console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exitCode = results.every(Boolean) ? 0 : 1; }
