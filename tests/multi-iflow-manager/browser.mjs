import { chromium, expect } from "@playwright/test";
import { extensionDirectory } from "./distribution.mjs";
import { tenant, east, overview } from "./tenant.mjs";

export async function launch() {
  const root = await extensionDirectory();
  const chrome = process.env.MIM_BROWSER === "chrome";
  const context = await chromium.launchPersistentContext("", {
    channel: process.env.MIM_BROWSER || "chromium",
    ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
    headless: !process.env.MIM_HEADED,
    viewport: { width: 1410, height: 880 },
    serviceWorkers: "block",
    args: ["--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND", ...(chrome ? ["--enable-unsafe-extension-debugging"] : ["--disable-extensions-except=" + root, "--load-extension=" + root])],
  });
  try {
    const mock = tenant();
    const { state } = mock;
    const errors = [];
    const network = [];
    context.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const entry = msg.text() + " @ " + msg.location().url;
      if (/^Failed to load resource:/.test(entry) && state.expectedErrors.has(msg.location().url)) network.push(entry);
      else errors.push(entry);
    });
    context.on("weberror", (e) => errors.push(e.error().stack));
    await context.route(/^https?:/, mock.route);
    if (chrome) {
      // Chrome ignores --load-extension. Load only our project in this disposable, offline profile.
      const session = await context.browser().newBrowserCDPSession();
      await session.send("Extensions.loadUnpacked", { path: root });
      await session.detach();
    }
    await context.exposeBinding("recordDeploy", (_, id) => {
      const before = state.runtime.get(id);
      let Status = state.holdStarts ? "STARTING" : "STARTED";
      if (state.holdFirst) {
        if (!state.waiting) {
          state.waiting = id;
          Status = "STARTING";
        } else {
          state.overlap = state.waiting !== id && state.runtime.get(state.waiting).Status === "STARTING";
          state.runtime.get(state.waiting).Status = "STARTED";
        }
      }
      const design = state.designs.find((item) => item.Id === id);
      if (!design) throw Error("Unknown mock deployment");
      state.onSubmit?.(id);
      state.runtime.set(id, { ...before, Id: id, Type: "INTEGRATION_FLOW", Version: design.Version, DeployedOn: new Date().toISOString(), Status });
      if (state.serial) state.serial.push(id);
    });
    await context.exposeBinding("recordLevel", (_, id, level) => {
      state.changes.push([id, level]);
      if (!state.ignoreChange) state.levels.set(id, level);
    });
    const page = context.pages()[0];
    const edge = process.env.MIM_BROWSER === "msedge";
    await page.goto(edge ? "edge://extensions" : "chrome://extensions");
    const item = page.locator(edge ? "extension-card" : "extensions-item").filter({ hasText: "SAP CPI Helper" });
    await expect(item).toHaveCount(1);
    // New profiles have no historical errors. Catch manifest diagnostics
    // before visiting SAP or activating any plugin.
    await expect(item.getByRole("button", { name: /^(Errors?|错误)(\s|$)/i })).toHaveCount(0);
    if (edge) {
      await item.locator(".buttons-row fluent-button").first().click();
      await page.waitForURL(/\?id=/);
    }
    const id = edge ? new URL(page.url()).searchParams.get("id") : await item.getAttribute("id");
    await page.goto("chrome-extension://" + id + "/popup/popup.html");
    expect(await page.evaluate(() => chrome.runtime.getManifest().background)).toEqual({ service_worker: "plugins/multiIflowManager/worker.js" });
    await page.evaluate(() => chrome.storage.local.set({ cpiHelper_Version: chrome.runtime.getManifest().version, cpiHelper_LicenseShown: true }));
    await page.goto(east + overview);
    await expect(page.locator("#__more_plugins")).toBeVisible({ timeout: 15000 });
    return { context, page, state, errors, network, id };
  } catch (e) {
    await context.close();
    throw e;
  }
}
