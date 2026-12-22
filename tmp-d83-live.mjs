// Temporary D-83 live verification (removed before commit).
const PORT = Number(process.env.CDP_PORT || 9333);
const BASE = "https://shoppinher.app";
const TRACKER = "https://tracker.shoppinher.app/0APADKF0ED9E";
const EMAIL = process.env.E2E_EMAIL || "";
const PASSWORD = process.env.E2E_PASS || "";

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const pages = list.filter((t) => t.type === "page");
const target = pages.find((t) => /^about:blank/.test(t.url)) || pages[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});
let nextId = 1;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const res = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
  }
  return res.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = () => evaluate("document.body.innerText");
const lower = async () => (await text()).toLowerCase();
async function waitFor(predicate, label, timeout = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      if (await evaluate(`(${predicate})()`)) return;
    } catch {}
    await sleep(300);
  }
  throw new Error(`Timeout waiting for ${label}`);
}
async function navigate(url) {
  await send("Page.enable");
  await send("Page.navigate", { url });
  await sleep(900);
  await waitFor(`() => document.readyState === "complete"`, "load", 30000);
  await sleep(1200);
}
async function setValue(selector, value) {
  const ok = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error(`Input not found: ${selector}`);
  await sleep(150);
}
async function clickText(value, tag = "button, a") {
  const ok = await evaluate(`(() => {
    const norm = (s) => (s || "").replace(/\\s+/g, " ").trim();
    const el = Array.from(document.querySelectorAll(${JSON.stringify(tag)}))
      .find((n) => norm(n.textContent).includes(${JSON.stringify(value)}) && !n.disabled);
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.click();
    return true;
  })()`);
  if (!ok) throw new Error(`Clickable not found: ${value}`);
  await sleep(600);
}
async function ensureLoggedIn() {
  await navigate(`${BASE}/login`);
  if ((await text()).includes("Sign in")) {
    await setValue("#email", EMAIL);
    await setValue("#password", PASSWORD);
    await clickText("Sign in", "button");
    await waitFor(`() => !location.pathname.startsWith("/login")`, "login redirect", 30000);
    await sleep(1000);
    if ((await text()).includes("Where are you working today?")) {
      await clickText("Continue", "button");
      await waitFor(`() => !location.pathname.startsWith("/select-branch")`, "branch select", 30000);
      await sleep(1000);
    }
  }
}
async function main() {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  // 1. Tracker pending submitted payment should be collapsed initially.
  await navigate(TRACKER);
  let b = await lower();
  if (!b.includes("payment submitted for verification")) throw new Error("Submitted payment confirmation missing");
  if (b.includes("choose payment method")) throw new Error("Payment methods should be hidden while pending verification");
  if (!b.includes("pay remaining balance / make another payment")) {
    throw new Error("Make another payment button missing");
  }
  console.log("LIVE TRACKER PENDING PAYMENT COLLAPSED OK");
  await clickText("Pay remaining balance / make another payment", "button");
  await sleep(500);
  b = await lower();
  if (!b.includes("choose payment method")) throw new Error("Payment methods did not open after button");
  if (!b.includes("pay remaining balance / make another payment") && !b.includes("submit payment for verification")) {
    throw new Error("Expanded form missing submit button");
  }
  const defaultAmount = await evaluate(`document.querySelector('input[name="amount"]')?.value || ""`);
  if (Number(defaultAmount) !== 950) {
    throw new Error(`Expanded default amount should be full balance 950, got ${defaultAmount}`);
  }
  console.log("LIVE TRACKER REOPEN PAYMENT FORM OK");

  // 2. Order quick view customer insights + themed buttons + no order form link.
  await ensureLoggedIn();
  await navigate(`${BASE}/q/SH-261222-001`);
  b = await lower();
  if (!b.includes("sample pickup customer")) throw new Error("Quick view customer name missing");
  if (!b.includes("+639")) throw new Error("Quick view customer mobile missing");
  if (b.includes("order form")) throw new Error("Order form printing link should be removed from quick view");
  const links = await evaluate(`Array.from(document.querySelectorAll("a")).map(a => (a.textContent || "").trim())`);
  if (!links.some((t) => t.includes("Open order")) || !links.some((t) => t.includes("Print tag"))) {
    throw new Error(`Quick view action links missing: ${JSON.stringify(links)}`);
  }
  const openOrderClass = await evaluate(`Array.from(document.querySelectorAll("a")).find(a => (a.textContent||"").includes("Open order"))?.className || ""`);
  if (!openOrderClass.includes("bg-primary")) throw new Error("Open order button not using theme primary style");
  console.log("LIVE ORDER QUICK VIEW CUSTOMER INSIGHTS + THEME BUTTONS OK");

  // 3. Back from quick view should return to quick view destination.
  await clickText("Open order", "a");
  await waitFor(`() => location.pathname.startsWith("/staff/orders/")`, "order page", 30000);
  await sleep(800);
  console.log("LIVE QUICK VIEW OPEN ORDER OK");

  ws.close();
}
await main().catch((error) => {
  console.error("LIVE E2E FAILED:", error.message);
  ws.close();
  process.exit(1);
});
