// Synthetic 257-row inventory, reproducing the mix of started and inactive flows.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china, chinaShell, ops } from "./china.mjs";
import { overview } from "./tenant.mjs";

const { context, page, state, id, errors } = await launch();
try {
  state.direct = true;
  for (let i = 0; i < 252; i++) {
    const key = "Sample-" + i;
    state.designs.push({ Id: key, Name: key, PackageId: i % 2 ? "ERP" : "Sales", Version: "1.2.0" });
    if (i < 24) {
      state.runtime.set(key, { ...state.runtime.get("Refund"), Id: key });
      state.levels.set(key, "INFO");
    }
  }
  let peak = 0,
    active = 0,
    requests = 0;
  const detail = ops + "DetailCommand";
  state.faults["GET " + detail] = async (route) => {
    requests++;
    peak = Math.max(peak, ++active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 65));
      return await chinaShell(route, state, detail);
    } finally {
      active--;
    }
  };
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  const modal = page.locator(".multiIflowManager");
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const rows = modal.locator("tbody tr");
  const read = modal.getByRole("button", { name: "Read log levels", exact: true });
  const status = modal.getByRole("status");
  await expect(rows).toHaveCount(257);
  // Count cell content changes, excluding the checkbox disabled state.
  await modal.evaluate((root) => {
    const body = root.querySelector("tbody");
    const counts = { deployment: 0, log: 0, result: 0 };
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        const index = change.target.closest?.("td")?.cellIndex;
        if (index >= 3) counts[["deployment", "log", "result"][index - 3]]++;
      }
    });
    observer.observe(body, { childList: true, subtree: true });
    window.cellChanges = () => {
      const sample = { ...counts };
      for (const key of Object.keys(counts)) counts[key] = 0;
      return sample;
    };
  });
  let opened = 0;
  context.on("page", () => opened++);
  await modal.getByLabel("Select filtered iFlows").check();
  await read.click();
  await expect(status).toContainText("27 succeeded · 0 failed · 0 unconfirmed · 0 stopped · 230 skipped");
  await expect(rows.filter({ hasText: "Skipped · Not listed" })).toHaveCount(229);
  await expect(rows.filter({ hasText: "Skipped · ERROR" })).toHaveCount(1);
  await expect(modal.getByLabel("Issues only")).toBeHidden();
  expect(requests).toBe(27);
  expect(peak).toBe(5);
  expect(state.requests.filter((p) => p === "GET " + ops + "sListCommand")).toHaveLength(1);
  const first = await page.evaluate(() => window.cellChanges());
  console.log(process.env.MIM_BROWSER, await status.innerText(), { peak, requests, first });
  // A real denial must remain a failure, even in a batch with skipped rows.
  state.faults["GET " + ops + "sListCommand"] = 403;
  await read.click();
  await expect(status).toContainText("0 succeeded · 27 failed · 0 unconfirmed · 0 stopped · 230 skipped");
  const second = await page.evaluate(() => window.cellChanges());
  console.log("Repeated batch with refusal", second);
  expect(first.deployment + second.deployment).toBe(0);
  expect(first.log).toBeLessThanOrEqual(27 * 3);
  expect(second.log).toBe(27);
  expect(second.result).toBeLessThanOrEqual(27 * 3);
  await expect(rows.filter({ hasText: "Not read" }).filter({ hasText: "Access denied" })).toHaveCount(27);
  await modal.getByLabel("Issues only").check();
  await expect(rows).toHaveCount(27);
  await expect(rows.filter({ hasText: "Access denied" })).toHaveCount(27);
  expect(requests - 27).toBeLessThanOrEqual(3);
  expect(state.requests.filter((p) => p === "GET " + ops + "sListCommand")).toHaveLength(2);
  await modal.getByRole("button", { name: "Clear", exact: true }).click();
  await modal.getByRole("button", { name: "Reset filters" }).click();
  await modal.getByLabel("Select Ship", { exact: true }).check();
  const start = state.requests.length;
  await read.click();
  await expect(status).toContainText("0 succeeded · 0 failed · 0 unconfirmed · 0 stopped · 1 skipped");
  expect(state.requests.slice(start).filter((p) => p.includes(ops) || p.includes("/api/"))).toEqual([]);
  state.faults["GET /api/v1/IntegrationRuntimeArtifacts"] = 403;
  await modal.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(rows).toHaveCount(257);
  await expect(rows.filter({ hasText: "Unknown" })).toHaveCount(257);
  await expect(modal).toContainText("Runtime status unavailable");
  await expect(read).toBeDisabled();
  await expect(rows.filter({ hasText: "Unknown" })).toHaveCount(257);
  expect(state.requests.filter((p) => !p.startsWith("GET "))).toEqual([]);
  expect(state.changes).toEqual([]);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  expect(opened).toBe(0);
  console.log("Denials separated from skipped rows, no monitor requests for an all-skipped selection.");
} finally {
  await context.close();
}
