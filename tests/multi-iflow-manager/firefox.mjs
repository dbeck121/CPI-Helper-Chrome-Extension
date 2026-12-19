// Node 22+ and Playwright Firefox. Install only into the disposable test
// profile. Playwright handles all synthetic tenant requests, including tabs.
import { firefox, expect } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionDirectory } from "./distribution.mjs";
import { east, overview, tenant } from "./tenant.mjs";

async function install(profile, path) {
  const server = JSON.parse(await readFile(join(profile, "WebDriverBiDiServer.json"), "utf8"));
  expect(server.ws_host).toBe("127.0.0.1");
  const socket = new WebSocket("ws://127.0.0.1:" + server.ws_port + "/session");
  const timeout = setTimeout(() => socket.close(), 20000);
  let id = 0;
  function command(method, params) {
    return new Promise((resolve, reject) => {
      socket.onclose = () => reject(Error("Firefox test connection closed"));
      socket.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id !== id) return;
        if (reply.type === "error") reject(Error(reply.message));
        else resolve(reply.result);
      };
      socket.send(JSON.stringify({ id: ++id, method, params }));
    });
  }
  try {
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(Error("Unable to start Firefox test session"));
    });
    await command("session.new", { capabilities: {} });
    const installed = await command("webExtension.install", { extensionData: { type: "path", path } });
    expect(installed.extension).toBe("cpi_helper@dbeck121");
    console.log("Local CPI Helper installed");
  } finally {
    clearTimeout(timeout);
    socket.close();
  }
}

async function check(baseline) {
  const profile = await mkdtemp(join(tmpdir(), "mim-firefox-"));
  let context;
  try {
    const path = baseline ? join(profile, "upstream.xpi") : await extensionDirectory(true);
    if (baseline) execFileSync("git", ["archive", "--format=zip", "--output=" + path, "2778ea9b924bc1649d394a861264f8bd269983a0", "manifest.json", "common", "css", "images", "lib", "plugins", "popup", "scripts", "whatsNew", "docs/LICENSE"]);
    context = await firefox.launchPersistentContext(profile, { headless: true, args: ["--remote-debugging-port=0"] });
    const { state, route } = tenant();
    const errors = [];
    context.on("weberror", (event) => errors.push(event.error().message));
    context.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await context.route(/^https?:/, route);
    await context.exposeBinding("recordLevel", (_, id, level) => state.levels.set(id, level));
    await install(profile, path);
    const page = context.pages()[0];
    page.setDefaultTimeout(13000);
    await page.goto(east + overview);
    const button = page.locator("#cpiHelperToolbarPlugin--multiIflowManager");
    await page.locator("#__more_plugins").click();
    await expect(button).toHaveCount(0);
    if (baseline) {
      await expect(page.locator("#cpiHelper_popup_plugins")).toBeVisible();
      await page.keyboard.press("Escape");
      await page.goto(east + overview);
      await page.locator("#__more_plugins").click();
    } else {
      await page.locator('label[for="cpiHelper_popup_plugins-multiIflowManager"]').click();
      await page.locator(".cpiHelper_confirm_modal:visible .approve").click();
      await expect(button).toBeVisible({ timeout: 12000 });
      await page.keyboard.press("Escape");
      await button.click();
      const modal = page.locator(".multiIflowManager");
      await expect(modal.locator("tbody tr")).toHaveCount(5);
      await modal.getByLabel("Select Orders", { exact: true }).check();
      await modal.getByRole("button", { name: "Read log levels" }).click();
      await expect(modal.getByRole("status")).toContainText("1 succeeded", { timeout: 15000 });
      await expect(modal.locator("tbody tr").filter({ hasText: "Order intake" })).toContainText("ERROR");
      const previousSize = page.viewportSize();
      await page.setViewportSize({ width: 560, height: 380 });
      await modal.getByRole("button", { name: "Deploy", exact: true }).click();
      const review = modal.locator(".multiIflowManager-review");
      await expect(review.locator(".deny")).toBeFocused();
      for (const selector of ["h3", ".multiIflowManager-scope", ".deny", ".approve"]) {
        await expect(review.locator(selector)).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press("Escape");
      await expect(review).toBeHidden();
      expect(state.writes).toEqual([]);
      if (previousSize) await page.setViewportSize(previousSize);
      console.log("Short review scope and cancel passed.");
      for (const action of ["Enable Trace", "Restore levels", "Deploy"]) {
        await modal.getByRole("button", { name: action, exact: true }).click();
        await modal.locator(".approve").click();
        await expect(modal.getByRole("status")).toContainText(action + " · 1 succeeded", { timeout: 15000 });
        if (action !== "Deploy") expect(state.levels.get("Orders")).toBe(action === "Enable Trace" ? "TRACE" : "ERROR");
      }
      await expect.poll(() => context.pages().length).toBe(1);
      expect(state.writes).toEqual(["Deploy Orders"]);
      console.log("Firefox activation, inventory, monitor read, Trace, restore, deploy and cleanup passed.");
    }
    expect(state.unexpected).toEqual([]);
    // Compare complete messages, ignoring only the random extension UUID.
    const messages = [...new Set(errors.map((s) => s.replace(/(moz|chrome)-extension:\/\/[a-f0-9-]+\//g, "$1-extension://test/")))].sort();
    return messages;
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
const upstream = await check(true);
const current = await check(false);
expect(current.filter((m) => !upstream.includes(m))).toEqual([]);
console.log("Upstream diagnostics", upstream.length, "retained", current.length, "new", 0);
