// Real extension, no tenant connections. Hold the runtime in STARTING to
// exercise backpressure when two different packages can submit work.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china } from "./china.mjs";
import { overview } from "./tenant.mjs";

const { context, page, state, errors, id } = await launch();
try {
  const keys = Array.from({ length: 10 }, (_, n) => "Queue-" + n);
  for (const [i, key] of keys.entries()) {
    state.designs.push({ Id: key, Name: key, PackageId: i % 2 ? "ERP" : "Sales", Version: "1.2.0" });
    state.runtime.set(key, { ...state.runtime.get("Refund"), Id: key });
  }
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  const btn = (name) => modal.getByRole("button", { name, exact: true });
  const feedback = modal.getByRole("status");
  const issues = modal.getByLabel("Issues only");
  const rows = modal.locator("tbody tr");
  await expect(rows).toHaveCount(15);
  const slow = process.argv.includes("--slow-start");
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  if (slow) {
    await worker.evaluate(() => {
      globalThis.heartbeats = [];
      chrome.runtime.onConnect.addListener((port) => {
        if (port.name !== "multiIflowManager:manager") return;
        const index = heartbeats.push(0) - 1;
        port.onMessage.addListener((message) => {
          if (message.ping) heartbeats[index]++;
        });
      });
    });
  }
  await modal.getByLabel("Search iFlows").fill("Queue-");
  await modal.getByLabel("Select filtered iFlows").check();
  const run = async () => {
    state.serial = [];
    state.holdStarts = true;
    await btn("Deploy").click();
    await expect(modal.getByLabel("Wait for start")).not.toBeChecked();
    await modal.locator(".approve").click();
    await expect.poll(() => state.serial.length, { timeout: 16000 }).toBeGreaterThanOrEqual(3);
  };
  // Wait for a second polling round from all three rows. The slower second
  // package must not admit a fourth row while all three starts are pending.
  const waitPolls = async () => {
    const watched = state.serial.slice(-3);
    const at = state.requests.length;
    await expect.poll(() => watched.every((key) => state.requests.slice(at).filter((r) => r === "GET /api/v1/IntegrationRuntimeArtifacts('" + key + "')").length >= 2), { timeout: 9000 }).toBe(true);
  };
  await run();
  await waitPolls();
  console.log(process.env.MIM_BROWSER, "before first verified start", state.serial);
  expect(state.serial).toHaveLength(3);
  await expect(feedback).toContainText("7 queued");
  await expect(rows.filter({ hasText: "Queued" })).toHaveCount(7);
  if (slow) {
    // Both reused pages must remain reachable during a long SAP start, even
    // though the manager, not those pages, now reads the runtime.
    const pulses = () => worker.evaluate(() => globalThis.heartbeats);
    await expect.poll(pulses, { timeout: 38000 }).toEqual([2, 2]);
    expect(state.serial).toHaveLength(3);
    expect(context.pages()).toHaveLength(3);
    console.log("Both idle pages retained during two heartbeat intervals.");
  }
  const released = state.serial[0];
  state.runtime.get(released).Status = "STARTED";
  await expect.poll(() => state.serial.length, { timeout: 6000 }).toBeGreaterThan(3);
  if (slow) await expect(rows.filter({ hasText: "Waiting for start…" })).toHaveCount(3);
  else await waitPolls();
  expect(state.serial).toHaveLength(4);
  await expect(feedback).toContainText("6 queued");
  // Both pages are reusable but idle while the manager checks three starts.
  await expect.poll(() => context.pages().length).toBe(3);
  await btn("Stop queue").click();
  // Reclaim them without waiting for any outstanding runtime to start.
  await expect.poll(() => context.pages().length, { timeout: 2500 }).toBe(1);
  await expect(btn("Stop queue")).toBeDisabled();
  await expect(rows.filter({ hasText: "Queued" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Stopped before submission" })).toHaveCount(6);
  await expect(feedback).toContainText("7 / 10 complete · 6 stopped · 3 still in progress");
  await expect(modal.getByLabel("Batch progress")).toHaveJSProperty("value", 7);
  expect(state.serial).toHaveLength(4);
  console.log("Reused pages closed before releasing pending starts.");
  for (const key of state.serial) state.runtime.get(key).Status = "STARTED";
  await expect(feedback).toContainText("4 succeeded · 0 failed · 0 unconfirmed · 6 stopped", { timeout: 9000 });
  await expect.poll(() => context.pages().length).toBe(1);
  expect(state.serial).toHaveLength(4);
  await issues.check();
  await expect(rows).toHaveCount(6);
  await expect(rows.filter({ hasText: "Stopped before submission" })).toHaveCount(6);
  await expect(modal.locator(".actions strong")).toHaveText("10 selected · 4 hidden");
  await btn("Deselect hidden (4)").click();
  await expect(modal.locator(".actions strong")).toHaveText("6 selected");
  await expect(modal.getByLabel("Selected only", { exact: true })).not.toBeChecked();
  await btn("Deploy").click();
  const review = modal.locator(".multiIflowManager-review li");
  const skipped = keys.filter((key) => !state.serial.includes(key));
  await expect(review).toHaveCount(skipped.length);
  for (const [i, key] of skipped.entries()) await expect(review.nth(i)).toContainText(" / " + key);
  await modal.locator(".deny").click();
  expect(state.serial).toHaveLength(4);
  await issues.uncheck();
  await btn("Clear").click();
  await modal.getByLabel("Select filtered iFlows").check();
  await run();
  // Change the identity after the manager observed the original deployment.
  await expect(rows.filter({ hasText: "Waiting for start…" })).toHaveCount(3);
  const [failed, replaced] = state.serial;
  state.runtime.get(failed).Status = "ERROR";
  state.runtime.get(replaced).DeployedOn = "2030-01-01T01:02:03.000Z";
  state.holdStarts = false;
  for (const key of state.serial.slice(2)) state.runtime.get(key).Status = "STARTED";
  await expect(feedback).toContainText("8 succeeded · 1 failed · 1 unconfirmed · 0 stopped", { timeout: 15000 });
  await expect.poll(() => context.pages().length).toBe(1);
  expect([...state.serial].sort()).toEqual(keys);
  for (const packageId of ["Sales", "ERP"]) {
    const group = keys.filter((key) => state.designs.find((d) => d.Id === key).PackageId === packageId);
    expect(state.serial.filter((key) => group.includes(key))).toEqual(group);
  }
  await issues.check();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Runtime ERROR" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Deployment changed" })).toHaveCount(1);
  await expect(btn("Deselect hidden (8)")).toBeVisible();
  await page.screenshot({ path: "test-results/mim/" + (process.env.MIM_BROWSER || "chromium") + "-queue.png" });
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
  console.log("One release admitted one new row. Stop and partial results verified. No duplicate writes.");
} finally {
  await context.close();
}
