// Measure the actual extension against a local, immediate-start SAP fixture.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { overview } from "./tenant.mjs";
import { china } from "./china.mjs";

const { context, page, state, errors } = await launch();
try {
  await page.locator("#__more_plugins").click();
  await page.locator('label[for="cpiHelper_popup_plugins-multiIflowManager"]').click();
  await page.locator(".cpiHelper_confirm_modal:visible .approve").click();
  const launcher = page.locator("#cpiHelperToolbarPlugin--multiIflowManager");
  await expect(launcher).toBeVisible({ timeout: 15000 });
  const current = process.argv.includes("--current");
  await page.goto(china + (current ? "/shell/design/contentpackage/ERP?section=ARTIFACTS" : overview));
  await launcher.click();
  const manager = page.locator(".multiIflowManager");
  const ids = ["Refund", "Invoice", "Audit"];
  for (const id of ids) await manager.getByLabel("Select " + id, { exact: true }).check();
  let tabs = 0;
  context.on("page", () => tabs++);
  for (let i = 0; i < 3; i++) {
    const before = tabs;
    state.serial = [];
    await manager.getByRole("button", { name: "Deploy", exact: true }).click();
    await manager.locator(".approve").click();
    const status = manager.getByRole("status");
    await expect(status).toContainText("3 succeeded", { timeout: 60000 });
    await expect.poll(() => context.pages().length).toBe(1);
    expect(state.serial).toEqual(ids);
    expect(tabs - before).toBe(current ? 0 : 1);
    expect(errors).toEqual([]);
    expect(state.unexpected).toEqual([]);
    console.log(process.env.MIM_BROWSER || "chromium", tabs - before, "package tabs", await status.innerText());
  }
} finally {
  await context.close();
}
