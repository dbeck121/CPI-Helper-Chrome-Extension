import { chromium, firefox, expect } from "@playwright/test";
import { readFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fixture, multiPool } from "./model.mjs";
import { execFileSync } from "node:child_process";
import JSZip from "../../lib/jszip/jszip.min.js";
const single = process.argv[3] === "single";
const target = process.argv[2] === "firefox" ? "firefox" : "chromium";

const channel = process.argv[2] || "chromium",
  fox = channel === "firefox",
  chrome = channel === "chrome";
const errors = [],
  requests = [];
const output = resolve("test-results", single ? "layout-single" : "layout");
await mkdir(output, { recursive: true });
const diagnostics = (errors) => [...new Set(errors.map((s) => s.replace(/(moz|chrome)-extension:\/\/[a-f0-9-]+\//g, "$1-extension://test/")))].sort();
const baseline = [];
const locale = single ? "zh-CN" : "en-US";
const workspace = await mkdtemp(join(tmpdir(), "layout-check-"));
try {
  await run();
} finally {
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function run() {
  const profile = join(workspace, "profile");
  const folder = join(workspace, "candidate");
  const path = resolve("dist", single ? "iFlow-Layout-Studio-0.4.20-" + target + ".zip" : "CPI_Helper_Extension_v4.0.0_" + target + ".zip");
  const zip = await JSZip.loadAsync(await readFile(path), { checkCRC32: true });
  for (const file of Object.values(zip.files)) {
    if (file.dir) continue;
    const output = join(folder, file.name);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, await file.async("nodebuffer"));
  }
  if (fox) {
    const archive = join(workspace, "upstream.xpi");
    execFileSync("git", ["archive", "--format=zip", "--output=" + archive, "2778ea9", "manifest.json", "common", "css", "images", "lib", "plugins", "popup", "scripts", "whatsNew", "docs/LICENSE"]);
    const dir = join(workspace, "upstream");
    const reference = await firefox.launchPersistentContext(dir, { headless: true, args: ["--remote-debugging-port=0"] });
    try {
      reference.on("console", (m) => {
        if (m.type() === "error") baseline.push(m.text());
      });
      reference.on("weberror", (e) => baseline.push(e.error().message));
      await reference.route(/^https?:/, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><body>Upstream baseline</body>" }));
      await install(dir, archive);
      const ref = reference.pages()[0];
      await ref.goto("https://sample.integrationsuite.cfapps.eu10.hana.ondemand.com/shell/monitoring/Overview");
      await ref.locator("#__more_plugins").click({ timeout: 12000 });
      await ref.keyboard.press("Escape");
      await ref.waitForTimeout(800);
    } finally {
      await reference.close();
    }
    console.log("Upstream", diagnostics(baseline));
  }
  const context = fox
    ? await firefox.launchPersistentContext(profile, { locale, headless: true, args: ["--remote-debugging-port=0"] })
    : await chromium.launchPersistentContext(profile, {
        channel,
        locale,
        headless: true,
        ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
        args: chrome ? ["--enable-unsafe-extension-debugging"] : ["--disable-extensions-except=" + folder, "--load-extension=" + folder],
      });
  try {
    await exercise(context, profile, folder, path);
  } finally {
    console.log(channel, "console/page errors", diagnostics(errors), "requests", requests.slice(0, 6));
    await context.close();
  }
}

async function exercise(context, profile, folder, path) {
  context.on("weberror", (e) => errors.push(e.error().message));
  context.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await context.route(/^https?:/, (r) => {
    const url = new URL(r.request().url());
    requests.push(url.pathname);
    if (r.request().resourceType() === "document")
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<!doctype html><html lang="en"><body><style>header{display:flex;justify-content:flex-end;align-items:center;gap:4px;padding:8px 24px}header button{font:14px "Segoe UI",sans-serif;background:transparent;border:none;color:#0064d9;height:32px;border-radius:8px;padding:0 10px}header button[data-sap-ui]{background:#0064d9;color:white}</style><header role="banner" id="design--iflowObjectPageHeader-actions" class="sapUxAPObjectPageHeaderIdentifierActions"><button title="编辑" data-sap-ui="mock">编辑</button><button>Save as Version</button><button>部署</button><button>取消</button><button>删除</button></header><span class="sapUxAPObjectPageHeaderTitleText">Synthetic layout lab</span></body></html>',
      });
    if (url.pathname.endsWith("RuntimeLocationListCommand"))
      return r.fulfill({
        contentType: "application/xml",
        body: "<com.sap.it.op.srv.web.cf.RuntimeLocationListResponse><runtimeLocations><id>cloudintegration</id><state>ACTIVE</state></runtimeLocations></com.sap.it.op.srv.web.cf.RuntimeLocationListResponse>",
      });
    return r.fulfill({ json: { d: null } });
  });
  if (fox) await install(profile, path);
  if (chrome) {
    const session = await context.browser().newBrowserCDPSession();
    await session.send("Extensions.loadUnpacked", { path: folder });
    await session.detach();
  }
  const page = context.pages()[0];
  page.setDefaultTimeout(6500);
  await page.addInitScript(fixture);
  await page.addInitScript(() => {
    const observe = new MutationObserver(() => {
      if (!document.getElementById("cpiHelperToolbarPlugin--iflowLayoutStudio")) return;
      window.layoutEntryTime ??= performance.now();
      if (document.getElementById("cpih-layout-quick")?.disabled === false) {
        window.layoutReadyMs = performance.now() - window.layoutEntryTime;
        observe.disconnect();
      }
    });
    observe.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  });
  await page.goto("https://sample.integrationsuite.cfapps.eu10.hana.ondemand.com/shell/design/contentpackage/Sample/integrationflows/Review");
  const layout = "iflowLayoutStudio",
    ids = single ? [layout] : ["multiIflowManager", "iflowDiffViewer", "iflowDependencyViewer", layout];
  const entry = (id) => page.locator("#cpiHelperToolbarPlugin--" + id);
  const manage = page.locator("#__more_plugins");
  const toggle = async (id, on) => {
    const label = page.locator('label[for="cpiHelper_popup_plugins-' + id + '"]');
    if (!(await label.isVisible())) await manage.click();
    await label.click();
    if (on) await page.locator(".cpiHelper_confirm_modal:visible .approve").click();
    await expect(entry(id)).toHaveCount(+on, { timeout: 11000 });
  };
  await expect(manage).toBeVisible({ timeout: 13000 });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(350);
  // Capture the same Save row without the plugin, then restore the real first-Edit test.
  const header = page.locator("header");
  const hostAction = header.locator("button[data-sap-ui]");
  const setAction = (name) => hostAction.evaluate((b, label) => { b.title = b.textContent = label; }, name);
  await setAction("保存");
  await expect(header.locator("#cpih-layout-quick")).toHaveCount(0);
  await header.screenshot({ path: join(output, channel + "-before.png") });
  await setAction("编辑");
  for (const id of ids) {
    await expect(entry(id)).toHaveCount(0);
    await toggle(id, true);
  }
  await page.keyboard.press("Escape");
  for (const id of ids) await expect(entry(id)).toBeVisible();
  const panel = page.locator(".cpiHelper_layoutStudio"),
    get = (n) => panel.locator('[data-ls="' + n + '"]');
  const open = async () => {
    await entry(layout).click();
    await expect(panel).toHaveAttribute("data-loaded", "true");
  };
  const snap = () => page.evaluate(() => window.snapshot());
  const cn = await page.evaluate(() => /^zh/i.test(navigator.language));
  expect(cn).toBe(single);
  console.log("UI language", locale);
  const before = await snap(),
    start = requests.length;
  const quick = page.locator("#cpih-layout-quick"),
    revert = page.locator("#cpih-layout-undo");
  await expect(quick).toBeEnabled({ timeout: 11000 });
  console.log("Toolbar entry to enabled button (ms)", await page.evaluate(() => window.layoutReadyMs));
  await expect(quick).toHaveAttribute("aria-label", /Auto layout · horizontal|一键布局 · 横向/);
  await expect(revert).toBeHidden();
  const transactions = () => page.evaluate(() => window.transactions || 0);
  // Start in view mode like CPI. The first Edit must not wait for a host heartbeat.
  await expect(quick).toBeHidden();
  const editDelay = await page.locator("button[data-sap-ui]").evaluate(async (edit) => {
    const save = edit.cloneNode(false);
    save.title = save.textContent = "保存";
    const start = performance.now();
    edit.replaceWith(save);
    for (let frame = 0; frame < 6; frame++) {
      await new Promise(requestAnimationFrame);
      if (save.previousElementSibling?.id === "cpih-layout-quick") return performance.now() - start;
    }
    return null;
  });
  expect(editDelay).not.toBeNull();
  console.log("First Edit to docked layout (ms)", editDelay);
  await quick.evaluate((b) => b.click());
  await page.evaluate(() => (window.model.resource.isTransactionOpened = true));
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "busy");
  await page.evaluate(() => (window.model.resource.isTransactionOpened = false));
  expect(await transactions()).toBe(0);
  const saveButton = page.locator("button[data-sap-ui]");
  const native = header.locator("#cpih-layout-quick + button[data-sap-ui]");
  await expect(native).toHaveCount(1);
  await expect(quick).toHaveClass(/sapMBtn/);
  await expect(quick.locator("bdi")).toHaveText(/一键布局|Auto layout/);
  await expect(quick).not.toHaveAttribute("data-sap-ui", /.+/);
  await header.screenshot({ path: join(output, channel + "-header.png") });
  // A second SAP view can mount outside the existing row without touching it.
  await saveButton.evaluate((button) => {
    const sibling = document.createElement("section");
    sibling.setAttribute("role", "banner");
    sibling.id = "alternate-view";
    sibling.append(button.cloneNode(true));
    document.body.append(sibling);
    window.dispatchEvent(new Event("resize"));
  });
  await expect(quick).toBeHidden({ timeout: 8500 });
  await expect(entry(layout)).toBeVisible();
  await page.locator("#alternate-view").evaluate((view) => {
    view.remove();
    window.dispatchEvent(new Event("resize"));
  });
  await expect(native).toHaveCount(1);
  await expect(quick).toBeVisible();
  // A viewer or ambiguous editor cannot write. Reclaim the floating row and
  // keep the preview entry accessible through SAP's edit/view transitions.
  await saveButton.evaluate((b) => { window.sapSave = b; b.remove(); });
  await expect(quick).toBeHidden();
  await expect(entry(layout)).toBeVisible();
  await header.evaluate((row) => {
    row.prepend(window.sapSave, window.sapSave.cloneNode(true));
    delete window.sapSave;
  });
  await expect(saveButton).toHaveCount(2);
  await expect(quick).toBeHidden();
  await saveButton.last().evaluate((b) => b.remove());
  await expect(native).toHaveCount(1);
  await expect(quick).toBeVisible();
  expect(await transactions()).toBe(0);
  await page.setViewportSize({ width: 520, height: 900 });
  await expect(page.locator("#cpiHelper_floatingToolbar #cpih-layout-quick")).toHaveCount(1);
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(native).toHaveCount(1);
  await header.evaluate((row) => {
    const next = row.cloneNode(true);
    next.querySelectorAll(".cpih-layout-action").forEach((button) => button.remove());
    row.replaceWith(next);
    window.nativeClicks = 0;
    next.addEventListener("click", () => window.nativeClicks++);
  });
  await expect(native).toHaveCount(1, { timeout: 8500 });
  await expect(quick).toHaveCount(1);
  await header.evaluate((row) => row.querySelector("#cpih-layout-quick").remove());
  await expect(native).toHaveCount(1, { timeout: 1500 });
  await page.evaluate(() => history.replaceState(null, "", location.pathname + "#other"));
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "stale");
  await page.evaluate(() => history.replaceState(null, "", location.pathname));
  await saveButton.evaluate((b) => (b.disabled = true));
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "edit");
  await saveButton.evaluate((b) => (b.disabled = false));
  await page.evaluate(() => (window.model.isReadOnly = true));
  await quick.click();
  await page.evaluate(() => {
    window.model.isReadOnly = false;
    const frame = document.createElement("div");
    frame.id = "sapGalileiSelectionFrameId";
    document.body.append(frame);
  });
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "selection");
  await page.evaluate(() => {
    document.getElementById("sapGalileiSelectionFrameId").remove();
    window.model.selectedSymbols = [{}]; // Selected connector, no frame in Galilei.
  });
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "selection");
  await page.evaluate(() => (window.model.unselectAllSymbols = () => { window.model.selectedSymbols = []; }));
  expect(await transactions()).toBe(0);
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "applied");
  await expect(panel).toHaveCount(0);
  const settings = header.locator("#cpih-layout-settings");
  await page.setViewportSize({ width: 1280, height: 570 });
  await expect(header.locator("#cpih-layout-undo + #cpih-layout-quick")).toHaveCount(1);
  await expect(revert).toBeInViewport();
  await expect(settings).toBeInViewport();
  // Only Auto layout fits. Repeated host checks must not move the focused Undo button.
  const constrained = await header.evaluate(async (row) => {
    const quick = row.querySelector("#cpih-layout-quick"), undo = row.querySelector("#cpih-layout-undo");
    const frame = () => new Promise(requestAnimationFrame);
    row.style.cssText = "white-space:nowrap;justify-content:flex-start;padding:0";
    const space = row.lastElementChild.getBoundingClientRect().right - quick.getBoundingClientRect().left + 8;
    row.style.width = space + "px";
    window.dispatchEvent(new Event("resize"));
    await frame(); await frame();
    undo.focus();
    let moves = 0;
    const observer = new MutationObserver((records) => (moves += records.length));
    observer.observe(row, { childList: true });
    for (let i = 0; i < 12; i++) {
      window.dispatchEvent(new Event("resize"));
      await frame();
    }
    observer.disconnect();
    return { moves, focused: document.activeElement === undo, docked: row.contains(quick), floating: !row.contains(undo) };
  });
  console.log("Constrained header, 12 placement checks", constrained);
  expect(constrained).toEqual({ moves: 0, focused: true, docked: true, floating: true });
  await header.evaluate((row) => { row.style.justifyContent = "flex-end"; window.dispatchEvent(new Event("resize")); });
  await expect(settings).toHaveCount(0);
  await expect(native).toHaveCount(1);
  await expect(revert).toBeFocused();
  await header.evaluate((row) => row.removeAttribute("style"));
  await expect(settings).toBeVisible({ timeout: 1500 });
  await expect(revert).toBeFocused();
  await page.setViewportSize({ width: 520, height: 570 });
  await expect(page.locator("#cpiHelper_floatingToolbar #cpih-layout-undo")).toHaveCount(1);
  await expect(settings).toHaveCount(0);
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(settings).toBeVisible();
  expect(await page.evaluate(() => window.model.selectedSymbols.length)).toBe(0);
  const horizontal = await snap();
  expect(horizontal).not.toEqual(before);
  // Rebuild the entire CPI Helper toolbar, not just SAP's Save row.
  const peer = single ? layout : "iflowDependencyViewer";
  async function remount() {
    const old = await quick.elementHandle();
    await toggle(peer, false);
    await toggle(peer, true);
    await page.keyboard.press("Escape");
    await expect(quick).toBeVisible({ timeout: 11000 });
    expect(await old.evaluate((button) => button.isConnected)).toBe(false);
    await old.dispose();
    await expect(quick).toHaveCount(1);
    await expect(revert).toHaveCount(1);
    expect(await transactions()).toBe(1);
  }
  await page.evaluate(() => (window.config = "changed"));
  await remount();
  await expect(revert).toBeHidden();
  await page.evaluate(() => (window.config = "private-fixture"));
  await remount();
  await expect(revert).toBeVisible();
  expect(await snap()).toEqual(horizontal);
  console.log("Toolbar rebuilt twice, stale undo hidden, matching undo restored", peer);
  await saveButton.evaluate((b) => { window.sapSave = b; b.remove(); });
  await expect(quick).toBeHidden();
  await expect(revert).toBeHidden();
  await header.evaluate((row) => { row.prepend(window.sapSave); delete window.sapSave; });
  await expect(revert).toBeVisible();
  expect(await snap()).toEqual(horizontal);
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "unchanged");
  expect(await transactions()).toBe(1);
  await revert.evaluate((b) => b.click());
  expect(await snap()).toEqual(horizontal);
  await saveButton.evaluate((b) => b.setAttribute("aria-disabled", "true"));
  await revert.click();
  await expect(quick).toHaveAttribute("data-result", "edit");
  expect(await transactions()).toBe(1);
  expect(await snap()).toEqual(horizontal);
  await saveButton.evaluate((b) => b.removeAttribute("aria-disabled"));
  await page.evaluate(() => (window.config = "changed"));
  await revert.click();
  await expect(quick).toHaveAttribute("data-result", "stale");
  expect(await transactions()).toBe(1);
  await page.evaluate(() => (window.config = "private-fixture"));
  const delayedSelection = (edit) => page.evaluate((edit) => {
    const frame = document.createElement("div");
    frame.id = "sapGalileiSelectionFrameId";
    document.body.append(frame);
    window.model.unselectAllSymbols = () => setTimeout(() => {
      if (edit) window.config = "changed during selection";
      frame.remove();
    }, 35);
  }, edit);
  for (const cancel of [true, false]) {
    await delayedSelection(false);
    await page.evaluate((cancel) => {
      window.model.unselectAllSymbols = () => {
        if (cancel) queueMicrotask(() => {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
          document.getElementById("sapGalileiSelectionFrameId").remove();
        });
      };
    }, cancel);
    await quick.evaluate((b) => delete b.dataset.result);
    await revert.click();
    await expect(quick).toHaveAttribute("data-result", "selection");
    await page.evaluate(() => document.getElementById("sapGalileiSelectionFrameId")?.remove());
    expect(await transactions()).toBe(1);
    expect(await snap()).toEqual(horizontal);
  }
  await delayedSelection(true);
  await revert.click();
  await expect(page.locator("#sapGalileiSelectionFrameId")).toHaveCount(0);
  expect(await transactions()).toBe(1);
  await page.evaluate(() => (window.config = "private-fixture"));
  await delayedSelection(false);
  await revert.click();
  await expect(revert).toBeHidden();
  expect(await snap()).toEqual(before);
  await expect(revert).toBeHidden();
  const dialog = page.locator("#cpiHelper_semanticui_modal");
  const closeButton = dialog.locator("button.cpih-layout-close");
  const attributes = () => dialog.evaluate((m) => ["role", "aria-modal", "aria-label"].map((key) => m.getAttribute(key)));
  const initialAttrs = await attributes();
  await page.evaluate(() => {
    const news = document.createElement("div");
    news.className = "cpiUiAnnouncementsDialog";
    news.setAttribute("role", "dialog");
    news.textContent = "Fixture news";
    document.body.append(news);
  });
  await settings.press("Enter");
  await expect(page.getByText(/Close SAP News|请先关闭 SAP/)).toBeVisible();
  const txBeforeNews = await transactions();
  await settings.press("Enter");
  await quick.press("Enter");
  await expect(page.getByText(/Close SAP News|请先关闭 SAP/)).toHaveCount(1);
  expect(await transactions()).toBe(txBeforeNews);
  expect(await snap()).toEqual(before);
  await expect(page.getByText("Fixture news")).toBeVisible();
  await expect(panel).toHaveCount(0);
  await page.getByText("Fixture news").evaluate((n) => n.remove());
  for (const [opener, key] of [[settings, "Enter"], [entry(layout), "Space"], [settings, "Escape"]]) {
    await opener.press("Enter");
    await expect(get("mode")).toBeFocused();
    await expect(page.getByText(/Close SAP News|请先关闭 SAP/)).toHaveCount(0, { timeout: 1500 });
    await expect(dialog).toHaveAccessibleName("iFlow Layout Studio");
    expect(await attributes()).toEqual(["dialog", "true", "iFlow Layout Studio"]);
    await page.keyboard.press("Shift+Tab");
    await expect(closeButton).toBeFocused();
    await expect(closeButton).toHaveAccessibleName(cn ? "关闭" : "Close");
    await page.keyboard.press("Tab");
    await expect(get("mode")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press(key);
    await expect(panel).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await attributes()).toEqual(initialAttrs);
    await expect(closeButton).toHaveCount(0);
  }
  await settings.press("Enter");
  await expect(panel).toHaveAttribute("data-loaded", "true");
  await expect(get("apply")).toBeEnabled();
  await expect(get("counts")).not.toContainText("Â");
  await expect(get("apply")).toHaveText(cn ? "应用布局" : "Apply layout");
  await expect(get("reset")).toHaveText(cn ? "恢复默认" : "Reset defaults");
  await expect(get("search")).toHaveAttribute("placeholder", cn ? "查找步骤或流程" : "Find a step or process");
  await expect(get("search")).toHaveAttribute("autocomplete", "off");
  const untouched = await get("preview").locator("svg").elementHandle();
  await get("reset").click();
  expect(await untouched.evaluate((node) => node.isConnected)).toBe(true);
  await expect(get("preview").locator("title").filter({ hasText: "Local Process / Nested / Retry" })).toHaveCount(1);
  await page.locator("button[data-sap-ui]").evaluate((b) => (b.disabled = true));
  await get("apply").click();
  await expect(get("status")).toContainText(cn ? "SAP 保存" : "SAP Save");
  expect(await snap()).toEqual(before);
  await page.locator("button[data-sap-ui]").evaluate((b) => (b.disabled = false));
  await get("refresh").click();
  await get("apply").evaluate((x) => x.click());
  expect(await snap()).toEqual(before);
  for (const mode of ["horizontal", "compact", "vertical", "layered"]) {
    await get("mode").selectOption(mode);
    if (mode === "horizontal") await delayedSelection(false);
    await get("apply").click();
    await expect(get("status")).toContainText(cn ? "已应用并核对布局" : "applied and checked");
    expect(await snap()).not.toEqual(before);
    if (mode === "horizontal") expect(await snap()).toEqual(horizontal);
    await get("undo").click();
    expect(await snap()).toEqual(before);
  }
  await get("original").check();
  await expect(get("apply")).toBeDisabled();
  await get("original").uncheck();
  await page.evaluate(() => (window.failNext = "Merge"));
  await get("apply").click();
  await expect(get("status")).toContainText(cn ? "已恢复并核对原画布" : "restored");
  expect(await snap()).toEqual(before);
  await get("refresh").click();
  await page.evaluate(() => (window.config = "changed"));
  await get("apply").click();
  await expect(get("status")).toContainText(cn ? "已改变" : "changed");
  await page.evaluate(() => {
    window.config = "private-fixture";
    window.model.isReadOnly = true;
  });
  await get("refresh").click();
  await expect(get("apply")).toBeDisabled();
  await get("export").press("Tab");
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(get("mode")).toBeFocused();
  console.log(channel, "keyboard cycle, opener, shared dialog cleanup, SAP news and view mode passed");
  expect(await snap()).toEqual(before);
  await page.evaluate(() => (window.model.isReadOnly = false));
  await get("refresh").click();
  await get("mode").selectOption("horizontal");
  const gap = panel.locator('[data-setting="gapX"]');
  await gap.fill("39");
  await gap.press("Tab");
  await expect(get("apply")).toBeDisabled();
  await expect(get("export")).toBeDisabled();
  await expect(get("status")).toContainText("40–300 px");
  await gap.fill("85");
  await gap.press("Tab");
  await get("mode").selectOption("vertical");
  await get("apply").click();
  const custom = await snap();
  await get("undo").click();
  await expect(get("status")).toContainText(cn ? "放弃前请检查其他修改" : "Check other edits before discarding");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(quick).toHaveAttribute("aria-label", /Auto layout · vertical|一键布局 · 纵向/);
  await quick.press("Enter");
  expect(await snap()).toEqual(custom);
  await open();
  await expect(get("mode")).toHaveValue("vertical");
  await get("undo").click();
  expect(await snap()).toEqual(before);
  await get("reset").click();
  await expect(gap).toHaveValue("72");
  await expect(get("mode")).toHaveValue("horizontal");
  await gap.fill("85");
  await gap.press("Tab");
  await page.evaluate(() => (window.config = "unsaved change"));
  await get("export").click();
  await expect(get("status")).toContainText(cn ? "刷新后再导出" : "Refresh before exporting");
  await page.evaluate(() => (window.config = "private-fixture"));
  await get("refresh").click();
  const save = page.waitForEvent("download");
  await get("export").click();
  const data = await readFile(await (await save).path(), "utf8");
  expect(data).not.toContain("private-fixture");
  expect(JSON.parse(data).nodes.length).toBe(17);
  await get("apply").click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await open();
  await expect(get("mode")).toHaveValue("horizontal");
  await expect(gap).toHaveValue("85");
  await get("undo").click();
  expect(await snap()).toEqual(before);
  for (const [theme, width] of [
    ["light", 1400],
    ["dark", 1080],
    ["compact", 520],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((theme) => {
      document.documentElement.style.cssText =
        theme === "dark" ? "--sapTextColor:#f5f7fa;--sapGroup_ContentBackground:#1e2e3e;--sapContent_LabelColor:#ccddee;--sapGroup_ContentBorderColor:#60788e;--sapBackgroundColor:#121d28;--sapLinkColor:#8bcaff" : "";
    }, theme);
    await expect.poll(() => panel.evaluate((x) => x.scrollWidth <= x.clientWidth + 1)).toBe(true);
    if (width === 1400) {
      expect((await dialog.boundingBox()).width).toBeGreaterThan(1200);
      expect((await get("preview").boundingBox()).height).toBeGreaterThan(400);
    }
    await expect(get("mode")).toBeInViewport({ ratio: 1 });
    await expect(get("apply")).toBeInViewport({ ratio: 1 });
    await expect(get("undo")).toBeInViewport({ ratio: 1 });
    expect((await get("undo").boundingBox()).y).toBe((await get("apply").boundingBox()).y);
    await panel.screenshot({ path: join(output, channel + "-" + theme + ".png") });
  }
  await page.setViewportSize({ width: 1400, height: 900 });
  // Exercise rendered SVG bounds with wide glyphs, combining marks, and a
  // searchable suffix beyond the old 120-code-unit limit. Keep SAP names intact.
  await page.evaluate(() => {
    const pool = window.model.diagram.symbols.toArray().find((n) => n.objectId === "Integration Process");
    pool.object.name = "非常长的流程标题".repeat(40);
    for (const s of pool.symbols.toArray()) {
      if (s.objectId === "Purchase") s.object.name = "订单🚀处理".repeat(30) + "unique-tail";
      if (s.objectId === "Route") s.object.name = "WWWWWWWWWW";
      if (s.objectId === "Start") s.object.name = "处理第一条消息";
      if (s.objectId === "Invoice") s.object.name = "👩‍💻".repeat(20);
    }
  });
  await get("refresh").click();
  await get("search").fill("unique-tail");
  await expect(get("matches")).toHaveText("1 / 1");
  await expect(get("detail")).toContainText("unique-tail");
  await page.evaluate(() => document.fonts.ready);
  for (const scale of ["1", "1.5", "fit"]) {
    await get("zoom").selectOption(scale);
    const metrics = await get("preview").evaluate((root) => {
      const issues = [];
      let emoji = false, shortened = 0;
      for (const label of root.querySelectorAll("svg text")) {
        const text = label.textContent;
        const b = label.getBBox(), rect = label.parentNode.querySelector("rect")?.getBBox();
        if (rect ? b.x < rect.x - 0.1 || b.x + b.width > rect.x + rect.width + 0.1 : b.width > 70) issues.push("overflow");
        if (text.endsWith("…")) shortened++;
        if (text.includes("👩")) {
          emoji = true;
          if (Intl.Segmenter && text.replaceAll("👩‍💻", "").replace("…", "")) issues.push("broken cluster");
        }
        if (/[\uD800-\uDFFF]/u.test(text)) issues.push("broken surrogate");
      }
      return { issues, emoji, shortened };
    });
    expect(metrics.issues).toEqual([]);
    expect(metrics.emoji).toBe(true);
    expect(metrics.shortened).toBeGreaterThanOrEqual(4);
    if (scale === "1.5") await panel.screenshot({ path: join(output, channel + "-labels.png") });
  }
  await get("search").fill("");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  for (const failure of ["null", "throw"]) {
    await page.evaluate((failure) => {
      const proto = HTMLCanvasElement.prototype;
      window.restoreMeter = proto.getContext;
      proto.getContext = () => {
        if (failure === "throw") throw new Error("Canvas unavailable");
        return null;
      };
      const pool = window.model.diagram.symbols.toArray().find((n) => n.objectId === "Integration Process");
      pool.symbols.toArray().find((n) => n.objectId === "Purchase").object.name = "订单🚀".repeat(5000) + "fallback-tail";
    }, failure);
    try {
      await open();
      await expect(get("apply")).toBeEnabled();
      await get("search").fill("fallback-tail");
      await expect(get("matches")).toHaveText("1 / 1");
      const result = await get("preview").evaluate((p) => [...p.querySelectorAll("svg text")].map((label) => {
        const rect = label.parentNode.querySelector("rect")?.getBBox();
        return { width: label.getBBox().width, max: rect?.width || 70, text: label.textContent };
      }));
      expect(result.some((l) => l.text.includes("订单"))).toBe(true);
      expect(result.every((l) => l.width <= l.max + 0.1)).toBe(true);
    } finally {
      await page.evaluate(() => {
        HTMLCanvasElement.prototype.getContext = window.restoreMeter;
        delete window.restoreMeter;
      });
    }
    await get("search").press("Escape");
    await expect(get("search")).toHaveValue("");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
  console.log(channel, "SVG fallback, null and throwing Canvas, long suffix passed");
  await page.evaluate(fixture);
  await open();
  console.log(channel, "multilingual preview bounds and full label search passed");
  await page.evaluate(() => window.expandFixture(36));
  const complex = await snap();
  await get("refresh").click();
  await expect(get("counts")).toContainText(cn ? "203 个形状 / 243 条连线" : "203 shapes / 243 connections");
  await get("mode").selectOption("vertical");
  // Fit width must follow the dialog without rebuilding or clipping the SVG.
  await get("zoom").selectOption("width");
  for (const width of [1400, 960, 1400]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => get("preview").evaluate((box) => {
      const svg = box.querySelector("svg"), bounds = svg.getBoundingClientRect(), view = svg.viewBox.baseVal;
      return Math.abs(bounds.width - box.clientWidth) <= 1 && Math.abs(bounds.height - bounds.width * view.height / view.width) <= 1;
    })).toBe(true);
  }
  console.log(channel, "responsive preview and fit width passed");
  const search = get("search");
  await search.fill("branch 36 step");
  await expect(get("matches")).toHaveText("1 / 5");
  await expect(get("zoom")).toHaveValue("1");
  await expect(panel.locator(".ls-selected")).toBeInViewport();
  await expect(panel.locator(".ls-related")).toHaveCount(2);
  await search.press("Enter");
  await expect(get("matches")).toHaveText("2 / 5");
  await search.press("Shift+Enter");
  await search.press("ArrowUp");
  await expect(get("matches")).toHaveText("5 / 5");
  await search.press("ArrowDown");
  await expect(get("matches")).toHaveText("1 / 5");
  await get("prev").click();
  await expect(get("matches")).toHaveText("5 / 5");
  await get("next").click();
  await expect(get("matches")).toHaveText("1 / 5");
  const diagram = await get("preview").locator("svg").elementHandle();
  await get("zoom").selectOption("1.5");
  expect(await diagram.evaluate((el) => el.isConnected)).toBe(true);
  await expect(panel.locator(".ls-selected")).toBeInViewport();
  const painted = await panel.locator(".ls-related").evaluateAll((links) => {
    const last = [...links[0].parentNode.children].slice(-links.length);
    return links.length === 2 && last.every((el) => links.includes(el));
  });
  expect(painted).toBe(true);
  await panel.screenshot({ path: join(output, channel + "-complex.png") });
  await get("original").check();
  await expect(get("apply")).toBeDisabled();
  await expect(panel.locator(".ls-selected")).toBeInViewport();
  await get("original").uncheck();
  await expect(get("apply")).toBeEnabled();
  await expect(get("matches")).toHaveText("1 / 5");
  expect(await diagram.evaluate((el) => el.isConnected)).toBe(true);
  await get("zoom").selectOption("fit");
  await get("original").check();
  await expect(get("zoom")).toHaveValue("fit");
  await get("original").uncheck();
  await expect(get("zoom")).toHaveValue("fit");
  await expect(panel.locator(".ls-selected")).toHaveCount(1);
  const switchTime = await get("original").evaluate((control) => {
    const times = [];
    for (let i = 0; i < 12; i++) {
      control.checked = !control.checked;
      const start = performance.now();
      control.dispatchEvent(new Event("change"));
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b)[6];
  });
  console.log(channel, "203 shapes · cached preview toggle, 12 switches p50 ms (sync, excluding paint)", switchTime);
  expect(await diagram.evaluate((el) => el.isConnected)).toBe(true);
  await search.evaluate((input) => {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "未完成";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true }));
  });
  await expect(search).toHaveValue("未完成");
  await expect(get("matches")).toHaveText("1 / 5");
  await search.evaluate((input) => {
    input.value = "missing fixture";
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  });
  await search.fill("missing fixture");
  await expect(get("matches")).toHaveText(cn ? "无结果" : "No match");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(get("zoom")).toHaveValue("fit");
  const step = panel.locator(".ls-shape").filter({ hasText: "Branch 36 step 1 " }).first();
  await expect(step).toBeInViewport();
  await step.dblclick();
  await expect(get("zoom")).toHaveValue("1");
  await expect(step).toBeInViewport();
  await expect(step).toHaveClass(/ls-selected/);
  await expect(get("detail")).toContainText("Branch 36 step 1");
  await expect(panel.locator(".ls-related")).toHaveCount(2);
  await get("apply").click();
  await expect(get("status")).toContainText(cn ? "已应用并核对布局" : "applied and checked");
  expect(await snap()).not.toEqual(complex);
  await get("undo").click();
  expect(await snap()).toEqual(complex);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(native).toHaveCount(1);
  const timings = [];
  for (let round = 0; round < 7; round++) {
    await quick.evaluate((b) => {
      b.addEventListener(
        "click",
        () => {
          window.begin = performance.now();
        },
        { capture: true, once: true }
      );
      b.addEventListener(
        "cpih-layout-result",
        () => {
          window.elapsed = performance.now() - window.begin;
        },
        { once: true }
      );
    });
    await quick.click();
    await expect(quick).toHaveAttribute("data-result", "applied");
    timings.push(await page.evaluate(() => window.elapsed));
    await revert.click();
    expect(await snap()).toEqual(complex);
  }
  console.log(channel, "203 shapes / 243 connections · median synchronous click to checked feedback (7 runs, ms)", timings.sort((a, b) => a - b)[3]);
  const large = multiPool(8, 16, 9, 18, 16, 1);
  await page.evaluate((graph) => window.loadPools(graph), large);
  const initial = await snap();
  await open();
  await expect(get("counts")).toContainText(cn ? "1732 个形状 / 1910 条连线" : "1732 shapes / 1910 connections");
  for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
    await get("mode").selectOption(mode);
    await expect(get("apply")).toBeEnabled();
    const begin = performance.now();
    await get("apply").click();
    await expect(get("status")).toContainText(cn ? "已应用并核对布局" : "applied and checked");
    const elapsed = Math.round(performance.now() - begin);
    expect(await snap()).not.toEqual(initial);
    await get("undo").click();
    expect(await snap()).toEqual(initial);
    console.log(channel, mode, "1732 shapes / 1910 connections, Playwright click to checked status (ms)", elapsed, "undo matched");
  }
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.evaluate(fixture);
  await page.evaluate(() => window.expandFixture(36));
  expect(await snap()).toEqual(complex);
  expect(requests.slice(start)).toEqual([]);
  await open();
  await page.evaluate(() => {
    window.model.drawAllSymbols = () => {
      throw Error("redraw failed");
    };
  });
  await get("apply").click();
  await expect(get("status")).toContainText(cn ? "请勿保存" : "Do not save");
  await get("refresh").click();
  await expect(get("status")).toContainText(cn ? "请勿保存" : "Do not save");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await open();
  await expect(get("apply")).toBeDisabled();
  await expect(get("status")).toContainText(cn ? "请勿保存" : "Do not save");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(await snap()).toEqual(complex);
  await quick.click();
  await expect(quick).toHaveAttribute("data-result", "blocked");
  await page.setViewportSize({ width: 1400, height: 900 });
  for (const id of ids.slice().reverse()) {
    await toggle(id, false);
    for (const active of ids.slice(0, ids.indexOf(id))) await expect(entry(active)).toHaveCount(1);
  }
  expect(await page.evaluate(() => window.nativeClicks)).toBe(0);
  await expect(quick).toHaveCount(0);
  await expect(revert).toHaveCount(0);
  await expect(settings).toHaveCount(0);
  expect(diagnostics(errors).filter((m) => !diagnostics(baseline).includes(m))).toEqual([]);
  console.log(
    channel,
    single ? "standalone" : "four-plugin",
    "PASS · one-click default, custom style, repeat, guarded undo, reset, installed ZIP, activation, 4 layouts, original, undo, recovery, stale model, view mode, export, reopen, 7 screenshots, SAP header remount, narrow fallback, 203 shapes, search and isolation"
  );
}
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
