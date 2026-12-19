// The manager tab is an existing package. It must not displace a prepared
// remote package unless it actually needs an inactive tab of its own.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china } from "./china.mjs";

const { context, page, state, errors, id } = await launch();
try {
  state.packages.push({ Id: "Logistics", Name: "Logistics" });
  state.designs.push({ Id: "Dispatch", Name: "Dispatch goods", PackageId: "Logistics", Version: "1.2.0" });
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  const url = china + "/shell/design/contentpackage/ERP?section=ARTIFACTS";
  await page.goto(url);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const manager = page.locator(".multiIflowManager");
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  await worker.evaluate(() => {
    const active = new Set();
    globalThis.audit = { peak: 0, interruptions: 0, created: 0 };
    chrome.tabs.onCreated.addListener((tab) => {
      active.add(tab.id);
      audit.created++;
      audit.peak = Math.max(audit.peak, active.size);
      if (tab.active) audit.interruptions++;
    });
    chrome.tabs.onRemoved.addListener((id) => active.delete(id));
    chrome.tabs.onActivated.addListener(() => audit.interruptions++);
    chrome.windows.onCreated.addListener(() => audit.interruptions++);
  });
  const visits = [];
  context.on("request", (req) => {
    if (req.isNavigationRequest() && req.url().includes("/shell/design/contentpackage/")) visits.push(new URL(req.url()).pathname.split("/").at(-1));
  });
  const run = async (ids, expected) => {
    const prior = await worker.evaluate(() => audit.created);
    visits.length = 0;
    state.serial = [];
    for (const key of ids) await manager.getByLabel("Select " + key, { exact: true }).check();
    await manager.getByRole("button", { name: "Deploy", exact: true }).click();
    await manager.getByLabel("Wait for start").check();
    expect(visits).toHaveLength(0);
    await manager.locator(".approve").click();
    await expect(manager.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled({ timeout: 30000 });
    const status = await manager.getByRole("status").innerText();
    await expect.poll(() => context.pages().length).toBe(1);
    const audit = await worker.evaluate(() => globalThis.audit);
    console.log(process.env.MIM_BROWSER, status, visits, audit);
    expect(status).toContain(ids.length + " succeeded · 0 failed · 0 unconfirmed");
    expect(state.serial).toEqual(ids);
    expect(visits.sort()).toEqual(expected.sort());
    expect(audit.created - prior).toBe(expected.length);
    expect(audit.peak).toBe(2);
    expect(audit.interruptions).toBe(0);
    expect(page.url()).toBe(url);
    expect(errors).toEqual([]);
    expect(state.unexpected).toEqual([]);
    for (const key of ids) await manager.getByLabel("Select " + key, { exact: true }).uncheck();
  };
  await run(["Orders", "Dispatch", "Refund", "Ship"], ["Sales", "Logistics"]);
  const alternating = ["Orders", "Refund", "Dispatch", "Ship"];
  await run(alternating, ["Sales", "Logistics"]);
  // An unrelated SAP dialog blocks local submission. Leave it untouched and
  // give its fallback page the slot of the more distant package.
  await page.evaluate(() => {
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.textContent = "Unrelated dialog";
    document.querySelector("main").append(overlay);
  });
  await run(alternating, ["Sales", "ERP", "Logistics", "Sales"]);
  await expect(page.getByText("Unrelated dialog")).toBeVisible();
} finally {
  await context.close();
}
