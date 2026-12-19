// SAP can reveal an existing menu or enable the final action without
// inserting any nodes. Measure the response to each control independently.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china } from "./china.mjs";

const { context, page, state, errors, id } = await launch();
try {
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + "/shell/design/contentpackage/ERP?section=ARTIFACTS");
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  await modal.getByLabel("Select Refund", { exact: true }).check();
  await page.evaluate(() => {
    const table = document.querySelector("main table");
    const menu = document.querySelector(".sapMActionSheet");
    const dialog = document.querySelector("main [role=dialog]");
    const deploy = menu.querySelector("button");
    const submit = dialog.querySelector("button");
    const open = table.onmouseup;
    const choose = deploy.onmouseup;
    const send = submit.onmouseup;
    window.samples = [];
    table.onmouseup = (event) => {
      open(event);
      menu.hidden = true;
      const sample = { start: performance.now() };
      samples.push(sample);
      setTimeout(() => {
        sample.menu = performance.now();
        menu.hidden = false;
      }, 35);
    };
    deploy.onmouseup = (event) => {
      const sample = samples.at(-1);
      sample.choose = performance.now();
      choose(event);
      submit.setAttribute("aria-disabled", "true");
      setTimeout(() => {
        sample.enabled = performance.now();
        submit.setAttribute("aria-disabled", "false");
      }, 35);
    };
    submit.onmouseup = (event) => {
      samples.at(-1).sent = performance.now();
      return send(event);
    };
  });
  state.serial = [];
  for (let i = 0; i < 5; i++) {
    await modal.getByRole("button", { name: "Deploy", exact: true }).click();
    await modal.locator(".approve").click();
    await expect(modal.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
    await expect(modal.getByRole("status")).toContainText("1 succeeded · 0 failed");
  }
  const results = await page.evaluate(() => samples.map((s) => [s.choose - s.menu, s.sent - s.enabled, s.sent - s.start].map(Math.round)));
  const medians = [0, 1, 2].map((i) => results.map((r) => r[i]).sort((a, b) => a - b)[2]);
  console.log("Median ms [menu ready to click, enabled to submit including checks, total]", medians);
  expect(results).toHaveLength(5);
  for (const [menu, submit] of results) {
    expect(menu).toBeGreaterThanOrEqual(0);
    expect(submit).toBeGreaterThanOrEqual(0);
  }
  expect(state.serial).toEqual(Array(5).fill("Refund"));
  expect(context.pages()).toHaveLength(1);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  const result = modal.locator("tbody tr").filter({ hasText: "Refund" }).locator("td").last();
  await expect(result).toHaveAttribute("title", /Page access [\d.]+ s · Find row [\d.]+ s · Open controls [\d.]+ s · Final check [\d.]+ s/);
  const sum = (await result.getAttribute("title")).match(/[\d.]+(?= s)/g).reduce((total, val) => total + Number(val), 0);
  const total = Number((await result.innerText()).match(/Prepare ([\d.]+) s/)[1]);
  expect(Math.abs(total - sum)).toBeLessThan(0.026);
  state.direct = true;
  await modal.getByRole("button", { name: "Read log levels", exact: true }).click();
  await expect(modal.getByRole("status")).toContainText("Read log levels · 1 succeeded");
  await expect(result).toHaveAttribute("title", "");
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
  expect(medians[0]).toBeLessThan(120);
  expect(medians[1]).toBeLessThan(120);
} finally {
  await context.close();
}
