// Exercise long, wrapping names in a real extension. A click must land on the
// same row after scrolling, even when other rows have never been visible.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china } from "./china.mjs";
import { overview } from "./tenant.mjs";

const { context, page, state, id, errors } = await launch();
try {
  for (let i = 0; i < 252; i++) {
    const key = "Flow-" + String(i).padStart(3, "0");
    state.designs.push({
      Id: key,
      Name: key + " Purchase order reconciliation and shipment tracking".repeat(i % 4),
      PackageId: i % 2 ? "Sales" : "ERP",
      Version: "1.0.1",
    });
  }
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  const modal = page.locator(".multiIflowManager");
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  await expect(modal.locator("tbody tr")).toHaveCount(257);
  const selected = modal.locator("tbody input:checked");
  const ids = () => selected.evaluateAll((nodes) => nodes.map((el) => el.getAttribute("aria-label").slice(7)).sort());
  const btn = (name) => modal.getByRole("button", { name, exact: true });
  const targets = ["Flow-013", "Flow-223", "Flow-050", "Flow-181", "Flow-090", "Flow-151", "Flow-002", "Flow-249"];
  for (const [width, height] of [
    [1410, 880],
    [810, 630],
    [1920, 1000],
  ]) {
    await page.setViewportSize({ width, height });
    await btn("Refresh").click();
    await expect(btn("Refresh")).toBeEnabled();
    // Check the target center before and after the browser processes the scroll.
    const shifts = await modal.evaluate(async (root, targets) => {
      const moved = [];
      for (const id of targets) {
        const check = root.querySelector('input[aria-label="Select ' + id + '"]');
        check.scrollIntoView({ block: "center", inline: "nearest" });
        const before = check.getBoundingClientRect();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const after = check.getBoundingClientRect();
        if (Math.abs(after.y - before.y) > 1) moved.push([id, Math.round(after.y - before.y)]);
      }
      return moved;
    }, targets);
    console.log(process.env.MIM_BROWSER, width, "moved targets", shifts);
    expect(shifts).toEqual([]);
    await btn("Refresh").click();
    await expect(btn("Refresh")).toBeEnabled();
    const expected = [];
    for (const target of targets) {
      const control = modal.getByRole("checkbox", { name: "Select " + target, exact: true });
      await control.check({ timeout: 4000 });
      expected.push(target);
      expect(await ids()).toEqual([...expected].sort());
      await expect(modal.getByLabel("Selected only", { exact: true })).not.toBeChecked();
    }
    await btn("Deploy").click();
    const review = modal.locator(".multiIflowManager-review li");
    await expect(review).toHaveCount(expected.length);
    for (const [i, target] of expected.entries()) await expect(review.nth(i)).toContainText(" / " + target);
    const panel = modal.locator(".multiIflowManager-review");
    await expect(panel.locator(".deny")).toBeFocused();
    await expect(panel.locator(".multiIflowManager-scope")).toBeInViewport({ ratio: 1 });
    await expect(panel.locator("h3")).toBeInViewport({ ratio: 1 });
    await expect(panel.locator(".approve")).toBeInViewport({ ratio: 1 });
    await modal.locator(".deny").click();
    if (width === 810) {
      for (const [w, h] of [[680, 460], [560, 380]]) {
        await page.setViewportSize({ width: w, height: h });
        await btn("Deploy").click();
        await expect(panel.locator(".deny")).toBeFocused();
        for (const selector of ["h3", ".multiIflowManager-scope", ".deny", ".approve"]) {
          await expect(panel.locator(selector)).toBeInViewport({ ratio: 1 });
        }
        await page.keyboard.press("Shift+Tab");
        await expect(panel.getByLabel("Wait for start")).toBeFocused();
        await expect(review.last()).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
        await expect(btn("Deploy")).toBeFocused();
        expect(await ids()).toEqual([...expected].sort());
      }
      console.log("Short review scope, keyboard and cancel passed.");
      await page.setViewportSize({ width, height });
    }
    await btn("Clear").click();
    expect(await ids()).toEqual([]);
  }
  // Narrow the current selection without editing the saved group. A full
  // reopen must restore its original IDs, their order, and the default filter state.
  const [first, second] = targets;
  for (const id of [first, second]) await modal.getByLabel("Select " + id, { exact: true }).check();
  await btn("Save as group").click();
  await modal.getByLabel("Group name").fill("Review scope");
  await modal.locator(".approve").click();
  await expect(modal.getByRole("status")).toContainText("Group saved");
  await modal.getByLabel("Search iFlows").fill(second);
  await btn("Deselect hidden (1)").click();
  await expect(modal.locator(".actions strong")).toHaveText("1 selected");
  await expect(modal).toContainText("Selection differs from the saved group");
  await btn("Reset filters").click();
  expect(await ids()).toEqual([second]);
  await btn("Close").click();
  await expect(modal).toHaveCount(0);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click();
  await modal.getByLabel("Saved group", { exact: true }).selectOption("Review scope");
  expect(await ids()).toEqual([first, second].sort());
  await expect(modal.getByLabel("Selected only", { exact: true })).not.toBeChecked();
  await btn("Deploy").click();
  const saved = modal.locator(".multiIflowManager-review li");
  await expect(saved).toHaveCount(2);
  await expect(saved.first()).toContainText(" / " + first);
  await expect(saved.last()).toContainText(" / " + second);
  await modal.locator(".deny").click();
  console.log("Narrowed selection without changing the saved group or its deployment order.");
  expect(state.requests.filter((r) => !r.startsWith("GET "))).toEqual([]);
  expect(state.serial || []).toEqual([]);
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  console.log("24/24 selections and ordered reviews matched. No writes.");
} finally {
  await context.close();
}
