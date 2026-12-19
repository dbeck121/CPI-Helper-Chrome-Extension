// Run with node tests/multi-iflow-manager/check.mjs. No .env, credentials or tenant required.
import { expect } from "@playwright/test";
import { checkSession } from "./session-check.mjs";
import { launch } from "./browser.mjs";
import { east, west, overview } from "./tenant.mjs";
import { china, ops } from "./china.mjs";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { checkPluginSource, checkAddedLines, createResults } from "../../.github/scripts/pr-check.mjs";

// Exercise the same reader with streamed responses that have no length header.
{
  const api = {};
  const source = readFileSync("plugins/multiIflowManager.js", "utf8");
  runInNewContext(source.replace("pluginList.push(plugin);", "api.read = responseText;"), { api, Blob, TextDecoder });
  const encode = new TextEncoder();
  const data = encode.encode("订单");
  const bytes = new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(data.slice(0, 1));
        c.enqueue(data.slice(1));
        c.close();
      },
    })
  );
  assert.equal(bytes.headers.has("content-length"), false);
  const value = await api.read(bytes);
  assert.equal(typeof value === "string" ? value : await value.text(), "订单");
  const broken = new Response(new ReadableStream({ cancel() { throw new Error("cleanup failed"); } }), { headers: { "content-type": "text/html" } });
  await assert.rejects(api.read(broken), (error) => error.sessionPage === true);
  let cancelled = false;
  const chunk = new Uint8Array(1024 * 1024);
  const oversized = new Response(
    new ReadableStream({
      pull(c) {
        c.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    })
  );
  await assert.rejects(api.read(oversized), /exceeds 24 MiB/);
  assert(cancelled);
  await assert.rejects(api.read(new Response("x", { headers: { "content-length": String(24 * 1024 * 1024 + 1) } })), /oversized|exceeds/);
}

const results = createResults();
for (const ext of ["js", "css"]) {
  const path = "plugins/multiIflowManager." + ext;
  const source = readFileSync(path, "utf8");
  if (ext === "js") checkPluginSource(path, source, results);
  checkAddedLines(
    path,
    source.split("\n").map((line, index) => ({ line, number: index + 1 })),
    { noDataClaimed: true },
    results
  );
}
// The only allowed URL finding is the fixed Atom metadata namespace.
for (const finding of results.items) {
  expect(finding).toMatchObject({ level: "warning", rule: "data-flow", file: "plugins/multiIflowManager.js" });
  expect(readFileSync(finding.file, "utf8").split("\n")[finding.line - 1].trim()).toBe('const metadata = "http://schemas.microsoft.com/ado/2007/08/dataservices/metadata";');
}
console.log("Upstream XML namespace warnings", results.items.length);
const { context, page, state, errors, network } = await launch();
// In headless Edge even inactive tabs report document.visibilityState === "visible".
// Observe browser-level tab creation/activation and window changes directly.
const popups = [];
page.on("popup", (p) => popups.push(p));
const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
await worker.evaluate(() => {
  globalThis.tabAudit = { created: 0, switches: [] };
  chrome.tabs.onCreated.addListener((tab) => {
    tabAudit.created++;
    if (tab.active) tabAudit.switches.push("active tab created");
  });
  chrome.tabs.onActivated.addListener(() => tabAudit.switches.push("tab activated"));
  chrome.windows.onCreated.addListener(() => tabAudit.switches.push("window created"));
});
const launchButton = page.locator("#cpiHelperToolbarPlugin--multiIflowManager");
const modal = page.locator(".multiIflowManager");
const confirm = page.locator(".cpiHelper_confirm_modal:visible, .multiIflowManager-review:visible");
const feedback = modal.locator('[role="status"]');
const group = modal.getByLabel("Saved group");
const selectedOnly = modal.getByLabel("Selected only", { exact: true });
const search = modal.getByLabel("Search iFlows");
const filter = modal.getByLabel("Deployment status");
const row = (id) => modal.locator("tbody tr").filter({ has: page.getByLabel("Select " + id, { exact: true }) });
const btn = (name) => modal.getByRole("button", { name, exact: true });
const click = (name) => btn(name).click();
const approve = () => confirm.locator(".approve").click();
const select = async (...ids) => {
  for (const id of ids) await modal.getByLabel("Select " + id, { exact: true }).check();
};
const screenshot = (name) => page.screenshot({ path: "test-results/mim/" + (process.env.MIM_BROWSER || "chromium") + "-" + name + ".png", animations: "disabled" });
const ready = async () => {
  await expect(feedback).toContainText("iFlows ·");
  await expect(btn("Refresh")).toBeEnabled();
};
const refresh = async () => {
  await click("Refresh");
  await ready();
};
const open = async () => {
  await launchButton.click({ timeout: 15000 });
  await ready();
};
const action = async (name, summary) => {
  await click(name);
  if (name !== "Read log levels") await approve();
  await expect(btn("Refresh")).toBeEnabled({ timeout: 60000 });
  await expect(feedback).toContainText(name + " · " + summary);
};
const save = async (name, mode = "Save as group") => {
  await click(mode);
  await confirm.getByLabel("Group name").fill(name);
  await confirm.getByLabel("Group name").evaluate((input) => {
    for (const key of ["Enter", "Escape"]) input.dispatchEvent(new KeyboardEvent("keydown", { key, keyCode: 229, bubbles: true }));
  });
  await expect(confirm.getByLabel("Group name")).toHaveValue(name);
  await approve();
  await expect(feedback).toContainText("Group saved");
  await expect(group).toHaveValue(name);
};
let passed = 0;
async function check(title, test) {
  await test();
  expect(state.unexpected).toEqual([]);
  expect(errors).toEqual([]);
  expect(popups.length).toBe(0);
  expect(await worker.evaluate(() => tabAudit.switches)).toEqual([]);
  await expect.poll(() => context.pages().length).toBe(1);
  console.log("ok", ++passed, title);
}

try {
  console.log(context.browser()?.version(), process.env.MIM_BROWSER || "chromium");
  await check("default off, opt-in via real plugin manager and toolbar", async () => {
    await expect(launchButton).toHaveCount(0);
    expect(state.requests.filter((path) => path.includes(" /api/v1/"))).toEqual([]);
    await screenshot("before");
    await page.locator("#__more_plugins").click();
    const activate = page.locator('label[for="cpiHelper_popup_plugins-multiIflowManager"]');
    await activate.scrollIntoViewIfNeeded();
    await screenshot("activation");
    await activate.click();
    await confirm.locator(".deny").click();
    await expect(launchButton).toHaveCount(0);
    await activate.click();
    await approve();
    await expect(launchButton).toBeVisible({ timeout: 12000 });
    await page.keyboard.press("Escape");
    await screenshot("toolbar");
    await open();
  });
  await check("a late SAP announcement can be dismissed explicitly without changing preferences or closing other dialogs", async () => {
    await page.evaluate(() => {
      const news = document.createElement("section");
      news.setAttribute("role", "dialog");
      news.className = "cpiUiAnnouncementsDialog";
      news.innerHTML = '<h2>新闻和通告</h2><p>News item</p><input type="checkbox"><button id="news-closeBtn">关闭</button>';
      const close = news.querySelector("button");
      close.onmouseup = () => {
        news.hidden = true;
      };
      document.body.append(news);
      close.focus();
    });
    const news = page.locator(".cpiUiAnnouncementsDialog");
    const dismiss = btn("Dismiss SAP news");
    await expect(news).toBeVisible();
    await expect(dismiss).toBeVisible();
    await screenshot("news");
    await dismiss.click();
    await expect(news).toBeHidden();
    await expect(news.locator("input")).not.toBeChecked();
    await expect(dismiss).toBeHidden();
    await expect(search).toBeFocused();
    await news.evaluate((el) => {
      el.querySelector("h2").textContent = "Change Log Level";
      el.hidden = false;
      el.querySelector("button").focus();
    });
    await expect(dismiss).toBeHidden();
    await expect(news).toBeVisible();
    await news.evaluate((el) => el.remove());
  });
  await check("pagination, runtime status, safe rendering, filtered selections", async () => {
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(row("Audit")).toContainText("<img src=x>");
    await expect(modal.locator("img")).toHaveCount(0);
    await expect(row("Invoice")).toContainText("ERROR");
    await expect(row("Ship")).toContainText("Not listed");
    await expect(row("Ship").locator("td").nth(3)).toHaveAttribute("title", /visibility/);
    await search.evaluate((input) => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      input.value = "未完成";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true }));
    });
    await expect(search).toHaveValue("未完成");
    await expect(row("Ship")).toBeVisible();
    await search.evaluate((input) => {
      input.value = "order intake";
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    await expect(row("Ship")).toHaveCount(0);
    await search.fill("order intake");
    await select("Orders");
    await search.fill("ERP");
    await expect(modal.locator("tbody tr")).toHaveCount(3);
    await modal.getByLabel("Package", { exact: true }).selectOption("ERP");
    await filter.selectOption("STARTED");
    await search.fill("refund");
    await select("filtered iFlows");
    await expect(modal).toContainText("2 selected · 1 hidden");
    await click("Undeploy");
    for (const text of [new URL(east).host, "ERP / Refund", "Sales / Orders"]) await expect(confirm).toContainText(text);
    await expect(confirm).toContainText("2 iFlows · 2 packages");
    await expect(confirm).toContainText("1 hidden by filters");
    await expect(confirm.locator("li").filter({ hasText: "Sales / Orders" })).toContainText("Hidden by filters");
    await expect(confirm.locator("li").filter({ hasText: "ERP / Refund" })).not.toContainText("Hidden by filters");
    await expect(confirm.locator("li").first()).toContainText("Remove runtime v1.2.0");
    await screenshot("scope");
    await expect(page.getByRole("alertdialog", { name: "Undeploy 2 iFlows?" })).toHaveCount(1);
    await expect(page.locator(".cpiHelper_confirm_modal:visible .deny")).toBeFocused();
    await expect(modal).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(modal).toBeVisible();
    await expect(btn("Undeploy")).toBeEnabled();
    await expect(modal.locator(".actions strong")).toHaveText("2 selected · 1 hidden");
    expect(state.writes).toEqual([]);
    await filter.selectOption("");
    await modal.getByLabel("Package", { exact: true }).selectOption("");
    await search.fill("");
    await expect(search).toHaveValue("");
    await expect(row("Ship")).toBeVisible();
  });
  await check("overlapping groups, rename, duplicate prevention and membership update", async () => {
    await save("Billing");
    await select("Ship");
    await save("Logistics");
    await save("Fulfilment", "Rename");
    await click("Rename");
    await confirm.getByLabel("Group name").fill(" billing ");
    await approve();
    await expect(feedback).toContainText("unique");
    await modal.getByLabel("Select Refund", { exact: true }).uncheck();
    await click("Replace members");
    await approve();
    await expect(group.locator("option:checked")).toHaveText("Fulfilment (2)");
    await screenshot("light");
    await click("Close");
    await open();
    await group.selectOption("Fulfilment");
    await expect(selectedOnly).not.toBeChecked();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(modal.getByLabel("Select Orders", { exact: true })).toBeChecked();
    await expect(modal.getByLabel("Select Ship", { exact: true })).toBeChecked();
    await expect(modal.getByLabel("Select Refund", { exact: true })).not.toBeChecked();
    await selectedOnly.check();
    await expect(modal.locator("tbody tr")).toHaveCount(2);
    await expect(row("Refund")).toHaveCount(0);
    await group.selectOption("Billing");
    await expect(selectedOnly).toBeChecked();
    await expect(row("Refund")).toBeVisible();
    await group.selectOption("Fulfilment");
    await click("Delete");
    await approve();
    await expect(group.locator("option")).toHaveCount(2);
  });
  await check("full origin isolation with identical first host label and persistence after navigation", async () => {
    await page.goto(west + overview);
    await open();
    await expect(group.locator("option")).toHaveCount(1);
    await page.goto(east + overview);
    await open();
    await group.selectOption("Billing");
    await expect(selectedOnly).not.toBeChecked();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(modal.locator("tbody input:checked")).toHaveCount(2);
  });
  await check("only manual opt-in narrows the list during batch operations", async () => {
    await action("Read log levels", "2 succeeded");
    await expect(selectedOnly).not.toBeChecked();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(row("Orders").locator("td").nth(4)).toContainText("ERROR");
    await selectedOnly.check();
  });
  await check("reselecting a member changes the ordered plan without replacing the saved group", async () => {
    const first = modal.getByLabel("Select Orders", { exact: true });
    // The row is removed immediately, so check the filtered list after the click.
    await expect(first).toBeChecked();
    await first.click();
    await expect(row("Orders")).toHaveCount(0);
    await expect(row("Refund")).toBeVisible();
    await selectedOnly.uncheck();
    await expect(first).not.toBeChecked();
    await first.check();
    await expect(modal).toContainText("membership or order");
    await click("Deploy");
    await expect(confirm.locator("li").first()).toContainText("ERP / Refund");
    await confirm.locator(".deny").click();
    await group.selectOption("");
    await group.selectOption("Billing");
    await expect(modal).not.toContainText("membership or order");
    await click("Deploy");
    await expect(confirm.locator("li").first()).toContainText("Sales / Orders");
    await confirm.locator(".deny").click();
    await selectedOnly.check();
    expect(state.writes).toEqual([]);
  });
  await check("read and restore distinct original levels across reopen", async () => {
    await action("Enable Trace", "2 succeeded");
    await expect(selectedOnly).toBeChecked();
    await expect(modal.locator("tbody tr")).toHaveCount(2);
    await expect(row("Orders").locator("td").nth(4)).toContainText("TRACE");
    await screenshot("trace");
    await action("Enable Trace", "2 succeeded");
    expect(state.changes).toHaveLength(2);
    await click("Close");
    await open();
    await group.selectOption("Billing");
    await action("Restore levels", "2 succeeded");
    await expect(selectedOnly).not.toBeChecked();
    expect(state.changes.slice(0, 2).sort()).toEqual([
      ["Orders", "TRACE"],
      ["Refund", "TRACE"],
    ]);
    expect(state.changes.slice(2).sort()).toEqual([
      ["Orders", "ERROR"],
      ["Refund", "INFO"],
    ]);
    await action("Restore levels", "0 succeeded · 2 failed");
    expect(state.changes).toHaveLength(4);
  });
  await check("read-only monitor, external change, pre-existing Trace and missing baseline", async () => {
    state.readOnly = "Orders";
    await action("Enable Trace", "1 succeeded · 1 failed");
    await expect(row("Orders")).toContainText("read-only");
    state.readOnly = null;
    state.levels.set("Refund", "DEBUG");
    await action("Restore levels", "0 succeeded · 2 failed");
    await expect(row("Orders")).toContainText("No saved level");
    await expect(row("Refund")).toContainText("Changed outside");
    await click("Clear");
    await select("Audit");
    await action("Enable Trace", "1 succeeded");
    await action("Restore levels", "0 succeeded · 1 failed");
    expect(state.changes).toHaveLength(5);
    await click("Clear");
  });
  await check("ARIA combobox, persistence check and deployment identity", async () => {
    state.combo = true;
    state.ignoreChange = true;
    await select("Orders");
    await action("Enable Trace", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Orders")).toContainText("not confirmed");
    state.ignoreChange = false;
    await action("Enable Trace", "1 succeeded");
    state.runtime.get("Orders").DeployedOn = "/Date(1621463557739)/";
    await refresh();
    await action("Restore levels", "0 succeeded · 1 failed");
    expect(state.levels.get("Orders")).toBe("TRACE");
    state.runtime.get("Orders").DeployedOn = "/Date(1521463557739)/";
    await refresh();
    await action("Restore levels", "1 succeeded");
    expect(state.levels.get("Orders")).toBe("ERROR");
    state.combo = false;
    await click("Clear");
  });
  await check("wrong monitor identity fails closed", async () => {
    const count = state.changes.length;
    state.wrongId = true;
    await select("Orders");
    await action("Enable Trace", "0 succeeded · 1 failed");
    expect(state.changes).toHaveLength(count);
    state.wrongId = false;
    await click("Clear");
  });
  await check("the monitor page recognizes an already restored level without submitting a second change", async () => {
    await select("Orders");
    await action("Enable Trace", "1 succeeded");
    await expect(row("Orders").locator("td").nth(4)).toContainText("Restore to ERROR");
    const count = state.changes.length;
    state.levels.set("Orders", "ERROR");
    await action("Restore levels", "1 succeeded");
    await expect(row("Orders")).toContainText("Already ERROR · no change");
    expect(state.changes).toHaveLength(count);
    await click("Clear");
  });
  await check("deploy task polling, partial failure and verified undeployment", async () => {
    await select("Ship", "Invoice");
    state.build = { Ship: ["DEPLOYING", "SUCCESS"], Invoice: ["FAIL"] };
    await click("Deploy");
    await approve();
    await expect(row("Ship")).toContainText("Building");
    await expect(selectedOnly).not.toBeChecked();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(btn("Deploy")).toBeDisabled();
    await expect(row("Invoice")).toContainText("Build FAIL");
    await expect(row("Ship")).toContainText("Building");
    await expect(feedback).toContainText("1 succeeded · 1 failed");
    await expect(row("Invoice")).toContainText("Build FAIL");
    await modal.getByLabel("Issues only").check();
    await expect(modal.locator("tbody tr")).toHaveCount(1);
    await modal.getByLabel("Issues only").uncheck();
    await expect(row("Ship")).toContainText("STARTED");
    await screenshot("partial");
    expect([...state.writes].sort()).toEqual(["Deploy Invoice", "Deploy Ship"]);
    await action("Undeploy", "2 succeeded");
    await expect(selectedOnly).not.toBeChecked();
    await expect(row("Ship")).toContainText("Not deployed");
    await expect(row("Invoice")).toContainText("Not deployed");
    expect(state.writes.slice(-2)).toEqual(["Undeploy Ship", "Undeploy Invoice"]);
    await click("Clear");
  });
  await check("untrusted runtime 404s block submission and a write timeout stays unconfirmed", async () => {
    const key = "GET /api/v1/IntegrationRuntimeArtifacts('Ship')";
    const submit = "POST /api/v1/DeployIntegrationDesigntimeArtifact";
    await select("Ship");
    const atom = '<error xmlns="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata"><code>Not Found</code><message xml:lang="en">Requested entity could not be found.</message></error>';
    for (const body of [
      "<html>HIDDEN</html>", "{}", "", '{"error":{"code":"Not Found"}}',
      '{"error":{"code":"Not Found","message":{"value":"Unknown route"}}}',
      atom.replace("ado/2007", "other"), atom.replace("</error>", "<code>Not Found</code></error>"),
      atom.replace("Requested entity", "Requested route"), "<!DOCTYPE error>" + atom,
    ]) {
      state.faults[key] = (route) => route.fulfill({ status: 404, contentType: "application/json", body });
      const before = state.requests.length;
      await action("Deploy", "0 succeeded · 1 failed");
      expect(state.requests.slice(before)).not.toContain(submit);
      await expect(row("Ship")).not.toContainText("HIDDEN");
    }
    state.faults = { [submit]: 408 };
    const before = state.requests.length;
    await action("Deploy", "0 succeeded · 0 failed · 1 unconfirmed");
    expect(state.requests.slice(before).filter((r) => r === submit)).toHaveLength(1);
    await click("Deploy");
    await expect(confirm).toContainText("Previous Deploy unconfirmed");
    await confirm.locator(".deny").click();
    expect(state.requests.slice(before).filter((r) => r === submit)).toHaveLength(1);
    state.faults = {};
    await click("Clear");
    await refresh();
  });
  await check("403, missing CSRF, network loss and stale design block success", async () => {
    await select("Ship");
    const submit = "POST /api/v1/DeployIntegrationDesigntimeArtifact";
    state.faults[submit] = 403;
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Ship")).toContainText("Access denied");
    state.faults[submit] = "offline";
    await action("Deploy", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Ship")).toContainText("Connection interrupted");
    state.faults = { "GET /api/v1/": (route) => route.fulfill({ body: "" }) };
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Ship")).toContainText("Missing CSRF");
    state.faults = {};
    const design = state.designs.find((d) => d.Id === "Ship");
    design.Version = "2.0.0";
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Ship")).toContainText("Design changed");
    design.Version = "1.2.0";
    expect(state.writes).toHaveLength(4);
    await click("Clear");
  });
  await check("stop queue keeps in-flight verification and skips later writes", async () => {
    await select("Ship", "Invoice");
    await click("Deploy");
    await confirm.getByLabel("Wait for start").check();
    await approve();
    await expect(row("Ship")).toContainText("Building");
    await click("Stop queue");
    await expect(feedback).toContainText("1 stopped");
    expect(state.writes).toHaveLength(5);
    await click("Clear");
  });
  await check("refresh does not combine an empty table with stale package counts", async () => {
    const key = "GET /api/v1/IntegrationPackages";
    let held;
    state.faults[key] = (route) => {
      held = route;
    };
    await click("Refresh");
    await expect.poll(() => !!held).toBe(true);
    await expect(modal.locator(".multiIflowManager-stats")).toHaveText("Refreshing inventory…");
    await expect(modal.locator(".multiIflowManager-version")).toHaveText("v" + (await modal.getAttribute("data-version")));
    delete state.faults[key];
    await held.fulfill({ json: { d: { results: state.packages } } });
    await ready();
    await expect(modal.locator(".multiIflowManager-stats")).toHaveText("5 of 5 iFlows · 2 packages");
  });
  await check("corrupt local groups cannot overwrite saved data and refresh recovers after repair", async () => {
    const key = "multiIflowManager:" + east + ":groups";
    const original = await worker.evaluate((key) => chrome.storage.local.get(key), key);
    expect(original[key]).toEqual([{ name: "Billing", ids: ["Orders", "Refund"] }]);
    const set = (data) => worker.evaluate((data) => chrome.storage.local.set(data), data);
    try {
      for (const groups of [null, [{ name: "Empty", ids: [] }], [{ name: "Repeated", ids: ["Orders", "Orders"] }], [...original[key], { name: "BILLING", ids: ["Invoice"] }]]) {
        await set({ [key]: groups });
        await refresh();
        await expect(modal).toContainText("Cannot read local groups. Saving is disabled.");
        await expect(group.locator("option")).toHaveCount(1);
        await select("Orders");
        await expect(btn("Save as group")).toBeDisabled();
        expect(await worker.evaluate((key) => chrome.storage.local.get(key), key)).toEqual({ [key]: groups });
      }
    } finally {
      await set(original);
      await refresh();
    }
    await expect(btn("Save as group")).toBeEnabled();
    await expect(group.locator("option")).toHaveCount(2);
    await click("Clear");
  });
  await check("unknown runtime, malformed inventory, partial package denial and unavailable members", async () => {
    state.faults = { "GET /api/v1/IntegrationRuntimeArtifacts": (route) => route.fulfill({ json: { d: { foo: [] } } }) };
    await refresh();
    await expect(row("Orders")).toContainText("Unknown");
    await expect(modal).toContainText("Runtime status unavailable");
    await select("Orders");
    await expect(btn("Undeploy")).toBeDisabled();
    expect(state.writes).toHaveLength(5);
    await click("Clear");
    state.faults = { "GET /api/v1/IntegrationPackages('ERP')/IntegrationDesigntimeArtifacts": 403 };
    await refresh();
    await expect(modal).toContainText("Access denied");
    await group.selectOption("Billing");
    await expect(modal).toContainText("Unavailable members");
    await expect(btn("Deploy")).toBeDisabled();
    await click("Exclude unavailable");
    await expect(modal).toContainText("Selection differs");
    await expect(btn("Replace members")).toBeEnabled();
    await expect(group.locator("option:checked")).toHaveText("Billing (2)");
    await click("Clear");
    state.faults = { "GET /api/v1/IntegrationPackages": 401 };
    await refresh();
    await expect(modal).toContainText("Session expired");
    await expect(modal.locator("tbody tr")).toHaveCount(0);
    state.faults = { "GET /api/v1/IntegrationPackages": "offline" };
    await refresh();
    await expect(modal).toContainText("Connection interrupted");
    state.faults = { "GET /api/v1/IntegrationPackages": (route) => route.fulfill({ json: { d: { results: [], __next: west + "/api/v1/IntegrationPackages" } } }) };
    await refresh();
    await expect(modal).toContainText("Invalid continuation");
    state.faults = {};
    state.designs.push(state.designs[0]);
    await refresh();
    await expect(modal).toContainText("Duplicate design ID");
    await expect(row("Orders")).toHaveCount(0);
    state.designs.pop();
    await refresh();
  });
  await check("duplicate package identities stop before detail reads", async () => {
    const n = state.requests.length;
    state.packages.push({ ...state.packages[0] });
    await refresh();
    await expect(modal).toContainText("duplicate package identity");
    await expect(modal.locator("tbody tr")).toHaveCount(0);
    expect(state.requests.slice(n).some((r) => r.includes("/IntegrationDesigntimeArtifacts"))).toBe(false);
    state.packages.pop();
    await refresh();
  });
  await check("runtime 5xx keeps the design inventory read-only until refresh", async () => {
    state.faults = { "GET /api/v1/IntegrationRuntimeArtifacts": 503 };
    await refresh();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(modal).toContainText("Runtime status unavailable");
    await expect(modal.locator("tbody tr").first()).toContainText("Unknown");
    await select("Orders");
    await expect(btn("Deploy")).toBeDisabled();
    await expect(btn("Undeploy")).toBeDisabled();
    state.faults = {};
    await refresh();
    await expect(modal.locator("tbody tr").first()).not.toContainText("Unknown");
    await click("Clear");
  });
  await check("runtime HTML and network failures preserve the design inventory", async () => {
    state.faults = {
      "GET /api/v1/IntegrationRuntimeArtifacts": (route) => route.fulfill({ contentType: "text/html", body: "<!DOCTYPE html><html>PRIVATE</html>" }),
    };
    await refresh();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(modal).toContainText("Runtime status unavailable");
    await expect(modal).not.toContainText("PRIVATE");
    await expect(modal.locator("tbody tr").first()).toContainText("Unknown");
    state.faults = { "GET /api/v1/IntegrationRuntimeArtifacts": "offline" };
    await refresh();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await expect(modal).toContainText("Runtime status unavailable");
    await expect(btn("Enable Trace")).toBeDisabled();
    state.faults = {};
    await refresh();
    await expect(modal.locator("tbody tr").first()).not.toContainText("Unknown");
  });
  await check("transitional runtime blocks a second deploy and Escape clears the search", async () => {
    const current = state.runtime.get("Orders");
    const previous = current.Status;
    current.Status = "STARTING";
    await refresh();
    await search.fill("Orders");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await select("Orders");
    const n = state.requests.length;
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Orders")).toContainText("Runtime not settled");
    expect(state.requests.slice(n).filter((r) => r.startsWith("POST "))).toEqual([]);
    current.Status = previous;
    await click("Clear");
    await refresh();
  });
  await check("inventory stops at 302, 401 and 429, rejects URL credentials and recovers on refresh", async () => {
    const original = state.packages;
    state.packages = Array.from({ length: 19 }, (_, i) => ({ Id: "Group" + i, Name: "Group" + i }));
    // A real package may itself be called Runtime. Only its read fails.
    state.packages[0] = { Id: "Runtime", Name: "Runtime" };
    const initial = state.requests.length;
    state.faults = Object.fromEntries(state.packages.map(({ Id }) => ["GET /api/v1/IntegrationPackages('" + Id + "')/IntegrationDesigntimeArtifacts",
      Id === "Runtime" ? 401 : async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        await route.fulfill({ json: { d: { results: [] } } });
      }]));
    await refresh();
    await expect(modal).toContainText("Session expired");
    expect(state.requests.slice(initial).filter((r) => r.endsWith("/IntegrationDesigntimeArtifacts")).length).toBeLessThanOrEqual(5);
    for (const status of [401, 429, 302]) {
      const fault = status === 302 ? (route) => route.fulfill({ status, headers: { Location: "/unexpected-redirect" } }) : status;
      const start = state.requests.length;
      state.faults = Object.fromEntries(state.packages.map(({ Id }) => ["GET /api/v1/IntegrationPackages('" + Id + "')/IntegrationDesigntimeArtifacts", fault]));
      await refresh();
      await expect(modal).toContainText(status === 401 ? "Session expired" : status === 302 ? "Check your sign-in" : "Rate limited");
      const attempts = state.requests.slice(start).filter((r) => r.endsWith("/IntegrationDesigntimeArtifacts"));
      expect(attempts.length).toBeGreaterThan(0);
      expect(attempts.length).toBeLessThanOrEqual(5);
      await expect(modal.locator("tbody tr")).toHaveCount(0);
    }
    state.packages = original;
    state.faults = { "GET /api/v1/IntegrationPackages": (route) => route.fulfill({ json: { d: { results: [], __next: east.replace("://", "://invalid@") + "/api/v1/IntegrationPackages?next=2" } } }) };
    await refresh();
    await expect(modal).toContainText("Invalid continuation");
    state.faults = {};
    await refresh();
    await expect(row("Invoice")).toHaveCount(1);
    expect(state.writes).toHaveLength(5);
  });
  await check("sign-in pages stop the queue even under HTTP 200, without displaying the response", async () => {
    const original = state.packages;
    state.packages = Array.from({ length: 12 }, (_, i) => ({ Id: "Group" + i, Name: "Group" + i }));
    for (const contentType of ["text/html", "application/json"]) {
      const before = state.requests.length;
      state.faults = Object.fromEntries(state.packages.map(({ Id }) => ["GET /api/v1/IntegrationPackages('" + Id + "')/IntegrationDesigntimeArtifacts", (route) => route.fulfill({ contentType, body: "<!DOCTYPE html><html>HIDDEN</html>" })]));
      await refresh();
      await expect(modal).toContainText("Check your sign-in");
      await expect(modal).not.toContainText("HIDDEN");
      const calls = state.requests.slice(before).filter((r) => r.endsWith("/IntegrationDesigntimeArtifacts"));
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.length).toBeLessThanOrEqual(5);
    }
    state.packages = original;
    state.faults = {};
    await refresh();
    await expect(row("Invoice")).toHaveCount(1);
    expect(state.writes).toHaveLength(5);
  });
  await check("runtime ERROR after successful build and failed task lookup", async () => {
    state.afterDeploy = "ERROR";
    state.build = {};
    await select("Invoice");
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Invoice")).toContainText("Runtime ERROR");
    state.faults = { "GET /api/v1/BuildAndDeployStatus(TaskId='task-7')": 503 };
    await action("Deploy", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Invoice")).toContainText("503");
    state.faults = {};
    await click("Clear");
  });
  await check("dark SAP theme and compact viewport", async () => {
    await page.evaluate(() => {
      document.documentElement.classList.add("sapUiTheme-sap_horizon_dark");
      document.documentElement.style.cssText =
        "--sapTextColor:#f5f6f7;--sapGroup_ContentBackground:#1d2d3e;--sapBackgroundColor:#162333;--sapContent_LabelColor:#b6c8dd;--sapField_Background:#1d2d3e;--sapLinkColor:#91c8ff;--sapGroup_ContentBorderColor:#40566e;--sapButton_Background:#1d2d3e;--sapButton_TextColor:#91c8ff;--sapInformationBackground:#10365b;--sapPositiveTextColor:#97dd40;--sapNegativeTextColor:#ff8888";
    });
    await select("Orders");
    await screenshot("dark");
    await click("Undeploy");
    await expect(confirm.locator(".deny")).toBeFocused();
    const header = confirm.locator(".header");
    await expect(header).toHaveCSS("background-color", await modal.locator(":scope > .header").evaluate((el) => getComputedStyle(el).backgroundColor));
    await screenshot("scope-dark");
    await confirm.locator(".deny").click();
    await expect(btn("Deploy")).toBeEnabled();
    await page.setViewportSize({ width: 810, height: 630 });
    expect(await modal.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight && el.scrollWidth === el.clientWidth)).toBe(true);
    await expect(feedback).toBeInViewport({ ratio: 1 });
    await screenshot("compact");
    await click("Close");
  });
  await check("same-version deployment ignores stale STARTED after build SUCCESS", async () => {
    await open();
    await select("Orders");
    state.delayPublication = true;
    const previous = state.runtime.get("Orders").DeployedOn;
    const key = "GET /api/v1/IntegrationRuntimeArtifacts('Orders')";
    const reads = () => state.requests.filter((item) => item === key).length;
    const count = reads();
    await action("Deploy", "0 succeeded · 1 failed");
    expect(state.runtime.get("Orders").DeployedOn).not.toBe(previous);
    expect(reads() - count).toBeGreaterThanOrEqual(3);
    await expect(row("Orders")).toContainText("Runtime ERROR");
    state.delayPublication = false;
    state.afterDeploy = "STARTED";
    await action("Deploy", "1 succeeded");
    await click("Clear");
  });
  await check("large inventory, filter and selection all run locally", async () => {
    const size = state.designs.length;
    for (let n = 0; n < 500; n++) state.designs.push({ Id: "Sample-" + n, Name: "Interface " + n, PackageId: "Sales", Version: "1.0.0" });
    await refresh();
    await expect(modal.locator("tbody tr")).toHaveCount(505);
    const writes = state.writes.length;
    const requests = () => state.requests.filter((p) => p.includes(" /api/v1/")).length;
    const before = requests();
    await search.fill("sample-499");
    await row("Sample-499").locator("td").nth(1).click();
    await click("Reset filters");
    await expect(modal.locator("tbody tr")).toHaveCount(505);
    await expect(modal.getByLabel("Select Sample-499", { exact: true })).toBeChecked();
    await expect(selectedOnly).not.toBeChecked();
    await save("Long list");
    await click("Clear");
    await group.selectOption("Long list");
    await expect(row("Sample-499")).toBeInViewport();
    await expect(modal.locator("thead")).toBeInViewport();
    await expect(row("Sample-499").locator("input")).toBeChecked();
    await screenshot("large");
    await row("Sample-499").locator("input").press("Space");
    await expect(row("Sample-499").locator("input")).not.toBeChecked();
    await click("Delete");
    await approve();
    expect(requests()).toBe(before);
    expect(state.writes).toHaveLength(writes);
    state.designs.length = size;
    await click("Close");
  });
  await check("a deployment omitted from the list cannot be overwritten after individual readback", async () => {
    const before = state.writes.length;
    const key = "GET /api/v1/IntegrationRuntimeArtifacts";
    state.faults[key] = (route) => route.fulfill({ json: { d: { results: [] } } });
    await open();
    await expect(row("Refund")).toContainText("Not listed");
    await select("Refund");
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("Runtime changed");
    await expect(row("Refund")).toContainText("STARTED");
    expect(state.writes).toHaveLength(before);
    delete state.faults[key];
    await click("Clear");
    await click("Close");
  });
  await check("deployment review distinguishes new, same-version and replacement targets before any requests", async () => {
    const design = state.designs.find((d) => d.Id === "Invoice");
    const previous = design.Version;
    const ship = state.runtime.get("Ship");
    state.runtime.delete("Ship");
    design.Version = "2.1.0";
    await open();
    await select("Refund", "Invoice", "Ship");
    const calls = state.requests.length;
    await click("Deploy");
    await expect(confirm.locator("li").filter({ hasText: "ERP / Refund" })).toContainText("Redeploy v1.2.0");
    await expect(confirm.locator("li").filter({ hasText: "ERP / Refund" })).toContainText(/Deployed \d{4}-\d{2}-\d{2} .* UTC/);
    await expect(confirm.locator("li").filter({ hasText: "Sales / Ship" })).not.toContainText("Deployed ");
    await expect(confirm.locator("li").filter({ hasText: "ERP / Invoice" })).toContainText("v1.2.0 → v2.1.0");
    await expect(confirm.locator("li").filter({ hasText: "Sales / Ship" })).toContainText("Not listed → v1.2.0");
    await expect(confirm).toContainText("Deployment may replace a running version");
    // Partial SAP themes can supply dark text tokens without a matching warning surface.
    const ratio = await confirm.locator(".multiIflowManager-note").evaluate((node) => {
      const style = getComputedStyle(node);
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const luminance = (color) => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const a = luminance(style.backgroundColor), b = luminance(style.color);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    console.log("Deployment notice contrast", ratio.toFixed(2));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    await screenshot("deploy-review");
    await confirm.locator(".deny").click();
    expect(state.requests.slice(calls).filter((p) => p.includes("/api/"))).toEqual([]);
    design.Version = previous;
    if (ship) state.runtime.set("Ship", ship);
    await click("Close");
  });
  await check("China workspace catalog, fuzzy monitor match and localized SAPUI5 log level", async () => {
    state.levels.set("Refund", "INFO");
    state.designs.find((d) => d.Id === "Refund").Name = "Refund";
    await page.goto(china + overview);
    await open();
    await expect(modal.locator("tbody tr")).toHaveCount(5);
    await select("Refund");
    await action("Enable Trace", "1 succeeded");
    expect(state.levels.get("Refund")).toBe("TRACE");
    await action("Restore levels", "1 succeeded");
    expect(state.levels.get("Refund")).toBe("INFO");
  });
  await check("locked and draft items are identified and skipped without opening SAP pages", async () => {
    const locked = state.designs.find((d) => d.Id === "Invoice");
    const draft = state.designs.find((d) => d.Id === "Audit");
    locked.locked = true;
    const version = draft.Version;
    draft.Version = "Draft";
    await refresh();
    await click("Clear");
    await select("Invoice", "Audit");
    const pages = await worker.evaluate(() => tabAudit.created);
    const calls = state.requests.length;
    await click("Deploy");
    await expect(confirm).toContainText("2 blocked · counted as failed without submission");
    await expect(confirm).toContainText("Blocked · Design locked");
    await expect(confirm).toContainText("Blocked · Save a version");
    await expect(confirm).toContainText("2 iFlows · 1 package");
    await approve();
    await expect(feedback).toContainText("0 succeeded · 2 failed");
    expect(state.requests.slice(calls).filter((p) => p.includes("/api/"))).toEqual([]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages);
    locked.locked = false;
    draft.Version = version;
    await click("Clear");
    await refresh();
    await select("Refund");
  });
  await check("SAP package actions, runtime profile guard and deployment readback", async () => {
    const before = state.runtime.get("Refund").DeployedOn;
    const previousTitle = await row("Refund").locator("td").nth(3).getAttribute("title");
    state.wrongProfile = true;
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("runtime profile");
    expect(state.runtime.get("Refund").DeployedOn).toBe(before);
    state.wrongProfile = false;
    await action("Deploy", "1 succeeded");
    expect(state.runtime.get("Refund").DeployedOn).not.toBe(before);
    await expect(row("Refund").locator("td").nth(3)).not.toHaveAttribute("title", previousTitle);
    await expect(row("Refund")).toContainText(/Prepare [\d.]+ s · Deploy [\d.]+ s · Start [\d.]+ s/);
  });
  await check("inline Escape cancel, cross-package deployment overlaps start verification", async () => {
    await select("Orders");
    await click("Deploy");
    const ordered = confirm.getByLabel("Wait for start");
    await expect(ordered).not.toBeChecked();
    await ordered.check();
    await expect(confirm).toContainText("One deployment at a time");
    await expect(confirm).not.toContainText("concurrent deployments");
    await ordered.uncheck();
    await expect(confirm).toContainText("concurrent deployments");
    await page.keyboard.press("Escape");
    await expect(btn("Deploy")).toBeEnabled();
    state.holdFirst = true;
    await action("Deploy", "2 succeeded");
    expect(state.overlap).toBe(true);
    state.holdFirst = false;
  });
  await check("dependent deployments wait for startup in selection order", async () => {
    state.serial = [];
    await click("Deploy");
    await confirm.getByLabel("Wait for start").check();
    await approve();
    await expect(btn("Refresh")).toBeEnabled({ timeout: 40000 });
    await expect(feedback).toContainText("2 succeeded");
    expect(state.serial).toEqual(["Refund", "Orders"]);
    state.serial = null;
    await click("Clear");
    await select("Refund");
  });
  await check("one background page per package, one submission per flow in selection order", async () => {
    await select("Invoice", "Audit");
    const pages = await worker.evaluate(() => tabAudit.created);
    state.serial = [];
    await action("Deploy", "3 succeeded");
    expect(state.serial).toEqual(["Refund", "Invoice", "Audit"]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages + 1);
  });
  for (const afterSubmit of [false, true]) {
    await check("background package sign-in page stops the queue " + (afterSubmit ? "after submission" : "before submission"), async () => {
      const key = "GET /api/v1/IntegrationRuntimeArtifacts('Refund')";
      state.serial = [];
      let reads = 0;
      state.faults[key] = (route) => {
        if (++reads === 1 && afterSubmit) return route.fulfill({ json: { d: state.runtime.get("Refund") } });
        return route.fulfill({ contentType: afterSubmit ? "application/json" : "text/html", body: "<html>HIDDEN</html>" });
      };
      await action("Deploy", afterSubmit ? "0 succeeded · 0 failed · 1 unconfirmed · 2 stopped" : "0 succeeded · 1 failed · 0 unconfirmed · 2 stopped");
      await expect(row("Refund")).toContainText("Check your sign-in");
      await expect(row("Invoice")).toContainText("Stopped · check SAP sign-in");
      await expect(row("Audit")).toContainText("Stopped · check SAP sign-in");
      await expect(row("Refund")).not.toContainText("HIDDEN");
      expect(state.serial).toEqual(afterSubmit ? ["Refund"] : []);
      expect(reads).toBe(afterSubmit ? 2 : 1);
      delete state.faults[key];
      await refresh();
    });
  }
  await check("each reused page rechecks the runtime and closes after a failed item", async () => {
    const pages = await worker.evaluate(() => tabAudit.created);
    state.serial = [];
    state.runtime.get("Invoice").DeployedOn = "2030-01-01T00:00:00.000Z";
    await action("Deploy", "2 succeeded · 1 failed");
    await expect(row("Invoice")).toContainText("Runtime changed");
    expect(state.serial).toEqual(["Refund", "Audit"]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages + 2);
    await refresh();
  });
  await check("a lingering SAP dialog forces a fresh tab for the next deployment", async () => {
    const pages = await worker.evaluate(() => tabAudit.created);
    state.serial = [];
    state.linger = "Refund";
    await action("Deploy", "3 succeeded");
    expect(state.serial).toEqual(["Refund", "Invoice", "Audit"]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages + 2);
    state.linger = null;
  });
  await check("stop during package loading cancels the preparing item and the rest of its queue", async () => {
    state.serial = [];
    await click("Deploy");
    await approve();
    await expect(row("Refund")).toContainText("Opening package");
    await click("Stop queue");
    await expect(feedback).toContainText("0 succeeded · 0 failed · 0 unconfirmed · 3 stopped", { timeout: 5000 });
    expect(state.serial).toEqual([]);
    state.serial = null;
    await click("Clear");
    await select("Refund");
  });
  await check("a runtime change during monitor startup blocks Trace", async () => {
    const changed = state.changes.length;
    const opened = context.waitForEvent("page");
    await click("Enable Trace");
    await approve();
    await opened;
    state.runtime.get("Refund").DeployedOn = new Date().toISOString();
    await expect(feedback).toContainText("1 failed", { timeout: 16000 });
    await expect(row("Refund")).toContainText("Runtime changed");
    expect(state.changes).toHaveLength(changed);
    await refresh();
  });
  await check("closing the temporary tab fails safely and releases the batch", async () => {
    const created = context.waitForEvent("page");
    await click("Read log levels");
    const temp = await created;
    await temp.waitForURL(/monitoring\/Artifacts/);
    await temp.close();
    await expect(feedback).toContainText("1 failed");
    await expect(btn("Refresh")).toBeEnabled();
  });
  await check("direct monitoring shares the list and CSRF per batch and opens zero tabs", async () => {
    state.direct = true;
    const pages = await worker.evaluate(() => tabAudit.created);
    const start = state.requests.length;
    await select("Orders");
    state.levels.set("Orders", "ERROR");
    await action("Read log levels", "2 succeeded");
    await action("Enable Trace", "2 succeeded");
    await expect(row("Orders").locator("td").nth(4)).toContainText("TRACE");
    await click("Restore levels");
    await expect(confirm.locator("li")).toHaveText([/Refund .*Restore INFO$/, /Orders .*Restore ERROR$/]);
    await approve();
    await expect(feedback).toContainText("Restore levels · 2 succeeded");
    expect([state.levels.get("Refund"), state.levels.get("Orders")]).toEqual(["INFO", "ERROR"]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages);
    const recent = state.requests.slice(start);
    expect(recent.filter((path) => path === "GET " + ops + "sListCommand")).toHaveLength(3);
    expect(recent.filter((path) => path === "GET /api/1.0/user")).toHaveLength(2);
    await click("Clear");
    await select("Refund");
  });
  await check("verified expiry after reopening retires the baseline and protects a later independent Trace", async () => {
    await action("Enable Trace", "1 succeeded");
    await click("Close");
    await open();
    await select("Refund");
    await action("Read log levels", "1 succeeded");
    await expect(row("Refund").locator("td").nth(4)).toContainText("Restore to INFO");
    const start = state.requests.length;
    state.levels.set("Refund", "INFO");
    await action("Read log levels", "1 succeeded");
    await expect(row("Refund").locator("td").nth(4)).toContainText("Back to original level");
    state.levels.set("Refund", "TRACE");
    await action("Read log levels", "1 succeeded");
    await expect(row("Refund").locator("td").nth(4)).toContainText("No saved level");
    await action("Restore levels", "0 succeeded · 1 failed");
    expect(state.requests.slice(start).filter((path) => path.startsWith("POST "))).toEqual([]);
    expect(state.levels.get("Refund")).toBe("TRACE");
    state.levels.set("Refund", "INFO");
  });
  await check("expiry before restore is a verified no-op and retires the local record", async () => {
    await action("Enable Trace", "1 succeeded");
    state.levels.set("Refund", "INFO");
    const start = state.requests.length;
    await action("Restore levels", "1 succeeded");
    await expect(row("Refund")).toContainText("Already INFO · no change");
    await action("Restore levels", "0 succeeded · 1 failed");
    expect(state.requests.slice(start).filter((path) => path.startsWith("POST "))).toEqual([]);
  });
  await check("a refused Trace never claims another user's later Trace or starts a restore request", async () => {
    const count = state.changes.length;
    state.faults = { ["POST " + ops + "SetMplLogLevelCommand"]: 403 };
    await action("Enable Trace", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("Access denied");
    state.faults = {};
    state.levels.set("Refund", "TRACE");
    const start = state.requests.length;
    await click("Restore levels");
    await expect(confirm.locator("li")).toContainText("No saved level");
    await approve();
    await expect(feedback).toContainText("0 succeeded · 1 failed");
    expect(state.requests.slice(start).filter((p) => p.includes(ops) || p.includes("/api/"))).toEqual([]);
    expect(state.changes).toHaveLength(count);
    expect(state.levels.get("Refund")).toBe("TRACE");
    state.levels.set("Refund", "INFO");
  });
  await check("a rejected second Trace after expiry cannot revive a previous confirmed record", async () => {
    await action("Enable Trace", "1 succeeded");
    state.levels.set("Refund", "INFO");
    state.faults = { ["POST " + ops + "SetMplLogLevelCommand"]: 403 };
    await action("Enable Trace", "0 succeeded · 1 failed");
    state.faults = {};
    state.levels.set("Refund", "TRACE");
    const start = state.requests.length;
    await action("Restore levels", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("No saved level");
    expect(state.requests.slice(start).filter((p) => p.startsWith("POST "))).toEqual([]);
    expect(state.levels.get("Refund")).toBe("TRACE");
    state.levels.set("Refund", "INFO");
  });
  await check("a restore target changed during review blocks the write and keeps the original choice visible", async () => {
    await action("Enable Trace", "1 succeeded");
    await click("Restore levels");
    await expect(confirm.locator("li")).toContainText("Restore INFO");
    const key = "multiIflowManager:" + china + ":trace:Refund";
    const replace = (level) =>
      worker.evaluate(
        async ({ key, level }) => {
          const saved = (await chrome.storage.local.get(key))[key];
          await chrome.storage.local.set({ [key]: { ...saved, level } });
        },
        { key, level }
      );
    const start = state.changes.length;
    await replace("ERROR");
    await approve();
    await expect(row("Refund")).toContainText("Saved level changed");
    expect(state.changes).toHaveLength(start);
    expect(state.levels.get("Refund")).toBe("TRACE");
    await replace("INFO");
    await action("Restore levels", "1 succeeded");
    expect(state.levels.get("Refund")).toBe("INFO");
  });
  await check("authorization, identity or CSRF failure never falls through to SAP pages", async () => {
    const count = state.changes.length;
    const pages = await worker.evaluate(() => tabAudit.created);
    state.faults = { ["GET " + ops + "sListCommand"]: 403 };
    await action("Read log levels", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("Access denied");
    state.faults = { "GET /api/1.0/user": (route) => route.fulfill({ json: {} }) };
    await action("Enable Trace", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("Missing CSRF");
    state.faults = {};
    state.mismatch = true;
    await action("Enable Trace", "0 succeeded · 1 failed");
    state.mismatch = false;
    expect(state.changes).toHaveLength(count);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages);
  });
  await check("a warm detail read must match the fresh deployment before writing", async () => {
    const count = state.changes.length;
    const original = state.runtime.get("Refund").DeployedOn;
    state.runtime.get("Refund").DeployedOn = "2030-01-01T00:00:00.000Z";
    await action("Enable Trace", "0 succeeded · 1 failed");
    await expect(row("Refund")).toContainText("Runtime changed");
    expect(state.changes).toHaveLength(count);
    state.runtime.get("Refund").DeployedOn = original;
    await action("Read log levels", "1 succeeded");
    await expect(feedback).toContainText(/ · [0-9]+\.[0-9]{2} s$/);
  });
  await check("bad 200 acknowledgement or unchanged level stays unconfirmed without retries", async () => {
    const count = state.changes.length;
    state.ignoreChange = true;
    state.badAck = true;
    await action("Enable Trace", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Refund")).toContainText("acknowledgement");
    state.badAck = false;
    await action("Enable Trace", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Refund")).toContainText("not confirmed");
    state.ignoreChange = false;
    expect(state.changes).toHaveLength(count + 2);
    await action("Read log levels", "1 succeeded");
    await click("Restore levels");
    await expect(confirm.locator("li")).toContainText("Restore INFO");
    await confirm.locator(".deny").click();
  });
  await check("delayed Trace keeps its original level through a premature restore", async () => {
    const start = state.requests.length;
    await action("Restore levels", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Refund")).toContainText("Trace not yet confirmed");
    expect(state.requests.slice(start).filter((p) => p.startsWith("POST "))).toEqual([]);
    state.levels.set("Refund", "TRACE");
    await action("Restore levels", "1 succeeded");
    expect(state.levels.get("Refund")).toBe("INFO");
    expect(state.requests.slice(start).filter((p) => p.startsWith("POST "))).toHaveLength(1);
  });
  await check("runtime 404 with inaccessible collection cannot confirm undeployment", async () => {
    state.faults = { "GET /api/v1/IntegrationRuntimeArtifacts": 503 };
    await action("Undeploy", "0 succeeded · 0 failed · 1 unconfirmed");
    await expect(row("Refund")).toContainText("503");
    state.faults = {};
    expect(state.designs.find((d) => d.Id === "Refund").Version).toBe("1.2.0");
    await click("Close");
  });
  await check("current package deploys in selection order with zero temporary tabs", async () => {
    const url = china + "/shell/design/contentpackage/ERP?section=ARTIFACTS";
    await page.goto(url);
    await open();
    await select("Invoice", "Audit");
    const pages = await worker.evaluate(() => tabAudit.created);
    state.serial = [];
    await action("Deploy", "2 succeeded");
    expect(state.serial).toEqual(["Invoice", "Audit"]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages);
    expect(page.url()).toBe(url);
  });
  await check("stale current-page selection fails before touching SAP menus or opening tabs", async () => {
    await click("Clear");
    await select("Invoice");
    const pages = await worker.evaluate(() => tabAudit.created);
    state.serial = [];
    state.runtime.get("Invoice").DeployedOn = "2031-01-01T00:00:00.000Z";
    await action("Deploy", "0 succeeded · 1 failed");
    await expect(row("Invoice")).toContainText("Runtime changed");
    expect(state.serial).toEqual([]);
    await expect(page.locator("main [role=dialog]")).toBeHidden();
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages);
    await refresh();
  });
  await check("a busy package stays untouched while its own temporary page handles deployment", async () => {
    const pages = await worker.evaluate(() => tabAudit.created);
    await page.locator("main [role=dialog]").evaluate((el) => {
      el.hidden = false;
    });
    await action("Deploy", "1 succeeded");
    await expect(page.locator("main [role=dialog]")).toBeVisible();
    expect(state.serial).toEqual(["Invoice"]);
    expect(await worker.evaluate(() => tabAudit.created)).toBe(pages + 1);
    await click("Close");
    await page.goto(china + overview);
  });
  const setActivation = (value) =>
    worker.evaluate(async (active) => {
      const key = "multiIflowManager---isActive";
      if (active === null) await chrome.storage.sync.remove(key);
      else await chrome.storage.sync.set({ [key]: active });
    }, value);
  const noWatchers = async () => {
    await expect.poll(() => worker.evaluate(() => [chrome.runtime.onMessage.hasListeners(), chrome.tabs.onRemoved.hasListeners(), chrome.storage.onChanged.hasListeners()])).toEqual([false, false, false]);
  };
  async function disabledDuringReview(action, active) {
    await page.goto(east + overview);
    await open();
    await select("Refund");
    const count = state.writes.length;
    await click(action);
    await expect(confirm).toBeVisible();
    await setActivation(active);
    await expect(modal).toHaveCount(0);
    await expect(confirm).toHaveCount(0);
    await expect(page.locator(".cpiHelper_dimmer.active")).toHaveCount(0);
    expect(state.writes).toHaveLength(count);
    await noWatchers();
    await setActivation(true);
  }
  await check("disabled during Deploy review closes the manager without writing", () => disabledDuringReview("Deploy", false));
  await check("removing activation cancels the manager-owned Undeploy prompt", () => disabledDuringReview("Undeploy", null));
  await check("deactivation during preflight cancels queued rows even after rapid reactivation", async () => {
    await page.goto(east + overview);
    await open();
    await select("Refund", "Orders");
    const count = state.writes.length;
    const key = "GET /api/v1/IntegrationRuntimeArtifacts('Refund')";
    let held;
    state.faults[key] = (route) => {
      held = route;
    };
    await click("Deploy");
    await confirm.getByLabel("Wait for start").check();
    await approve();
    await expect.poll(() => !!held).toBe(true);
    await setActivation(false);
    await expect(modal).toHaveCount(0);
    await setActivation(true);
    delete state.faults[key];
    await held.fulfill({ json: { d: state.runtime.get("Refund") } });
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held.filter((l) => l.name.endsWith(":batch")).length)).toBe(0);
    expect(state.writes).toHaveLength(count);
    await noWatchers();
  });
  await check("worker removes all tab-specific listeners after the final temporary page", async () => {
    await page.goto(east + overview);
    await open();
    await select("Orders");
    // Hold the real extension's navigation so even fast hosts observe the listeners.
    const path = "**/shell/monitoring/Artifacts/**";
    let held;
    const intercept = (route) => {
      held = route;
    };
    await context.route(path, intercept);
    await click("Read log levels");
    await expect.poll(() => !!held).toBe(true);
    await expect.poll(() => worker.evaluate(() => [chrome.runtime.onMessage.hasListeners(), chrome.tabs.onRemoved.hasListeners(), chrome.storage.onChanged.hasListeners()])).toEqual([true, true, true]);
    await setActivation(false);
    await expect(modal).toHaveCount(0);
    await noWatchers();
    await context.unroute(path, intercept);
    await held.abort().catch(() => {});
    await expect.poll(() => context.pages().length).toBe(1);
    await setActivation(true);
    await page.goto(china + overview);
  });
  await check("installed session workflow verifies exact version and selected levels without SAP writes", async () => {
    await open();
    await select("Orders");
    const writes = state.writes.length,
      changes = state.changes.length;
    const result = await checkSession(page, { samples: 1 });
    expect(result.flows).toBe(1);
    expect(result.results).toHaveLength(1);
    expect(state.writes).toHaveLength(writes);
    expect(state.changes).toHaveLength(changes);
    await click("Close");
  });
  await check("deactivation removes the toolbar entry", async () => {
    await expect(page.locator("#__more_plugins")).toBeVisible({ timeout: 15000 });
    await page.locator("#__more_plugins").click();
    await page.locator('label[for="cpiHelper_popup_plugins-multiIflowManager"]').click();
    await expect(modal).toHaveCount(0, { timeout: 12000 });
    await expect(launchButton).toHaveCount(0, { timeout: 12000 });
  });
  const created = await worker.evaluate(() => tabAudit.created);
  expect(created).toBeGreaterThan(10);
  console.log(created, "inactive temporary tabs, no activations or new windows");
  console.log(passed, "passed. Browser network diagnostics including expected failures:", network.length);
} catch (e) {
  console.error(await feedback.allTextContents(), await modal.locator("tbody").allInnerTexts(), errors, state.unexpected);
  await screenshot("failure");
  throw e;
} finally {
  await context.close();
}
