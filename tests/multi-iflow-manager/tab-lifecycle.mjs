// Repeat concurrent inactive monitor page loads in a synthetic OData tenant.
// Every cycle must finish, keep the active page and release all temporary tabs.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { east, overview } from "./tenant.mjs";

const { context, page, state, errors, id } = await launch();
try {
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(east + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  const status = modal.getByRole("status");
  for (const key of ["Orders", "Refund", "Audit"]) await modal.getByLabel("Select " + key, { exact: true }).check();
  let loaded = 0;
  context.on("request", (req) => {
    if (req.isNavigationRequest() && req.url().includes("/shell/monitoring/Artifacts/")) loaded++;
  });
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  await worker.evaluate(() => {
    globalThis.switches = 0;
    chrome.tabs.onActivated.addListener(() => switches++);
    chrome.windows.onCreated.addListener(() => switches++);
  });
  const cycles = 12;
  for (let i = 1; i <= cycles; i++) {
    await modal.getByRole("button", { name: "Read log levels" }).click();
    await expect(status).toContainText("0 / 3 complete");
    try {
      await expect(status).toContainText("3 succeeded · 0 failed · 0 unconfirmed", { timeout: 15000 });
    } catch (error) {
      console.error({ cycle: i, loaded, pages: context.pages().map((p) => (p.url() === "about:blank" ? "blank" : new URL(p.url()).pathname.split("/").slice(1, 4))) });
      throw error;
    }
    await expect.poll(() => context.pages().length).toBe(1);
    expect(loaded).toBe(i * 3);
  }
  expect(await worker.evaluate(() => globalThis.switches)).toBe(0);
  expect(state.writes).toEqual([]);
  expect(state.changes).toEqual([]);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  console.log(cycles, "cycles,", loaded, "monitor tabs opened and released. No writes or focus changes.");
} finally {
  await context.close();
}
