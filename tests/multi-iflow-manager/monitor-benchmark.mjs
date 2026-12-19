// Offline extension test. Count requests for twelve flows in the same package.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { overview } from "./tenant.mjs";
import { china, chinaShell, ops } from "./china.mjs";

const { context, page, state, errors, id } = await launch();
try {
  state.direct = true;
  const ids = Array.from({ length: 12 }, (_, i) => "Bench-" + i);
  const before = new Map();
  for (const [index, key] of ids.entries()) {
    const level = index % 2 ? "ERROR" : "INFO";
    before.set(key, level);
    state.designs.push({ Id: key, Name: key, PackageId: "ERP", Version: "1.2.0" });
    state.runtime.set(key, { ...state.runtime.get("Refund"), Id: key });
    state.levels.set(key, level);
  }
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  await expect(modal.locator("tbody tr")).toHaveCount(17);
  await modal.getByLabel("Search iFlows").fill("Bench-");
  await modal.getByLabel("Select filtered iFlows").check();
  let opened = 0;
  context.on("page", () => opened++);
  for (const action of ["Enable Trace", "Restore levels"]) {
    const start = state.requests.length;
    await modal.getByRole("button", { name: action, exact: true }).click();
    await modal.locator(".approve").click();
    await expect(modal.getByRole("status")).toContainText(action + " · 12 succeeded", { timeout: 30000 });
    for (const key of ids) expect(state.levels.get(key)).toBe(action === "Enable Trace" ? "TRACE" : before.get(key));
    const requests = state.requests.slice(start);
    const count = (prefix) => requests.filter((p) => p.startsWith(prefix)).length;
    const workspace = count("GET /api/1.0/workspace/ws-ERP/");
    console.log(process.env.MIM_BROWSER, await modal.getByRole("status").innerText(), { workspace, total: requests.length });
    expect(workspace).toBeGreaterThanOrEqual(6);
    expect(workspace).toBeLessThanOrEqual(12);
    expect(count("GET " + ops + "sListCommand")).toBe(1);
    expect(count("GET /api/1.0/user")).toBe(1);
    expect(count("GET " + ops + "DetailCommand")).toBe(24);
    expect(count("GET /api/v1/IntegrationRuntimeArtifacts(")).toBe(24);
    expect(count("POST " + ops + "SetMplLogLevelCommand")).toBe(12);
    expect(opened).toBe(0);
    expect(errors).toEqual([]);
    expect(state.unexpected).toEqual([]);
  }
  // Deliberately keep the first package fetch open so the two workers overlap.
  // After its failure, the next pair must issue another read, not reuse the rejection.
  let reads = 0;
  const path = "/api/1.0/workspace/ws-ERP/artifacts/";
  const start = state.changes.length;
  state.faults["GET " + path] = async (route) => {
    if (++reads === 1) {
      state.expectedErrors.add(route.request().url());
      await new Promise((resolve) => setTimeout(resolve, 150));
      return route.fulfill({ status: 503 });
    }
    return chinaShell(route, state, path);
  };
  await modal.getByRole("button", { name: "Enable Trace", exact: true }).click();
  await modal.locator(".approve").click();
  await expect(modal.getByRole("status")).toContainText("10 succeeded · 2 failed", { timeout: 30000 });
  const traced = state.changes.slice(start).map(([key]) => key);
  expect(new Set(traced).size).toBe(10);
  expect(traced.length).toBe(10);
  expect(reads).toBeGreaterThan(1);
  await modal.getByRole("button", { name: "Restore levels", exact: true }).click();
  await expect(modal.locator(".multiIflowManager-review li").filter({ hasText: "No saved level" })).toHaveCount(2);
  await modal.locator(".approve").click();
  await expect(modal.getByRole("status")).toContainText("Restore levels · 10 succeeded · 2 failed", { timeout: 30000 });
  for (const key of ids) expect(state.levels.get(key)).toBe(before.get(key));
  expect(state.changes.length - start).toBe(20);
  expect(opened).toBe(0);
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
  console.log("Shared 503 affected two rows. All ten successful changes restored, no extra writes.");
  // Verify mixed expiry in one batch. Only a fresh, successful read may
  // retire a baseline, and only for the corresponding deployment.
  state.faults = {};
  const action = async (name, summary) => {
    await modal.getByRole("button", { name, exact: true }).click();
    if (name !== "Read log levels") await modal.locator(".approve").click();
    await expect(modal.getByRole("status")).toContainText(name + " · " + summary, { timeout: 30000 });
  };
  await action("Enable Trace", "12 succeeded");
  const offset = state.changes.length;
  for (const key of ids.slice(0, 6)) state.levels.set(key, before.get(key));
  state.levels.set(ids[6], "DEBUG");
  state.mismatch = true;
  await action("Read log levels", "0 succeeded · 12 failed");
  state.mismatch = false;
  const review = modal.locator(".multiIflowManager-review");
  await modal.getByRole("button", { name: "Restore levels", exact: true }).click();
  await expect(review.locator("li").filter({ hasText: /Restore (INFO|ERROR)/ })).toHaveCount(12);
  await review.locator(".deny").click();
  await action("Read log levels", "12 succeeded");
  await expect(modal.locator("tbody tr").filter({ hasText: "Back to original level" })).toHaveCount(6);
  await expect(modal.locator("tbody tr").filter({ hasText: "Restore to" })).toHaveCount(5);
  await action("Restore levels", "5 succeeded · 7 failed");
  expect(state.changes.slice(offset).sort()).toEqual(
    ids
      .slice(7)
      .map((key) => [key, before.get(key)])
      .sort()
  );
  for (const key of ids) expect(state.levels.get(key)).toBe(key === ids[6] ? "DEBUG" : before.get(key));
  expect(opened).toBe(0);
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
  console.log("Six expired, one external DEBUG preserved, five restored. No extra writes or tabs.");
} finally {
  await context.close();
}
