// The standard package dialog can close before the new runtime is published.
// Never infer deployment success from that dialog or submit the same iFlow twice.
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
  const status = modal.getByRole("status");
  const button = (name) => modal.getByRole("button", { name, exact: true });
  const dialog = page.locator("main [role=dialog]");
  await modal.getByLabel("Select Refund", { exact: true }).check();
  const runtime = "GET /api/v1/IntegrationRuntimeArtifacts('Refund')";
  let extraPages = 0;
  context.on("page", () => extraPages++);
  state.serial = [];
  // SAP can recycle a table row while the deployment confirmation remains open.
  // The old button stays connected and the dialog still names the approved flow.
  const title = page.locator('tr:has(button[data-id="Refund"]) .sapMObjectIdentifierTitle');
  const originalName = await title.textContent();
  await dialog.evaluate(() => {
    document.querySelector(".sapMActionSheet button").addEventListener("mouseup", () => {
      document.querySelector('button[data-id="Refund"]').closest("tr").querySelector("span").textContent = "Rebound";
    }, { once: true });
  });
  await button("Deploy").click();
  await modal.locator(".approve").click();
  await expect(button("Refresh")).toBeEnabled();
  expect(state.serial).toEqual([]);
  await expect(status).toContainText("1 failed");
  await expect(title).toHaveText("Rebound");
  await title.evaluate((el, name) => { el.textContent = name; }, originalName);
  await dialog.evaluate((el) => { el.hidden = true; });
  console.log("Rebound row · zero submissions");
  // Keep the mock deployment operation intact, varying only the lifetime of the control.
  await dialog.evaluate((el) => {
    const submit = el.querySelector("button");
    const original = submit.onmouseup;
    submit.onmouseup = async () => {
      await original();
      if (el.dataset.test === "delayed") {
        el.hidden = false;
        setTimeout(() => {
          el.hidden = true;
        }, 65);
      } else if (el.dataset.test === "linger") el.hidden = false;
      else if (el.dataset.test === "remove") {
        el.hidden = false;
        setTimeout(() => el.remove(), 40);
      }
    };
  });
  for (const mode of ["immediate", "settle", "delayed", "linger", "lost", "remove"]) {
    state.serial = [];
    const before = state.runtime.get("Refund");
    await dialog.evaluate((el, mode) => {
      el.dataset.test = mode;
      el.hidden = true;
    }, mode);
    let baselineReads = 0;
    let readbacks = 0;
    state.faults[runtime] = async (route) => {
      const current = state.runtime.get("Refund");
      if (current === before) {
        if (++baselineReads === 2 && mode === "settle") {
          await dialog.locator("button").first().evaluate((button) => {
            button.disabled = true;
            setTimeout(() => { button.disabled = false; }, 320);
          });
        }
        return route.fulfill({ json: { d: before } });
      }
      readbacks++;
      if (mode === "lost") {
        state.expectedErrors.add(route.request().url());
        return route.fulfill({ status: 503 });
      }
      return route.fulfill({ json: { d: readbacks === 1 ? before : current } });
    };
    await button("Deploy").click();
    await modal.locator(".approve").click();
    await expect(button("Refresh")).toBeEnabled();
    await expect(status).toContainText(mode === "lost" ? "0 succeeded · 0 failed · 1 unconfirmed" : "1 succeeded · 0 failed · 0 unconfirmed");
    expect(state.serial).toEqual(["Refund"]);
    expect(baselineReads).toBe(mode === "settle" ? 3 : 2);
    expect(readbacks).toBe(mode === "lost" ? 1 : 2);
    expect(state.runtime.get("Refund").DeployedOn).not.toBe(before.DeployedOn);
    if (mode === "linger") await expect(dialog).toBeVisible();
    if (mode === "remove") await expect(dialog).toHaveCount(0);
    if (mode === "lost") {
      await button("Refresh").click();
      await expect(button("Refresh")).toBeEnabled();
    }
    console.log(mode, { readbacks, submissions: state.serial.length });
  }
  expect(extraPages).toBe(0);
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
} finally {
  await context.close();
}
