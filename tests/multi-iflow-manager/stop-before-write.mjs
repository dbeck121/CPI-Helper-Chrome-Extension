// Synthetic tenant only. Hold a real extension's preflight open until Stop
// has reached the manager. Check both direct and temporary-page operations.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china, ops } from "./china.mjs";
import { east, overview } from "./tenant.mjs";

const { context, page, state, errors, id } = await launch();
try {
  const manager = page.locator(".multiIflowManager");
  const status = manager.getByRole("status");
  const btn = (name) => manager.getByRole("button", { name, exact: true });
  const runtime = "GET /api/v1/IntegrationRuntimeArtifacts('Refund')";
  const level = "POST " + ops + "SetMplLogLevelCommand";
  state.serial = [];
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  async function open(url) {
    await page.goto(url);
    await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
    await manager.getByLabel("Select Refund", { exact: true }).check();
  }
  async function start(name) {
    await btn(name).click();
    await page.locator(".cpiHelper_confirm_modal:visible .approve, .multiIflowManager-review:visible .approve").click();
  }
  async function stopBefore(name, holdAt = 1, local = false) {
    let held;
    let count = 0;
    const before = state.requests.length;
    state.faults[runtime] = (route) => {
      if (++count === holdAt) held = route;
      else return route.fulfill({ json: { d: state.runtime.get("Refund") } });
    };
    await start(name);
    await expect.poll(() => !!held, { timeout: 16000 }).toBe(true);
    await btn("Stop queue").click();
    // A local read must not keep the manager busy until SAP replies or times out.
    if (local) await expect(btn("Refresh")).toBeEnabled({ timeout: 2000 });
    await held.fulfill({ json: { d: state.runtime.get("Refund") } });
    await expect(status).toContainText("0 succeeded · 0 failed · 0 unconfirmed · 1 stopped");
    await expect.poll(() => context.pages().length).toBe(1);
    expect(state.requests.slice(before).filter((s) => /^(POST|DELETE) /.test(s))).toEqual([]);
    expect(state.serial).toEqual([]);
    expect(state.changes).toEqual([]);
    expect(state.writes).toEqual([]);
    delete state.faults[runtime];
    console.log(name, "stopped at preflight", holdAt);
  }
  await open(east + overview);
  await stopBefore("Deploy");
  await stopBefore("Undeploy");
  await stopBefore("Enable Trace");
  await open(china + overview);
  // The foreground helper can change its runtime during an inactive tab's preflight.
  // Change only the mock owner's extension context while the SAP read is held.
  const session = await context.newCDPSession(page);
  const worlds = [];
  session.on("Runtime.executionContextCreated", ({ context }) => {
    if (context.origin === "chrome-extension://" + id) worlds.push(context.id);
  });
  await session.send("Runtime.enable");
  expect(worlds).toHaveLength(1);
  async function setRuntime(value) {
    const response = await session.send("Runtime.evaluate", { contextId: worlds[0], expression: "cpiData.runtimeLocationId = " + JSON.stringify(value) });
    expect(response.result.value).toBe(value);
  }
  let pendingRead;
  state.faults[runtime] = (route) => {
    pendingRead = route;
  };
  await start("Deploy");
  await expect.poll(() => !!pendingRead, { timeout: 16000 }).toBe(true);
  await setRuntime("integrationcell");
  delete state.faults[runtime];
  await pendingRead.fulfill({ json: { d: state.runtime.get("Refund") } });
  await expect(btn("Refresh")).toBeEnabled({ timeout: 16000 });
  expect(state.serial).toEqual([]);
  await expect(status).toContainText("0 succeeded · 0 failed · 0 unconfirmed · 1 stopped");
  await expect(manager.locator("tbody")).toContainText("Tenant or runtime changed");
  await expect.poll(() => context.pages().length).toBe(1);
  await setRuntime("cloudintegration");
  await session.detach();
  console.log("Owner runtime changed before release. No submission.");
  await stopBefore("Deploy");
  state.direct = true;
  await stopBefore("Enable Trace");
  const broker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  const saved = () => broker.evaluate((key) => chrome.storage.local.get(key), "multiIflowManager:" + china + ":trace:Refund");
  expect(await saved()).toEqual({});

  // A 429 from the SAP monitoring channel must also prevent further writes.
  for (const key of ["Orders", "Audit", "Invoice"]) {
    state.runtime.get(key).Status = "STARTED";
    state.levels.set(key, "INFO");
  }
  await btn("Refresh").click();
  await expect(btn("Refresh")).toBeEnabled();
  for (const key of ["Orders", "Audit", "Invoice"]) await manager.getByLabel("Select " + key, { exact: true }).check();
  state.faults[level] = 429;
  await start("Enable Trace");
  await expect(btn("Refresh")).toBeEnabled();
  await expect(manager.locator("tbody")).toContainText("Rate limited");
  const attempts = state.requests.filter((s) => s === level).length;
  expect(attempts).toBeGreaterThanOrEqual(1);
  expect(attempts).toBeLessThanOrEqual(2);
  await expect(status).toContainText(attempts + " failed · 0 unconfirmed · " + (4 - attempts) + " stopped");
  expect(state.changes).toEqual([]);
  expect(await saved()).toEqual({});
  const mark = state.requests.length;
  state.faults[level] = (route) => route.fulfill({ status: 302, headers: { Location: "/unexpected-redirect" } });
  await start("Enable Trace");
  await expect(btn("Refresh")).toBeEnabled({ timeout: 10000 });
  const sent = state.requests.slice(mark).filter((s) => s === level).length;
  console.log("Redirected Trace submissions", sent, await status.innerText());
  expect(sent).toBeGreaterThan(0);
  expect(sent).toBeLessThanOrEqual(2);
  await expect(status).toContainText("0 failed · " + sent + " unconfirmed · " + (4 - sent) + " stopped");
  await expect(manager.locator("tbody")).toContainText("Stopped · check SAP sign-in");
  expect(state.changes).toEqual([]);
  expect(state.requests.slice(mark)).not.toContain("GET /unexpected-redirect");
  state.faults = {};
  await open(china + "/shell/design/contentpackage/ERP?section=ARTIFACTS");
  const dialog = page.locator("main [role=dialog]");
  const cancel = dialog.locator(".cancel");
  await page.evaluate(() => {
    window.presses = [];
    document.querySelector("main").addEventListener("mouseup", (e) => {
      if (e.target.matches("button")) window.presses.push(e.target.dataset.id || e.target.innerText);
    });
  });
  let pages = 0;
  context.on("page", () => pages++);
  await stopBefore("Deploy", 1, true);
  expect(await page.evaluate(() => window.presses)).toEqual([]);
  await stopBefore("Deploy", 2, true);
  expect(await page.evaluate(() => window.presses)).toEqual(["Refund", "部署", "取消"]);
  await expect(dialog).toBeHidden();
  await cancel.evaluate((b) => (b.textContent = "Cancel"));
  await stopBefore("Deploy", 2, true);
  expect(await page.evaluate(() => window.presses.splice(0).slice(-3))).toEqual(["Refund", "部署", "Cancel"]);
  await expect(dialog).toBeHidden();

  // Denial, drift and unrelated UI during the second read. Reset the fixture
  // after each refusal, never use the extension to dismiss a foreign dialog.
  const diagnostics = {
    runtime: "Unexpected runtime profile",
    overlay: "Another SAP dialog",
    route: "Package route changed",
    "submit-disabled": "Deploy button remains disabled",
    "submit-replaced": "Deploy button removed",
    "profile-replaced": "Runtime profile control changed",
    "profile-duplicate": "Runtime profile control changed",
    "row-duplicate": "Ambiguous package row",
    "row-moved": "Package action moved",
    "dialog-replaced": "Deployment dialog closed or replaced",
    "target-changed": "Deployment target changed",
  };
  for (const mode of ["denied", "drift", "disabled", "multiple", "replaced", ...Object.keys(diagnostics)]) {
    let reads = 0;
    state.faults[runtime] = async (route) => {
      const current = state.runtime.get("Refund");
      if (++reads === 1) return route.fulfill({ json: { d: current } });
      await dialog.evaluate((el, mode) => {
        const cancel = el.querySelector(".cancel");
        const row = document.querySelector('button[data-id="Refund"]').closest("tr");
        const swap = (old) => {
          const replacement = old.cloneNode(true);
          old.replaceWith(replacement);
          window.restore = () => replacement.replaceWith(old);
          return replacement;
        };
        if (mode === "submit-replaced") swap(el.querySelector("button"));
        if (mode === "profile-replaced") swap(el.querySelector("input"));
        if (mode === "dialog-replaced") swap(el);
        if (mode === "target-changed") swap(el.querySelector("span")).textContent = "Deploy 'Other'";
        if (mode === "profile-duplicate" || mode === "row-duplicate") {
          const original = mode === "profile-duplicate" ? el.querySelector("input") : row;
          const copy = original.cloneNode(true);
          original.after(copy);
          window.restore = () => copy.remove();
        }
        if (mode === "row-moved") {
          const cell = row.querySelector("button").parentElement;
          const copy = swap(row);
          copy.lastElementChild.replaceWith(cell);
          window.restore = () => { row.append(cell); copy.replaceWith(row); };
        }
        if (mode === "disabled") cancel.setAttribute("aria-disabled", "true");
        if (mode === "multiple") el.append(cancel.cloneNode(true));
        if (mode === "replaced") cancel.replaceWith(cancel.cloneNode(true));
        if (mode === "runtime") el.querySelector("input").value = "other";
        if (mode === "overlay") el.insertAdjacentHTML("afterend", '<div role="alertdialog">User dialog</div>');
        if (mode === "route") history.pushState(null, "", "/shell/design/contentpackage/Other");
        if (mode === "submit-disabled") el.querySelector("button").setAttribute("aria-disabled", "true");
      }, mode);
      if (mode === "drift") return route.fulfill({ json: { d: { ...current, Version: "changed" } } });
      if (diagnostics[mode]) return route.fulfill({ json: { d: current } });
      state.expectedErrors.add(route.request().url());
      return route.fulfill({ status: 403 });
    };
    await start("Deploy");
    await expect(status).toContainText("0 succeeded · 1 failed · 0 unconfirmed");
    const safe = mode === "denied" || mode === "drift";
    expect(await page.evaluate(() => window.presses.splice(0)), mode).toEqual(safe ? ["Refund", "部署", "Cancel"] : ["Refund", "部署"]);
    await expect(dialog).toBeVisible({ visible: !safe });
    await expect(manager.locator("tbody")).toContainText(safe ? (mode === "denied" ? "Access denied" : "Runtime changed") : "Check the SAP dialog");
    if (diagnostics[mode]) await expect(manager.locator("tbody")).toContainText(diagnostics[mode]);
    expect(state.serial).toEqual([]);
    await page.evaluate(() => { window.restore?.(); delete window.restore; });
    await dialog.evaluate((el) => {
      el.hidden = true;
      el.querySelector("input").value = "iflmap";
      el.querySelectorAll("[aria-disabled]").forEach((b) => b.removeAttribute("aria-disabled"));
      el.querySelectorAll(".cancel").forEach((b, i) => {
        if (i) b.remove();
      });
      document.querySelector("main [role=alertdialog]")?.remove();
      history.replaceState(null, "", "/shell/design/contentpackage/ERP?section=ARTIFACTS");
    });
    console.log("Local confirmation checked", mode);
  }
  expect(pages).toBe(0);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  console.log("No writes after Stop, no stale baseline, rate limit observed.");
} finally {
  await context.close();
}
