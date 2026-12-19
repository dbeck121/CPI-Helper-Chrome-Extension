// Real extension with an offline immediate-start fixture. Ordered writes must
// remain serial even when the next approved package is already loading.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { overview } from "./tenant.mjs";
import { china } from "./china.mjs";

const { context, page, state, errors, id } = await launch();
try {
  const ids = ["Refund", "Orders", "Invoice", "Ship", "Audit"];
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const manager = page.locator(".multiIflowManager");
  for (const key of ids) await manager.getByLabel("Select " + key, { exact: true }).check();
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  await worker.evaluate(() => {
    const active = new Set();
    globalThis.audit = { created: 0, peak: 0, interruptions: 0, agents: [] };
    chrome.tabs.onCreated.addListener((tab) => {
      active.add(tab.id);
      audit.created++;
      audit.peak = Math.max(audit.peak, active.size);
      if (tab.active) audit.interruptions++;
    });
    chrome.tabs.onRemoved.addListener((tabId) => active.delete(tabId));
    chrome.tabs.onActivated.addListener(() => audit.interruptions++);
    chrome.windows.onCreated.addListener(() => audit.interruptions++);
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name === "multiIflowManager:agent") audit.agents.push(Date.now());
    });
  });
  const navigations = [];
  context.on("request", (req) => {
    if (req.isNavigationRequest() && req.url().includes("/shell/design/contentpackage/")) navigations.push(Date.now());
  });
  state.serial = [];
  await manager.getByRole("button", { name: "Deploy", exact: true }).click();
  await manager.getByLabel("Wait for start").check();
  expect(navigations).toHaveLength(0);
  await manager.locator(".approve").click();
  await expect(manager.getByRole("status")).toContainText("5 succeeded", { timeout: 60000 });
  await expect.poll(() => context.pages().length).toBe(1);
  const audit = await worker.evaluate(() => globalThis.audit);
  const readyMs = audit.agents.map((t, i) => t - navigations[i]);
  console.log(process.env.MIM_BROWSER, await manager.getByRole("status").innerText(), { ...audit, agents: readyMs });
  expect(audit.interruptions).toBe(0);
  expect(audit.created).toBe(2);
  expect(audit.peak).toBe(2);
  expect(readyMs).toHaveLength(2);
  expect(state.serial).toEqual(ids);
  for (const key of ids) expect(state.runtime.get(key)).toMatchObject({ Id: key, Version: "1.2.0", Status: "STARTED" });
  const begin = async () => {
    state.serial = [];
    await manager.getByRole("button", { name: "Deploy", exact: true }).click();
    await manager.getByLabel("Wait for start").check();
    await manager.locator(".approve").click();
  };
  const checkDone = async (result, expected) => {
    await expect(manager.getByRole("status")).toContainText(result, { timeout: 30000 });
    await expect.poll(() => context.pages().length).toBe(1);
    expect(state.serial).toEqual(expected);
    expect(await worker.evaluate(() => globalThis.audit.interruptions)).toBe(0);
    expect(errors).toEqual([]);
    expect(state.unexpected).toEqual([]);
  };
  // Hold the first start until both pages have joined. The second page has
  // no job and must not deploy even though its controls are already visible.
  state.holdFirst = true;
  await begin();
  await expect(manager.getByText("Waiting for start…", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect.poll(() => worker.evaluate(() => globalThis.audit.agents.length)).toBe(4);
  expect(state.serial).toEqual(["Refund"]);
  await manager.getByRole("button", { name: "Stop queue", exact: true }).click();
  await expect.poll(() => context.pages().length, { timeout: 2500 }).toBe(1);
  await expect(manager.getByText("Waiting for start…", { exact: true })).toBeVisible();
  await expect(manager.locator("tbody tr").filter({ hasText: "Stopped before submission" })).toHaveCount(4);
  await expect(manager.getByRole("status")).toContainText("4 / 5 complete · 4 stopped · 1 still in progress");
  state.runtime.get("Refund").Status = "STARTED";
  state.holdFirst = false;
  await checkDone("1 succeeded · 0 failed · 0 unconfirmed · 4 stopped", ["Refund"]);
  // Refuse the first confirmation before any write, then lose the runtime
  // readback after a single write. Neither may release a dependent deployment.
  state.wrongProfile = true;
  await begin();
  await checkDone("0 succeeded · 1 failed · 0 unconfirmed · 4 stopped", []);
  await expect(manager.locator("tbody tr").filter({ hasText: "previous start not verified" })).toHaveCount(4);
  state.wrongProfile = false;
  let reads = 0;
  state.faults["GET /api/v1/IntegrationRuntimeArtifacts('Refund')"] = (route) => {
    if (++reads === 1) return route.fulfill({ json: { d: state.runtime.get("Refund") } });
    state.expectedErrors.add(route.request().url());
    return route.fulfill({ status: 503 });
  };
  await begin();
  await checkDone("0 succeeded · 0 failed · 1 unconfirmed · 4 stopped", ["Refund"]);
  expect(reads).toBe(2);
  console.log("Verified stop, rejected target and lost readback. No dependent writes.");
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
} finally {
  await context.close();
}
