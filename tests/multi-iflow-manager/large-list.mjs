// Focused scroll regression. Run against the isolated fixture, never a signed-in profile.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { east, overview } from "./tenant.mjs";

const { context, page, state, id, errors } = await launch();
try {
  for (let index = 0; index < 500; index++) {
    state.designs.push({ Id: "Sample-" + index, Name: "Interface " + index, PackageId: "Sales", Version: "1.0.0" });
  }
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.setViewportSize({ width: 810, height: 630 });
  await page.goto(east + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  const click = (name) => modal.getByRole("button", { name, exact: true }).click();
  const search = modal.getByLabel("Search iFlows");
  const groups = modal.getByLabel("Saved group", { exact: true });
  const target = modal.getByLabel("Select Sample-499", { exact: true });
  await expect(modal.locator("tbody tr")).toHaveCount(505);
  await search.fill("sample-499");
  await target.check();
  await click("Reset filters");
  await click("Save as group");
  await modal.getByLabel("Group name").fill("Long list");
  await modal.locator(".approve").click();
  await expect(groups).toHaveValue("Long list");
  const reads = () => state.requests.filter((path) => path.includes(" /api/v1/")).length;
  const before = reads();
  for (let cycle = 0; cycle < 40; cycle++) {
    await click("Clear");
    await search.fill(cycle % 2 ? "sample-2" : "sample-499");
    await groups.selectOption("Long list");
    // Check after layout settles, without clicking or scrolling the target into view.
    const visible = await target.evaluate(async (control) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const table = control.closest("table");
      const rect = control.getBoundingClientRect();
      return control.checked && rect.height > 0 && rect.top >= table.tHead.getBoundingClientRect().bottom && rect.bottom <= table.parentElement.getBoundingClientRect().bottom;
    });
    expect(visible, "Selected item below sticky header on cycle " + (cycle + 1)).toBe(true);
  }
  expect(reads()).toBe(before);
  expect(state.writes).toEqual([]);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  console.log(process.env.MIM_BROWSER || "chromium", "505 rows, 40/40 visible, no additional inventory requests or writes");
} finally {
  await context.close();
}
