// Observe browser navigation and submission order independently of SAP's build time.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china } from "./china.mjs";
import { overview } from "./tenant.mjs";

const { context, page, state, errors, id } = await launch();
try {
  const keys = ["Orders", "Refund", "Dispatch"];
  state.packages.push({ Id: "Logistics", Name: "Logistics" });
  state.designs.push({ Id: keys[2], Name: "Dispatch", PackageId: "Logistics", Version: "1.2.0" });
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  const button = (name) => modal.getByRole("button", { name, exact: true });
  const status = modal.getByRole("status");
  const navigations = [];
  const submissions = [];
  context.on("request", (req) => {
    if (req.isNavigationRequest() && req.url().includes("/shell/design/contentpackage/")) navigations.push(Date.now());
  });
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  await worker.evaluate(() => {
    globalThis.interruptions = 0;
    chrome.tabs.onCreated.addListener((tab) => {
      if (tab.active) interruptions++;
    });
    chrome.tabs.onActivated.addListener(() => interruptions++);
    chrome.windows.onCreated.addListener(() => interruptions++);
  });
  state.serial = [];
  state.onSubmit = () => submissions.push(Date.now());
  for (const key of keys) await modal.getByLabel("Select " + key, { exact: true }).check();
  await button("Deploy").click();
  expect(navigations).toHaveLength(0);
  const start = Date.now();
  await modal.locator(".approve").click();
  await expect(status).toContainText("3 succeeded · 0 failed · 0 unconfirmed", { timeout: 20000 });
  await expect.poll(() => context.pages().length).toBe(1);
  expect([...state.serial].sort()).toEqual([...keys].sort());
  expect(navigations).toHaveLength(3);
  const details = await modal.locator('tbody td[title^="Page access "]').evaluateAll((cells) => cells.map((cell) => cell.title));
  expect(details).toHaveLength(3);
  for (const timing of details) expect(timing).toMatch(/^Page access [\d.]+ s · Find row [\d.]+ s · Open controls [\d.]+ s · Final check [\d.]+ s$/);
  console.log("Preparation detail", details);
  const firstWave = navigations.filter((t) => t <= submissions[0]).length;
  console.log(process.env.MIM_BROWSER, await status.innerText(), {
    firstWave,
    firstSubmitMs: submissions[0] - start,
    spreadMs: submissions.at(-1) - submissions[0],
  });
  expect(firstWave).toBe(3);
  // Disable before the first heartbeat on a newly opened page. The broker
  // must release the job immediately, without a write or a three-minute wait.
  await button("Clear").click();
  await modal.getByLabel("Select Refund", { exact: true }).check();
  await button("Deploy").click();
  const navigation = context.waitForEvent("request", (r) => r.isNavigationRequest() && r.url().includes("/shell/design/contentpackage/"));
  await modal.locator(".approve").click();
  await navigation;
  await worker.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": false }));
  await expect.poll(() => context.pages().length).toBe(1);
  await expect(modal).toHaveCount(0);
  await expect.poll(() => worker.evaluate(() => [chrome.runtime.onMessage.hasListeners(), chrome.tabs.onRemoved.hasListeners(), chrome.storage.onChanged.hasListeners()])).toEqual([false, false, false]);
  await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held.filter((lock) => lock.name.endsWith(":batch")).length)).toBe(0);
  expect(submissions).toHaveLength(3);
  console.log("Deactivation during navigation released the page without submitting.");
  expect(await worker.evaluate(() => globalThis.interruptions)).toBe(0);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
} finally {
  await context.close();
}
