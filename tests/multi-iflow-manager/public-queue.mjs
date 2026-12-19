// Real extension and synthetic OData. Hold accepted builds independently of
// the browser so a sequential implementation cannot pass the first wave.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { east, overview } from "./tenant.mjs";

const { context, page, state, errors, id } = await launch();
try {
  const starts = [];
  context.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/api/v1/") && !path.includes("IntegrationRuntimeArtifacts")) starts.push(Date.now());
  });
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(east + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  const btn = (name) => modal.getByRole("button", { name, exact: true });
  const status = modal.getByRole("status");
  const deploy = async (ordered = false) => {
    await btn("Deploy").click();
    const strict = modal.getByLabel("Wait for start");
    await expect(strict).not.toBeChecked();
    if (ordered) await strict.check();
    await modal.locator(".approve").click();
  };
  const ids = ["Ship", "Refund", "Orders", "Invoice", "Audit"];
  for (const key of ids) await modal.getByLabel("Select " + key, { exact: true }).check();
  state.build = Object.fromEntries(ids.map((key) => [key, ["DEPLOYING"]]));
  await deploy();
  await expect(status).toContainText("2 queued", { timeout: 8000 });
  await expect.poll(() => state.tasks.size).toBe(3);
  expect([...state.tasks.values()].map((t) => t.id).sort()).toEqual(ids.slice(0, 3).sort());
  state.tasks.get("task-1").statuses = ["SUCCESS"];
  await expect.poll(() => state.tasks.size, { timeout: 8000 }).toBe(4);
  await btn("Stop queue").click();
  await expect(status).toContainText("2 / 5 complete · 1 stopped · 3 still in progress");
  await expect(modal.locator("tbody tr").filter({ hasText: "Audit" })).toContainText("Stopped before submission");
  for (const task of state.tasks.values()) task.statuses = ["SUCCESS"];
  await expect(status).toContainText("4 succeeded · 0 failed · 0 unconfirmed · 1 stopped", { timeout: 10000 });
  expect(state.writes).toHaveLength(4);
  expect(state.requests.filter((r) => r === "GET /api/v1/")).toHaveLength(1);
  expect(new Set(state.writes).size).toBe(4);
  for (let i = 10; i < starts.length; i++) {
    // Requests are observed outside the renderer. Allow transport jitter.
    expect(starts[i] - starts[i - 10]).toBeGreaterThanOrEqual(900);
  }
  expect(starts.length).toBeGreaterThan(10);
  console.log("Three concurrent builds, one refill, one stopped, one batch CSRF fetch.", starts.length, "paced requests");
  state.build = { Ship: ["FAIL"] };
  await deploy(true);
  await expect(status).toContainText("0 succeeded · 1 failed · 0 unconfirmed · 4 stopped");
  expect(state.writes.slice(4)).toEqual(["Deploy Ship"]);
  const post = "POST /api/v1/DeployIntegrationDesigntimeArtifact";
  for (const code of [429, 401]) {
    state.faults[post] = code;
    const before = state.requests.length;
    await deploy();
    await expect(btn("Refresh")).toBeEnabled({ timeout: 8000 });
    await expect(modal.locator("tbody")).toContainText(code === 429 ? "Rate limited" : "Session expired");
    const attempts = state.requests.slice(before).filter((r) => r === post).length;
    expect(attempts).toBeGreaterThan(0);
    expect(attempts).toBeLessThanOrEqual(3);
    await expect(status).toContainText(attempts + " failed · 0 unconfirmed · " + (5 - attempts) + " stopped");
    await expect(modal.locator("tbody tr").filter({ hasText: code === 429 ? "Stopped · SAP rate limit" : "Stopped · session expired" })).toHaveCount(2);
    expect(state.writes).toHaveLength(5);
  }
  state.faults[post] = (route) => route.fulfill({ status: 307, headers: { Location: "/unexpected-redirect" } });
  const mark = state.requests.length;
  await deploy();
  await expect(btn("Refresh")).toBeEnabled({ timeout: 10000 });
  const sent = state.requests.slice(mark).filter((r) => r === post).length;
  console.log("Redirected deployments", sent, await status.innerText());
  expect(sent).toBeGreaterThan(0);
  expect(sent).toBeLessThanOrEqual(3);
  await expect(status).toContainText("0 failed · " + sent + " unconfirmed · " + (5 - sent) + " stopped");
  await expect(modal.locator("tbody")).toContainText("Stopped · check SAP sign-in");
  expect(state.requests.slice(mark)).not.toContain("POST /unexpected-redirect");
  state.faults = {};
  state.build = {};
  state.afterDeploy = "STARTING";
  await btn("Clear").click();
  await modal.getByLabel("Select Refund", { exact: true }).check();
  const key = "GET /api/v1/IntegrationRuntimeArtifacts('Refund')";
  const original = state.runtime.get("Refund");
  let observations = 0;
  state.faults[key] = (route) => {
    const current = state.runtime.get("Refund");
    if (current !== original && ++observations > 1) {
      current.Status = "STARTED";
      current.DeployedOn = "/Date(2030000000000)/";
    }
    return route.fulfill({ json: { d: current } });
  };
  await btn("Deploy").click();
  await modal.locator(".approve").click();
  await expect(status).toContainText("0 succeeded · 0 failed · 1 unconfirmed", { timeout: 8000 });
  await expect(modal.locator("tbody")).toContainText("Deployment changed");
  expect(state.writes.slice(5)).toEqual(["Deploy Refund"]);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  console.log("Ordered rejection and session or rate limits stopped pending writes without retries.");
} finally {
  await context.close();
}
