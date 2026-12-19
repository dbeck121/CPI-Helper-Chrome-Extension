// Real MV3 extension UI. No real workspace, browser profile or business data.
import { launchFirefox, baselineErrors } from "./firefox.mjs";
import { inspectViewer } from "./acceptance.mjs";
import { chromium, expect } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fixture, packages, artifacts, port } from "./fixtures.mjs";
import { checkPluginSource, checkAddedLines, checkManifest, checkGlobalNames, looksMinified, createResults } from "../../.github/scripts/pr-check.mjs";

const results = createResults();
for (const ext of ["js", "css"]) {
  const file = "plugins/iflowDependencyViewer." + ext;
  const src = readFileSync(file, "utf8");
  expect(looksMinified(file, src)).toBe(false);
  if (ext === "js") checkPluginSource(file, src, results);
  checkAddedLines(
    file,
    src.split("\n").map((line, i) => ({ line, number: i + 1 })),
    { noDataClaimed: true },
    results
  );
}
const baseFile = (file) => execFileSync("git", ["show", "2778ea9:" + file], { encoding: "utf8" });
const manifest = readFileSync("manifest.json", "utf8");
const upstream = baseFile("manifest.json");
checkManifest(upstream, manifest, results);
const scripts = (text) => [...new Set(JSON.parse(text).content_scripts.flatMap((group) => group.js || []))].map((name) => name.replace(/^\//, "")).map((file) => ({ file, source: readFileSync(file, "utf8") }));
checkGlobalNames(scripts(upstream), scripts(manifest), results);
const stripped = JSON.parse(manifest);
for (const type of ["js", "css"]) {
  const group = stripped.content_scripts.find((g) => g[type]?.includes("/plugins/iflowDependencyViewer." + type));
  group[type].splice(group[type].indexOf("/plugins/iflowDependencyViewer." + type), 1);
}
expect(stripped).toEqual(JSON.parse(upstream));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
for (const key of ["dependencies", "devDependencies"]) expect(pkg[key]).toEqual(JSON.parse(baseFile("package.json"))[key]);
for (const file of ["README.md", "whatsNew/whatsNewLog.js"]) expect(readFileSync(file, "utf8")).toContain("[Plugin] iFlow Dependency Viewer");
// The upstream data-flow rule may flag the SVG namespace literal.
for (const finding of results.items) {
  expect(finding).toMatchObject({ level: "warning", rule: "data-flow", file: "plugins/iflowDependencyViewer.js" });
  expect(readFileSync(finding.file, "utf8").split("\n")[finding.line - 1].trim()).toBe('const ns = "http://www.w3.org/2000/svg";');
}
console.log("Upstream SVG namespace warnings", results.items.length);
const channel = process.env.DEP_BROWSER || "chromium";
const chrome = channel === "chrome";
// Never run workspace assertions against a browser loaded from an older ZIP.
const sourceVersion = readFileSync("plugins/iflowDependencyViewer.js", "utf8").match(/\bversion: "(\d+\.\d+\.\d+)"/)[1];
const packaged = process.argv.includes("--packaged");
const root = resolve(packaged ? "dist/CPI-Helper-iFlow-Dependency-Viewer-" + sourceVersion : process.env.DEP_ROOT || ".");
if (root !== resolve(".")) {
  for (const file of ["manifest.json", "plugins/iflowDependencyViewer.js", "plugins/iflowDependencyViewer.css"]) {
    if (!readFileSync(resolve(root, file)).equals(readFileSync(file))) throw new Error("Stale test build. Rebuild iflow-dependency-viewer before testing " + file);
  }
}
console.log("Dependency Viewer", sourceVersion, root === resolve(".") ? "workspace" : "verified build");
const origin = "https://example.integrationsuite.cfapps.eu10.hana.ondemand.com";
const overview = "/shell/monitoring/Overview";
const editor = "/shell/design/contentpackage/Sales/integrationflows/Orders";
const state = { fault: "", requests: [], unexpected: [], errors: [] };
const viewport = { width: 1440, height: 895 };
const isFirefox = channel === "firefox";
const baseline = isFirefox ? await baselineErrors(origin, overview, viewport) : new Set();
const ff = isFirefox ? await launchFirefox(root, viewport) : null;
const context =
  ff?.context ??
  (await chromium.launchPersistentContext("", {
    channel,
    headless: true,
    viewport,
    ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
    serviceWorkers: "block",
    args: ["--no-proxy-server", "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND", ...(chrome ? ["--enable-unsafe-extension-debugging"] : ["--disable-extensions-except=" + root, "--load-extension=" + root])],
  }));
const path = "test-results/iflow-dependency-viewer/";
mkdirSync(path, { recursive: true });
const page = context.pages()[0];
const shot = (name) => page.screenshot({ path: path + channel + "-" + name + ".png", animations: "disabled" });
page.setDefaultTimeout(6000);
const modal = page.locator(".iflowDependencyViewer");
const by = (name) => modal.getByLabel(name, { exact: true });
const btn = (name) => modal.getByRole("button", { name, exact: true });
const status = modal.getByRole("status");
const open = page.locator("#cpiHelperToolbarPlugin--iflowDependencyViewer");
let passed = 0;
async function test(title, fn) {
  await fn();
  expect(state.unexpected).toEqual([]);
  expect(state.errors).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  console.log("ok", ++passed, title);
}
try {
  function diagnostic(message) {
    if (!ff || !baseline.has(ff.normalize(message))) state.errors.push(message);
  }
  if (ff) for (const message of ff.errors) diagnostic(message);
  context.on("weberror", (e) => diagnostic(e.error().message));
  context.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().startsWith("Failed to load resource:")) diagnostic(msg.text());
  });
  await context.route(/^https?:/, async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = decodeURIComponent(url.pathname),
      method = req.method();
    const fail = () => {
      state.unexpected.push(method + " " + url.hostname + p);
      return route.abort();
    };
    if (url.origin !== origin) return fail();
    if (p === overview || p === editor)
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><html lang='en'><title>Offline SAP shell</title><body style='background:#edf2f7'>Synthetic tenant · Offline</body></html>" });
    if (p === "/favicon.ico") return route.fulfill({ status: 204 });
    // The existing editor toolbar looks up runtime state independently of the viewer.
    if (method === "GET" && p === "/Operations/com.sap.it.op.srv.web.cf.RuntimeLocationListCommand") {
      const name = "com.sap.it.op.srv.web.cf.RuntimeLocationListResponse";
      return route.fulfill({ contentType: "application/xml", body: "<" + name + "><runtimeLocations><id>cloudintegration</id><state>ACTIVE</state></runtimeLocations></" + name + ">" });
    }
    if (method === "GET" && p === "/api/v1/IntegrationRuntimeArtifacts('Orders')" && url.searchParams.get("$format") === "json") return route.fulfill({ status: 404 });
    if (p === "/odata/api/v1/MessageProcessingLogs/$count") return route.fulfill({ body: "0" });
    state.requests.push(method + " " + p + url.search);
    const json = (data) => route.fulfill({ json: data });
    if (method !== "GET") return fail();
    const f = state.fault;
    const workspace = "/api/1.0/workspace/",
      runtime = "/api/v1/IntegrationRuntimeArtifacts";
    const error = (status) => route.fulfill({ status, body: "HIDDEN" });
    if (f === "catalogRedirect" && p === workspace) return route.fulfill({ status: 302, headers: { location: "/HIDDEN" } });
    if (p === workspace) {
      if (f === "dense") return json(packages.slice(0, 2));
      if (f === "large" || f === "ring") return json(packages.slice(0, 1));
      if (f === "empty") return json([]);
      if (f === "alias") return json([packages[0], { ...packages[1], id: packages[0].id }]);
      if (f === "root") return error(403);
      if (f === "html") return route.fulfill({ contentType: "text/html", body: "HIDDEN" });
      if (f === "json") return route.fulfill({ body: "{HIDDEN" });
      if (f === "catalog") return json({ error: "HIDDEN" });
      return json(packages);
    }
    if (p === runtime) {
      if (f === "runtime") return error(403);
      if (f === "pagination") return json({ d: { results: [], __next: "https://invalid.example" + runtime } });
      if (f === "repeat") return json({ d: { results: [], __next: runtime } });
      if (f === "malformed") return json({ d: { results: [{}] } });
      if (f === "runtimeDuplicate") return json({ d: { results: Array(2).fill({ Id: "Orders", Type: "INTEGRATION_FLOW", Status: "STARTED" }) } });
      const info = (Id, Version, Status = "STARTED", Type = "INTEGRATION_FLOW") => ({ Id, Version, Status, Type });
      if (url.search === "?page=2") return json({ d: { results: [info("Billing", "1.1.0"), info("Ledger", "1.2.0", "ERROR")] } });
      if (url.search) return fail();
      return json({ d: { results: [info("SharedLib", "1.2.0", "STARTED", "SCRIPT_COLLECTION"), info("Orders", "other", "STARTED", "SCRIPT_COLLECTION"), info("Orders", "1.2.0"), info("Entry", "1.2.0")], __next: runtime + "?page=2" } });
    }
    for (const [i, pkg] of packages.entries()) {
      const base = workspace + pkg.id + "/artifacts/";
      const records =
        f === "dense"
          ? Array.from({ length: 75 }, (_, j) => {
              const id = String(i * 75 + j).padStart(3, "0");
              return { type: "IFlow", id: "a" + id, entityID: "e" + id, tooltip: "Relay" + id, name: "Relay " + id, semanticVersion: "1.2.0" };
            })
          : f === "large" || f === "ring"
            ? Array.from({ length: f === "ring" ? 13 : 130 }, (_, i) => ({ type: "IFlow", id: "a" + i, entityID: "e" + i, tooltip: "Flow" + i, name: "Flow " + String(i).padStart(3, "0"), semanticVersion: "1.2.0" }))
            : artifacts[i];
      if (p === base) {
        if (f === "ring" || f === "dense" || f === "large") return json(records);
        if (f === "cancelCatalog") {
          if (i !== 0) await new Promise((resolve) => setTimeout(resolve, 3000));
          if (i === 0) return json([...records, artifacts[2][2], artifacts[2][2]]);
        }
        if (f === "aliasEntity" && i === 0) return json([...records, { ...records[0], tooltip: "Alias" }]);
        if (f === "missingEntity") return json(records.map((a) => (a.tooltip === "Entry" ? { ...a, entityID: "" } : a)));
        if (f === "changed") return json(records.map((a) => (a.tooltip === "Entry" ? { ...a, entityID: "changed" } : a)));
        if (f === "gone") return json(records.filter((a) => a.tooltip !== "Entry"));
        if (f === "limited") return error(429);
        if (f === "slowListing") await new Promise((resolve) => setTimeout(resolve, 650));
        if (f === "noFlows") return json(artifacts[i].filter((a) => a.type === "ScriptCollection"));
        if (f === "ambiguousScript" && i === 0) return json([...artifacts[i], artifacts[2][2]]);
        if (f === "package" && i === 1) return error(403);
        if (f === "id" && i === 2) return json([...artifacts[i], {}]);
        if (f === "duplicate" && i === 2) return json([...artifacts[i], artifacts[0][0]]);
        if (f === "markup" && i === 0) return json(artifacts[i].map((a, j) => (j ? a : { ...a, name: "客户订单 <b>Order</b>" })));
        return json(artifacts[i]);
      }
      for (const a of records) {
        const id = a.tooltip;
        if (a.type !== "IFlow" || p !== base + a.id + "/entities/" + a.entityID + "/iflows/" + id) continue;
        if (url.search !== "?action=iPkgConfigure&isConfigureRead=true&type=Flow&filterByRuntimeProfileType=") return fail();
        if (f === "redirect" || f === "retryRedirect") return route.fulfill({ status: f === "redirect" ? 302 : 307, headers: { location: "/HIDDEN" } });
        if (f === "allTemporary") return error(503);
        if (f === "pauseMixed") {
          if (id === "Entry") return error(500);
          if (id === "Billing") return error(403);
          if (id !== "Ledger") await new Promise((resolve) => setTimeout(resolve, 1800));
        }
        if (f === "delay") await new Promise((resolve) => setTimeout(resolve, 650));
        if (f === "login" || f === "maskedLogin") return route.fulfill({ contentType: f === "login" ? "text/html" : "application/json", body: "<!doctype html><html>HIDDEN</html>" });
        if (f === "401" || f === "429") return error(+f);
        if (f === "server" && ["Entry", "Billing"].includes(id)) return error(500);
        if (f === "mixed" && id === "Billing") return error(403);
        if (f === "mixed" && id === "Entry") return error(502);
        if (f === "network" && id === "Ledger") return route.abort();
        if (f === "partial" && id === "Billing") return error(403);
        if (f === "mixedListing" && id === "Billing") return error(500);
        if ((f === "removed" || f === "mixedListing") && id === "Entry") return error(404);
        if (f === "timeout" && id === "Entry") return error(504);
        if (f === "unavailable" && id === "Entry") return error(503);
        if (f === "invalid" && id === "Entry") return json({ error: "HIDDEN" });
        if (f === "wrong" && id === "Billing") return json(fixture("Orders"));
        const model = fixture(id);
        if (f === "mixedCycle" && id === "Billing") model.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel.push(port("/orders"));
        if (f === "dense") model.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = [port("shared.queue", true, true), port("shared.queue", false, true)];
        if (f === "ring") {
          const position = Number(id.slice(4));
          model.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = [port("/ring" + position, false), port("/ring" + ((position + 1) % 13))];
        }
        if (f === "large")
          model.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = [{ id: "channel", direction: { value: id === "Flow0" ? "Sender" : "Receiver" }, adapterType: { value: "ProcessDirect" }, allAttributes: { address: { value: "/shared" } } }];
        if (f === "drift" && id === "Entry") model.iFlowModelTO.propertyViewModel.manifestContent["Bundle-Version"] = "9";
        return json(model);
      }
    }
    return fail();
  });
  if (chrome) {
    const session = await context.browser().newBrowserCDPSession();
    await session.send("Extensions.loadUnpacked", { path: root });
    await session.detach();
  }
  let id;
  if (!ff) {
    const edge = channel === "msedge";
    await page.goto(edge ? "edge://extensions" : "chrome://extensions");
    const item = page.locator(edge ? "extension-card" : "extensions-item").filter({ hasText: "SAP CPI Helper" });
    await expect(item).toHaveCount(1);
    await expect(item.getByRole("button", { name: /^(Errors?|错误)(\s|$)/i })).toHaveCount(0);
    if (edge) {
      await item.locator(".buttons-row fluent-button").first().click();
      await page.waitForURL(/\?id=/);
    }
    id = edge ? new URL(page.url()).searchParams.get("id") : await item.getAttribute("id");
    await page.goto("chrome-extension://" + id + "/popup/popup.html");
    await page.evaluate(() => chrome.storage.local.set({ cpiHelper_Version: chrome.runtime.getManifest().version, cpiHelper_LicenseShown: true }));
  }
  await page.goto(origin + overview);
  await page.locator("#__more_plugins").click({ timeout: 15000 });
  await test("disabled by default and real activation", async () => {
    await expect(open).toHaveCount(0);
    expect(state.requests).toEqual([]);
    await shot("before");
    await page.locator('label[for="cpiHelper_popup_plugins-iflowDependencyViewer"]').click();
    await page.locator(".cpiHelper_confirm_modal:visible .approve").waitFor();
    await shot("activation");
    await page.locator(".cpiHelper_confirm_modal:visible .approve").click();
    await expect(open).toBeVisible({ timeout: 12000 });
    await page.keyboard.press("Escape");
    await shot("toolbar");
  });
  await test("visible SAP news keeps focus without a second dialog or requests, hidden news allows the viewer", async () => {
    const news = page.locator(".cpiUiAnnouncementsDialog");
    const hint = page.getByText("Close SAP News and Announcements first, then open the viewer.", { exact: true });
    await page.evaluate(() => {
      const dialog = document.createElement("div");
      dialog.className = "cpiUiAnnouncementsDialog";
      dialog.setAttribute("role", "dialog");
      dialog.textContent = "SAP news";
      document.body.append(dialog);
    });
    await open.click();
    await expect(hint).toBeVisible();
    await open.click();
    await expect(hint).toHaveCount(1);
    await expect(modal).toHaveCount(0);
    await expect(news).toBeVisible();
    expect(state.requests).toEqual([]);
    await news.evaluate((n) => (n.style.visibility = "hidden"));
    await open.click();
    await expect(modal).toBeVisible();
    await expect(hint).toHaveCount(0);
    await news.evaluate((n) => n.remove());
  });

  const cls = (s) => modal.locator(".iflowDependencyViewer-" + s);
  const body = cls("body"),
    title = cls("title");
  const tab = (name) => cls("tab").filter({ hasText: name }).click();
  async function choose(name) {
    await by("Find iFlow, ID or package").fill(name);
    await cls("entry").first().click();
    await btn("Clear").click();
  }
  async function scan(fault = "") {
    state.fault = fault;
    await modal.getByRole("button", { name: /^(Scan tenant|Rescan)$/ }).click();
    await expect(btn("Rescan")).toBeVisible();
    await expect(modal).not.toContainText("HIDDEN");
  }
  await test("read only, no automatic requests before explicit scan", async () => {
    await expect(btn("Scan tenant")).toBeVisible();
    expect(state.requests).toEqual([]);
    await shot("welcome");
  });
  await test("workspace and entity IDs, exact reads and paged runtime metadata", async () => {
    await scan();
    await expect(status).toContainText("Scan complete · 8 / 8");
    expect(state.requests).toHaveLength(14);
    await expect(cls("entry")).toHaveCount(8);
    await choose("Process orders");
    await expect(title).toHaveText("Process orders");
    await expect(cls("headline")).toContainText("STARTED");
    await expect(cls("meta")).toContainText("Deployed 1.2.0");
    await expect(cls("node")).toHaveCount(5);
    await expect(cls("canvas").locator("svg path[stroke]")).toHaveCount(4);
    await expect(body).toContainText("Externalized · service");
    await shot("map");
  });
  const metrics = () => cls("metric").locator("strong").allTextContents();
  await test("upstream impact deduplicates iFlows and separates queue-only callers", async () => {
    await tab("Impact");
    expect(await metrics()).toEqual(["3", "2", "2", "1"]);
    await expect(cls("item")).toHaveCount(3);
    await expect(body).not.toContainText("Process orders");
    await cls("item").filter({ hasText: "Create invoice" }).getByRole("button", { name: "Show path" }).click();
    await expect(cls("route").locator(".iflowDependencyViewer-item")).toHaveCount(2);
    await expect(body).toContainText("finance.queue");
    await expect(body).toContainText("/orders");
    await shot("impact");
  });
  await test("impact filters, drilldown and Back preserve the original selection", async () => {
    await by("Impact filter").selectOption("remote");
    expect(await metrics()).toEqual(["2", "1", "1", "1"]);
    await by("Impact filter").selectOption("started");
    expect(await metrics()).toEqual(["2", "2", "1", "1"]);
    await by("Impact filter").selectOption("queue");
    await by("Search within results").fill("billing");
    await body.getByRole("button", { name: "Create invoice" }).click();
    await expect(title).toHaveText("Create invoice");
    await btn("← Back").click();
    await expect(by("Impact filter")).toHaveValue("queue");
    await expect(by("Search within results")).toHaveValue("billing");
    expect(await metrics()).toEqual(["1", "1", "0", "1"]);
    await tab("Map");
    expect(state.requests).toHaveLength(14);
  });
  await test("downstream destinations are unique, ordered from source and omit scripts and the source itself", async () => {
    await tab("Impact");
    await by("Impact direction").selectOption("down");
    expect(await metrics()).toEqual(["2", "1", "1", "1"]);
    await expect(body).toContainText("Downstream iFlows");
    await expect(body).not.toContainText("Finance scripts");
    await expect(body).not.toContainText("Process orders");
    await by("Impact filter").selectOption("queue");
    await btn("Show path").click();
    expect(await cls("route").locator(".iflowDependencyViewer-address").allTextContents()).toEqual(["/invoice", "finance.queue"]);
    await shot("destinations");
    await cls("route").getByRole("button", { name: "Create invoice" }).first().click();
    await btn("← Back").click();
    await expect(by("Impact direction")).toHaveValue("down");
    await expect(by("Impact filter")).toHaveValue("queue");
    await by("Impact direction").selectOption("up");
    expect(await metrics()).toEqual(["3", "2", "2", "1"]);
    await tab("Map");
    expect(state.requests).toHaveLength(14);
  });
  await test("outgoing only and exact type filtering", async () => {
    await by("Direction").selectOption("down");
    await expect(cls("node")).toHaveCount(3);
    await by("Connection type").selectOption("ProcessDirect");
    await expect(cls("node")).toHaveCount(2);
    await expect(body).toContainText("/invoice");
    await expect(body).not.toContainText("Finance scripts");
  });
  await test("incoming only, all levels, cycle and JMS evidence", async () => {
    await by("Direction").selectOption("up");
    await by("Connection type").selectOption("");
    await by("Depth").selectOption("all");
    await expect(cls("node")).toHaveCount(4);
    await tab("List");
    await expect(cls("item")).toHaveCount(4);
    await expect(body).toContainText("matching parameter");
    await expect(body).toContainText("finance.queue");
    await by("Search within results").fill("JMS");
    await expect(cls("item")).toHaveCount(1);
    await by("Search within results").clear();
    await cls("meta").getByRole("button", { name: /Cycle/ }).click();
    await expect(by("Cycle links only")).toBeChecked();
    await expect(cls("item")).toHaveCount(3);
    await shot("cycle");
    await by("Cross-package only").check();
    await expect(cls("item")).toHaveCount(2);
    await by("Cross-package only").uncheck();
  });
  await test("a queue-dependent cycle gives an ordered route with a possible delivery warning", async () => {
    await expect(cls("meta")).toContainText("Cycle · Possible via JMS · 3 iFlows");
    await by("Filter iFlows").selectOption("possibleCycle");
    await expect(cls("entry")).toHaveCount(3);
    await by("Filter iFlows").selectOption("staticCycle");
    await expect(cls("entry")).toHaveCount(0);
    await btn("Clear").click();
    await body.getByText("Show possible cycle path via JMS", { exact: true }).click();
    const route = cls("route");
    await expect(route).toContainText("3 hops");
    await expect(route).toContainText("JMS delivery depends on the runtime");
    await expect(route.locator(".iflowDependencyViewer-item")).toHaveCount(3);
    expect(await route.locator(".iflowDependencyViewer-address").allTextContents()).toEqual(["/invoice", "finance.queue", "/orders"]);
    await expect(route.locator(".iflowDependencyViewer-cycle")).toHaveText(Array(3).fill("↻ Possible cycle via JMS"));
    await shot("cycle-path");
    await body.getByText("Show possible cycle path via JMS", { exact: true }).click();
    expect(state.requests).toHaveLength(14);
  });
  await test("deep map, refocus, deployment drift, Back", async () => {
    await tab("Map");
    await expect(cls("node")).toHaveCount(5);
    await shot("levels");
    await cls("node").filter({ hasText: "Create invoice" }).click();
    await expect(title).toHaveText("Create invoice");
    await expect(cls("meta")).toContainText("Version differs");
    await expect(cls("jump")).toHaveAttribute("href", "/shell/design/contentpackage/Finance/integrationflows/Billing");
    await btn("← Back").click();
    await expect(title).toHaveText("Process orders");
  });
  await test("map navigation reveals a filtered destination and Back restores both restrictions", async () => {
    const before = state.requests.length;
    const find = by("Find iFlow, ID or package");
    const selected = cls("catalog").getByRole("button", { pressed: true });
    await by("Filter iFlows").selectOption("cycle");
    await find.fill("orders");
    await cls("node").filter({ hasText: "Receive order" }).click();
    await expect(selected).toContainText("Receive order");
    await expect(find).toHaveValue("");
    await expect(by("Filter iFlows")).toHaveValue("");
    await btn("← Back").click();
    await expect(find).toHaveValue("orders");
    await expect(by("Filter iFlows")).toHaveValue("cycle");
    await expect(selected).toContainText("Process orders");
    await cls("node").filter({ hasText: "Create invoice" }).click();
    await expect(selected).toContainText("Create invoice");
    await expect(by("Filter iFlows")).toHaveValue("cycle");
    await btn("← Back").click();
    await btn("Clear").click();
    expect(state.requests.length).toBe(before);
  });
  await test("shared script, used by, open collection, scoped resource search", async () => {
    await tab("Resources");
    await expect(cls("item")).toHaveCount(3);
    await body.getByRole("button", { name: "Finance scripts" }).click();
    await expect(by("Filter iFlows")).toHaveValue("scripts");
    await expect(cls("catalog").getByRole("button", { pressed: true })).toContainText("Finance scripts");
    await expect(cls("jump")).toHaveAttribute("href", "/shell/design/contentpackage/Shared/scriptcollections/SharedLib");
    await expect(body).toContainText("Used by · 2");
    await expect(cls("headline")).toContainText("STARTED");
    await expect(cls("meta")).toContainText("Deployed 1.2.0");
    await shot("resources");
    await tab("Impact");
    expect(await metrics()).toEqual(["4", "2", "4", "0"]);
    await tab("Resources");
    await by("Result scope").selectOption("all");
    await by("Search within results").fill("finance.queue");
    await expect(cls("item")).toHaveCount(1);
    await btn("← Back").click();
  });
  await test("find a Script Collection directly and inspect its callers without another scan", async () => {
    const before = state.requests.length;
    await by("Filter iFlows").selectOption("scripts");
    const find = by("Find collection, ID or package");
    for (const term of ["finance scripts", "Integration Services", "sharedlib"]) {
      await find.fill(term);
      await expect(cls("entry")).toHaveCount(1);
      await expect(cls("entry")).toContainText("Used by 2 iFlows");
    }
    await find.press("Enter");
    await expect(title).toHaveText("Finance scripts");
    await expect(body).toContainText("Used by · 2");
    await tab("Impact");
    expect(await metrics()).toEqual(["4", "2", "4", "0"]);
    await shot("collections");
    await btn("← Back").click();
    await btn("Clear").click();
    expect(state.requests).toHaveLength(before);
  });
  await test("collection to caller and Back restore both catalogs and the exact search", async () => {
    const before = state.requests.length;
    await by("Filter iFlows").selectOption("scripts");
    await by("Find collection, ID or package").fill("sharedlib");
    await cls("entry").click();
    await body.getByRole("button", { name: "Process orders", exact: true }).click();
    await expect(by("Filter iFlows")).toHaveValue("");
    await expect(by("Find iFlow, ID or package")).toHaveValue("");
    await expect(cls("catalog").getByRole("button", { pressed: true })).toContainText("Process orders");
    await btn("← Back").click();
    await expect(by("Filter iFlows")).toHaveValue("scripts");
    await expect(by("Find collection, ID or package")).toHaveValue("sharedlib");
    await expect(title).toHaveText("Finance scripts");
    await expect(body).toContainText("Used by · 2");
    expect(state.requests).toHaveLength(before);
    await btn("Clear").click();
  });
  await test("unresolved, dynamic, sensitive, ambiguous and case-sensitive endpoints", async () => {
    await choose("Validate requests");
    await expect(cls("headline")).toContainText("Not listed");
    await expect(cls("headline").locator(".iflowDependencyViewer-badge")).toHaveAttribute("title", /permissions/);
    await expect(cls("node")).toHaveCount(1);
    await tab("Review");
    await expect(cls("item")).toHaveCount(8);
    for (const note of ["Ambiguous target", "No matching target", "Dynamic or unsupported address", "Unresolved parameter", "Sensitive parameter hidden", "/Invoice", "/missing", "NoSuchCollection"]) await expect(body).toContainText(note);
    await expect(body).not.toContainText("header.route");
    await by("Result scope").selectOption("all");
    await expect(cls("item")).toHaveCount(11);
    await shot("review");
  });
  await test("review expands ambiguous resource participants without creating a confirmed link", async () => {
    await by("Result scope").selectOption("focus");
    const ambiguity = cls("disclosure").filter({ hasText: "Inspect resource users" }).first();
    await ambiguity.locator("summary").click();
    await expect(ambiguity).toContainText("Listens · 2");
    await expect(ambiguity).toContainText("Shared utilities");
    await expect(ambiguity).toContainText("Issue credit");
    await shot("ambiguous");
    await tab("Impact");
    expect(await metrics()).toEqual(["0", "0", "0", "0"]);
    await tab("Map");
  });
  await test("filter by package, cycle, drift, clear and Enter, no reread", async () => {
    await by("Filter iFlows").selectOption("cross");
    await expect(cls("entry")).toHaveCount(3);
    await by("Filter iFlows").selectOption("cycle");
    await expect(cls("entry")).toHaveCount(3);
    await by("Filter iFlows").selectOption("drift");
    await expect(cls("entry")).toHaveCount(1);
    await btn("Clear").click();
    await by("Find iFlow, ID or package").fill("Financial Operations");
    await expect(cls("entry")).toHaveCount(3);
    await by("Find iFlow, ID or package").fill("post to ledger");
    await by("Find iFlow, ID or package").press("Enter");
    await expect(title).toHaveText("Post to ledger");
    await expect(cls("headline")).toContainText("ERROR");
    await btn("Clear").click();
    await by("Depth").selectOption("1");
    expect(state.requests).toHaveLength(14);
  });
  await test("dark, compact layout and no horizontal dialog overflow", async () => {
    await page.evaluate(() => {
      document.documentElement.classList.add("sapUiTheme-sap_horizon_dark");
      document.documentElement.style.cssText =
        "--sapTextColor:#f5f6f7;--sapGroup_ContentBackground:#1d2d3e;--sapBackgroundColor:#162333;--sapContent_LabelColor:#b6c8dd;--sapField_Background:#1d2d3e;--sapLinkColor:#91c8ff;--sapGroup_ContentBorderColor:#40566e;--sapButton_Background:#1d2d3e;--sapButton_TextColor:#91c8ff;--sapInformationBackground:#10365b";
    });

    await shot("dark");
    const ratio = await cls("headline")
      .locator(".iflowDependencyViewer-badge")
      .evaluate((b) => {
        const ctx = document.createElement("canvas").getContext("2d");
        function luminance(color) {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, blue] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
            .map((c) => c / 255)
            .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
        }
        const style = getComputedStyle(b),
          fg = luminance(style.color),
          bg = luminance(style.backgroundColor);
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    for (const size of [
      { width: 900, height: 660 },
      { width: 650, height: 760 },
      { width: 410, height: 760 },
    ]) {
      await page.setViewportSize(size);
      expect(await modal.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
      await expect
        .poll(() =>
          cls("viewport").evaluate((v) => {
            const b = v.querySelector('[aria-pressed="true"]').getBoundingClientRect(),
              r = v.getBoundingClientRect();
            return b.left >= r.left && b.right <= r.right;
          })
        )
        .toBe(true);
      if (size.width === 650) {
        await expect.poll(() => cls("viewport").evaluate((v) => v.scrollWidth - v.clientWidth)).toBe(0);
        const map = await cls("viewport").evaluate((v) => {
          const nodes = Array.from(v.querySelectorAll(".iflowDependencyViewer-node"));
          const paths = Array.from(v.querySelectorAll("path[stroke]"));
          return [new Set(nodes.map(n => n.offsetLeft)).size, nodes.every(n => n.offsetWidth >= 154),
            paths.length > 0 && paths.every(p => p.getBBox().x >= 0 && p.getBBox().x + p.getBBox().width <= v.clientWidth)];
        });
        expect(map).toEqual([3, true, true]);
      }
      if (size.width === 410) {
        const view = cls("viewport");
        expect(await cls("pan").evaluate((bar) => new Set([...bar.children].map((b) => b.offsetTop)).size)).toBe(1);
        const start = await view.evaluate((n) => n.scrollLeft);
        await btn("Scroll to next column").click();
        expect(await view.evaluate((n) => n.scrollLeft)).toBeGreaterThan(start);
        await btn("Scroll to previous column").click();
        await btn("Center").click();
        expect(await view.evaluate((n) => n.scrollLeft)).toBe(start);
      }
      await shot("compact-" + size.width);
    }
    await page.setViewportSize(viewport);
    await page.evaluate(() => {
      document.documentElement.classList.remove("sapUiTheme-sap_horizon_dark");
      document.documentElement.style.cssText = "";
    });
  });

  await test("a static two-node cycle stays distinct inside a larger possible JMS group", async () => {
    await scan("mixedCycle");
    const before = state.requests.length;
    await by("Filter iFlows").selectOption("staticCycle");
    await expect(cls("entry")).toHaveCount(2);
    await choose("Process orders");
    await expect(cls("meta")).toContainText("Static · 2 iFlows · 3 including JMS");
    await cls("meta").getByRole("button", { name: /Cycle/ }).click();
    await body.getByText("Show static cycle path", { exact: true }).click();
    const route = cls("route");
    await expect(route).toContainText("ProcessDirect references only");
    expect(await route.locator(".iflowDependencyViewer-address").allTextContents()).toEqual(["/invoice", "/orders"]);
    await expect(route.locator(".iflowDependencyViewer-cycle")).toHaveText(Array(2).fill("↻ Static cycle"));
    await expect(cls("results").locator(".iflowDependencyViewer-cycle").filter({ hasText: "Possible" })).toHaveCount(2);
    await by("Filter iFlows").selectOption("possibleCycle");
    await expect(cls("entry")).toHaveCount(1);
    await expect(cls("entry")).toContainText("Post to ledger");
    await by("Filter iFlows").selectOption("staticCycle");
    await shot("cycle-static");
    expect(state.requests).toHaveLength(before);
  });
  await test("a 13-hop static loop discloses 12 hops at a time and closes at the selected design", async () => {
    await scan("ring");
    await choose("Flow 000");
    const before = state.requests.length;
    await cls("meta").getByRole("button", { name: /Cycle/ }).click();
    await body.getByText("Show static cycle path", { exact: true }).click();
    const route = cls("route");
    await expect(route).toContainText("13 hops");
    const rows = route.locator(".iflowDependencyViewer-item");
    await expect(rows).toHaveCount(12);
    await route.getByRole("button", { name: /Show more/ }).click();
    await expect(rows).toHaveCount(13);
    await expect(rows.last()).toContainText("Flow 012");
    await expect(rows.last()).toContainText("Flow 000");
    expect(state.requests.length).toBe(before);
  });
  await test("international catalog text renders literally and remains searchable", async () => {
    await scan("markup");
    await choose("客户订单");
    await expect(title).toHaveText("客户订单 <b>Order</b>");
    await expect(title.locator("b")).toHaveCount(0);
  });
  for (const [fault, message] of Object.entries({
    runtimeDuplicate: "Missing or ambiguous runtime status",
    runtime: "Access denied",
    pagination: "Invalid continuation link",
    repeat: "Invalid runtime pagination",
    malformed: "Unknown runtime identity",
    package: "Access denied",
    id: "Missing artifact type",
    duplicate: "Duplicate iFlow ID",
    partial: "Access denied",
    network: "Connection interrupted",
    removed: "HTTP 404",
    unavailable: "HTTP 503",
    timeout: "HTTP 504",
    missingEntity: "Incomplete workspace identity",
    aliasEntity: "Ambiguous workspace entity",
    invalid: "Design ID mismatch",
    wrong: "Design ID mismatch",
    drift: "Design version changed",
    401: "Sign in again",
    429: "SAP rate limit reached",
  })) {
    await test("partial results · " + fault, async () => {
      await scan(fault);
      await expect(status).toContainText("Partial scan");
      if (["runtime", "runtimeDuplicate", "pagination", "repeat", "malformed"].includes(fault)) {
        await expect(cls("headline")).toContainText("Unknown");
        await expect(modal).not.toContainText("Not listed");
        await expect(status).toContainText("Deployment status unavailable");
        await expect(status).not.toContainText("Incomplete coverage");
        await by("Filter iFlows").selectOption("drift");
        await expect(cls("catalog")).toContainText("Deployment status unavailable");
        await btn("Clear").click();
        await choose("Process orders");
        await tab("Impact");
        await expect(body).not.toContainText("Coverage is incomplete");
        await by("Impact filter").selectOption("started");
        await expect(body).toContainText("Deployment status unavailable");
        await expect(cls("metric")).toHaveCount(0);
      }
      if (["401", "429"].includes(fault)) await expect(status).toContainText(message);
      if (fault === "aliasEntity") {
        await choose("Alias");
        await expect(cls("headline")).toContainText("Unknown");
        await expect(cls("jump")).toHaveCount(0);
        await expect(body).toContainText("Dependencies and impact unknown");
      }
      if (fault === "missingEntity") {
        await choose("Receive order");
        await expect(cls("jump")).toHaveCount(0);
        await expect(body).toContainText("Dependencies and impact unknown");
      }
      if (fault === "duplicate") {
        await choose("Process orders");
        await expect(cls("headline")).toContainText("Unknown");
        await expect(cls("meta")).not.toContainText("Deployed");
        await expect(cls("jump")).toHaveCount(0);
        await expect(cls("meta")).toContainText("editor link unavailable");
      }
      if (fault === "partial") {
        await by("Filter iFlows").selectOption("unread");
        await expect(cls("entry")).toHaveCount(1);
        await choose("Create invoice");
        await expect(cls("node")).toHaveCount(0);
        await expect(body).toContainText("Dependencies and impact unknown");
        await expect(body).toContainText("Access denied");
        await expect(btn("Retry this design")).toHaveCount(0);
        await expect(btn("Check package listing")).toHaveCount(0);
        await btn("Review this iFlow").click();
        await expect(body).toContainText("HTTP 403");
        await tab("Impact");
        await expect(body).toContainText("Coverage is incomplete");
        await expect(cls("metric")).toHaveCount(0);
        await shot("unread");
      }
      await tab("Review");
      await by("Result scope").selectOption("all");
      await expect(body).toContainText(message);
      if (fault === "partial") await shot("partial");
    });
  }
  await test("incomplete scans never present a zero-impact verdict and Escape clears a search", async () => {
    await scan("partial");
    await choose("Remote listener");
    await tab("Impact");
    await expect(cls("metric")).toHaveCount(0);
    await expect(body).toContainText("Coverage is incomplete");
    await tab("List");
    await expect(body).toContainText("Coverage is incomplete");
    const search = by("Find iFlow, ID or package");
    await search.evaluate((input) => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      input.value = "未完成";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true }));
    });
    await expect(search).toHaveValue("未完成");
    await expect(cls("entry")).toHaveCount(8);
    await search.evaluate((input) => {
      input.value = "unmatched query";
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    await expect(cls("entry")).toHaveCount(0);
    await search.fill("unmatched query");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(cls("entry")).toHaveCount(8);
  });
  const retry = modal.getByRole("button", { name: /^Retry failed/ });
  await test("redirect stops the design queue without following or offering a partial retry", async () => {
    const before = state.requests.length;
    await scan("redirect");
    const count = state.requests.slice(before).filter((url) => url.includes("/iflows/")).length;
    console.log("Configure calls on redirect", count);
    await expect(status).toContainText("Link count unknown");
    await expect(status).not.toContainText("0 links");
    await shot("redirect");
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(5);
    await expect(status).toContainText("SAP redirected");
    await expect(status).toContainText("Partial scan · 0 / 8");
    await expect(retry).toHaveCount(0);
    await expect(modal.getByRole("button", { name: /^Resume/ })).toHaveCount(0);
  });
  await test("a workspace redirect has no follow-up reads and allows a fresh scan", async () => {
    const before = state.requests.length;
    await scan("catalogRedirect");
    expect(state.requests.length - before).toBe(1);
    await expect(status).toContainText("SAP redirected");
    await expect(retry).toHaveCount(0);
    await scan();
    await expect(status).toContainText("Scan complete · 8 / 8");
  });
  await test("a redirect during manual retry stops pending work", async () => {
    await scan("allTemporary");
    await expect(retry).toHaveText("Retry failed · 8");
    state.fault = "retryRedirect";
    const before = state.requests.length;
    await retry.click();
    await expect(status).toContainText("SAP redirected");
    expect(state.requests.length - before).toBeGreaterThan(0);
    expect(state.requests.length - before).toBeLessThanOrEqual(2);
    await expect(retry).toHaveCount(0);
    await expect(modal).not.toContainText("HIDDEN");
  });
  for (const fault of ["login", "maskedLogin"])
    await test("a sign-in document stops queued work · " + fault, async () => {
      const before = state.requests.length;
      await scan(fault);
      await expect(status).toContainText("web page");
      await expect(status).toContainText("Partial scan · 0 / 8");
      const requests = state.requests.slice(before).filter((url) => url.includes("/iflows/"));
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.length).toBeLessThanOrEqual(5);
      await expect(retry).toHaveCount(0);
    });
  await test("cancel during package enumeration keeps duplicate collections ambiguous", async () => {
    state.fault = "cancelCatalog";
    await btn("Rescan").click();
    await expect(status).toContainText(/[12] \/ 3/);
    await btn("Cancel").click();
    await expect(status).toContainText("Cancelled");
    await expect(modal.getByRole("button", { name: /^Resume/ })).toHaveCount(0);
    await by("Filter iFlows").selectOption("scripts");
    await expect(cls("entry").first()).toContainText("Ambiguous ID");
    await cls("entry").first().click();
    await tab("Impact");
    await expect(cls("metric")).toHaveCount(0);
    await expect(body).toContainText("Usage and impact are unknown");
    await expect(cls("jump")).toHaveCount(0);
    await expect(cls("meta")).toContainText("editor link unavailable");
  });
  const resume = modal.getByRole("button", { name: /^Resume ·/ });
  async function cancelMixed() {
    state.fault = "pauseMixed";
    await btn("Rescan").click();
    await expect(status).toContainText("Reading iFlows · 3 / 8");
    await btn("Cancel").click();
    await expect(status).toContainText("Cancelled · Partial scan · 1 / 8");
    await expect(resume).toHaveText("Resume · 5");
    await expect(retry).toHaveCount(0);
  }
  await test("resume skips successes, access denials and temporary errors until explicit retry", async () => {
    await cancelMixed();
    await shot("resume");
    const before = state.requests.length;
    state.fault = "";
    await resume.click();
    await expect(status).toContainText("Partial scan · 6 / 8");
    await expect(status).toContainText("5 more read");
    await expect(status).toContainText("total)");
    const reads = state.requests.slice(before);
    expect(reads).toHaveLength(5);
    expect(new Set(reads).size).toBe(5);
    expect(reads.every((s) => s.includes("/iflows/") && !/\/iflows\/(Entry|Billing|Ledger)\?/.test(s))).toBe(true);
    await expect(retry).toHaveText("Retry failed · 1");
    await retry.click();
    await expect(status).toContainText("Partial scan · 7 / 8");
    await expect(retry).toHaveCount(0);
    expect(state.requests.slice(before + 5)).toHaveLength(1);
    expect(state.requests.at(-1)).toContain("/iflows/Entry?");
  });
  await test("retry remains limited to two workers on rate limit", async () => {
    await scan("allTemporary");
    await expect(retry).toHaveText("Retry failed · 8");
    state.fault = "429";
    const before = state.requests.length;
    await retry.click();
    await expect(status).toContainText("SAP rate limit reached");
    await expect(status).toContainText("Partial scan · 0 / 8");
    await expect(resume).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(state.requests.length - before).toBeLessThanOrEqual(2);
  });
  await test("resume uses normal capacity and stops on a rate limit before the next batch", async () => {
    state.fault = "delay";
    await btn("Rescan").click();
    await expect(status).toContainText("Reading iFlows · 0 / 8");
    await btn("Cancel").click();
    await expect(resume).toHaveText("Resume · 8");
    const before = state.requests.length;
    state.fault = "429";
    await resume.click();
    await expect(status).toContainText("SAP rate limit reached");
    await expect(status).toContainText("Partial scan · 0 / 8");
    await expect(resume).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(state.requests.length - before).toBe(5);
  });
  const retryRows = body.getByRole("button", { name: /^Retry this design · / });
  await test("retry a different design from Review without losing the selected iFlow or repeating other reads", async () => {
    await scan("server");
    await choose("Process orders");
    await btn("Inspect read errors").click();
    await expect(retryRows).toHaveCount(2);
    await by("Search within results").fill("HTTP 500");
    await shot("review-retry");
    const before = state.requests.length;
    state.fault = "";
    await body.getByRole("button", { name: /^Retry this design · .* \/ Billing$/ }).click();
    await expect(status).toContainText("Partial scan · 7 / 8");
    await expect(status).toContainText("1 recovered");
    await expect(title).toHaveText("Process orders");
    await expect(by("Search within results")).toHaveValue("HTTP 500");
    await expect(body).toContainText("1 × SAP read failed (HTTP 500)");
    await expect(retryRows).toHaveCount(1);
    expect(state.requests.slice(before)).toHaveLength(1);
    expect(state.requests[before]).toContain("/iflows/Billing?");
    await by("Search within results").clear();
    await retryRows.click();
    await expect(status).toContainText("Scan complete · 8 / 8");
    await expect(retryRows).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(title).toHaveText("Process orders");
    await expect(cls("meta")).toContainText("Cycle");
    expect(state.requests.slice(before)).toHaveLength(2);
    expect(state.requests[before + 1]).toContain("/iflows/Entry?");
  });
  await test("filtered retry preserves Back through graph rebuild and reveals remaining read errors", async () => {
    await scan("server");
    await choose("Process orders");
    await btn("Inspect read errors").click();
    const search = by("Search within results");
    await search.fill("Billing");
    await body.getByRole("button", { name: "Create invoice" }).click();
    await expect(title).toHaveText("Create invoice");
    await expect(btn("← Back")).toBeVisible();
    const before = state.requests.length;
    state.fault = "";
    await btn("Retry this design").click();
    await expect(status).toContainText("1 recovered");
    await btn("← Back").click({ timeout: 2000 });
    await expect(title).toHaveText("Process orders");
    await expect(search).toHaveValue("Billing");
    await expect(by("Read errors only")).toBeChecked();
    await expect(body).toContainText("1 read error outside this search");
    await shot("review-filtered");
    await btn("Clear result search").click();
    await expect(search).toBeFocused();
    await expect(retryRows).toHaveCount(1);
    await body.getByRole("button", { name: "Receive order" }).click();
    await btn("Retry this design").click();
    await expect(status).toContainText("Scan complete · 8 / 8");
    await btn("← Back").click();
    await expect(by("Read errors only")).not.toBeChecked();
    await expect(body).toContainText("Dynamic");
    expect(state.requests.slice(before).map((s) => s.split("/iflows/")[1].split("?")[0])).toEqual(["Billing", "Entry"]);
    await scan();
    await expect(btn("← Back")).toBeHidden();
  });
  await test("Review retry honors permission changes, cancellation and stop conditions", async () => {
    await scan("server");
    await btn("Inspect read errors").click();
    state.fault = "partial";
    const before = state.requests.length;
    await body.getByRole("button", { name: /^Retry this design · .* \/ Billing$/ }).click();
    await expect(body).toContainText("Access denied (HTTP 403)");
    await expect(retryRows).toHaveCount(1);
    state.fault = "delay";
    await retryRows.click();
    await expect.poll(() => state.requests.length - before).toBe(2);
    await btn("Cancel").click();
    await expect(status).toContainText("Cancelled · Partial scan · 6 / 8");
    await expect(retryRows).toHaveCount(1);
    state.fault = "429";
    await retryRows.click();
    await expect(status).toContainText("SAP rate limit reached");
    await expect(retryRows).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(state.requests.slice(before).map((s) => s.split("/iflows/")[1].split("?")[0])).toEqual(["Billing", "Entry", "Entry"]);
  });
  await test("retry from an unread design keeps focus and replaces unknown impact", async () => {
    await scan("server");
    await btn("Clear").click();
    await choose("Create invoice");
    await tab("Impact");
    await expect(cls("metric")).toHaveCount(0);
    const before = state.requests.length;
    state.fault = "";
    await btn("Retry this design").click();
    await expect(status).toContainText("1 recovered");
    await expect(status).toContainText("Partial scan · 7 / 8");
    await expect(retry).toHaveText("Retry failed · 1");
    await expect(title).toHaveText("Create invoice");
    await tab("Impact");
    await expect(cls("metric")).toHaveCount(4);
    expect(state.requests.slice(before)).toHaveLength(1);
    expect(state.requests[before]).toContain("/iflows/Billing?");
  });
  await test("HTTP 500 recovery reads only failed designs and reconstructs cycles and impact", async () => {
    await scan("server");
    await expect(status).toContainText("6 / 8");
    await expect(retry).toHaveText("Retry failed · 2");
    await choose("Process orders");
    await expect(cls("meta")).not.toContainText("Cycle");
    await shot("retry");
    await btn("Inspect read errors").click();
    await expect(body).toContainText("2 × SAP read failed (HTTP 500)");
    await expect(body).toContainText("Use Retry failed");
    await shot("error-summary");
    await tab("Map");
    const before = state.requests.length;
    state.fault = "";
    await retry.click();
    await expect(status).toContainText("Scan complete · 8 / 8");
    await expect(status).toContainText("2 recovered");
    await expect(status).toContainText("Deployments from original scan");
    await expect(title).toHaveText("Process orders");
    await expect(cls("meta")).toContainText("Cycle");
    await expect(retry).toHaveCount(0);
    await tab("Impact");
    expect(await metrics()).toEqual(["3", "2", "2", "1"]);
    expect(state.requests.slice(before)).toHaveLength(2);
    expect(state.requests.slice(before).every((s) => /\/iflows\/(Entry|Billing)\?/.test(s))).toBe(true);
  });
  await test("retry restores Impact, direction, filters and search without restoring stale results", async () => {
    await scan("server");
    await choose("Process orders");
    await by("Find iFlow, ID or package").fill("Process orders");
    await tab("Impact");
    await by("Impact direction").selectOption("down");
    await by("Impact filter").selectOption("remote");
    const before = state.requests.length;
    state.fault = "";
    await retry.click();
    await expect(status).toContainText("2 recovered");
    await expect(cls("tab").filter({ hasText: "Impact" })).toHaveAttribute("aria-pressed", "true");
    await expect(by("Impact direction")).toHaveValue("down");
    await expect(by("Impact filter")).toHaveValue("remote");
    await expect(by("Find iFlow, ID or package")).toHaveValue("Process orders");
    await expect(cls("meta")).toContainText("Cycle");
    expect(state.requests.slice(before)).toHaveLength(2);
  });
  await test("recovered review clears hidden errors and empty unread filter", async () => {
    await scan("server");
    await by("Filter iFlows").selectOption("unread");
    await btn("Inspect read errors").click();
    state.fault = "";
    await retry.click();
    await expect(status).toContainText("2 recovered");
    await expect(by("Filter iFlows")).toHaveValue("");
    await expect(cls("entry")).toHaveCount(8);
    await expect(by("Read errors only")).not.toBeChecked();
    await expect(body).toContainText("Dynamic");
  });
  await test("a failed retry can become HTTP 404 without stale errors or extra requests", async () => {
    await scan("server");
    state.fault = "removed";
    await retry.click();
    await expect(status).toContainText("7 / 8 designs read · 1 read error");
    await expect(status).toContainText("found so far");
    await expect(status).toContainText("1 recovered");
    await expect(retry).toHaveCount(0);
    await tab("Review");
    await by("Result scope").selectOption("all");
    await expect(body).toContainText("HTTP 404");
    await expect(body).not.toContainText("HTTP 500");
  });
  await test("a 404 can be investigated against a single fresh listing without changing coverage", async () => {
    const before = state.requests.length;
    const check = btn("Check package listing");
    for (const [fault, message] of [
      ["removed", "same IDs and version"],
      ["changed", "entity ID changed"],
      ["gone", "No longer visible"],
    ]) {
      state.fault = fault;
      await check.click();
      await expect(body).toContainText(message);
      await expect(status).toContainText("Partial scan · 7 / 8");
      if (fault === "changed") await shot("verify-listing");
    }
    expect(state.requests.slice(before)).toEqual(Array(3).fill("GET /api/1.0/workspace/ws0/artifacts/"));
    await choose("Process orders");
    await cls("meta").getByRole("button", { name: /Cycle/ }).click();
    await body.getByText("Show possible cycle path via JMS", { exact: true }).click();
    await expect(cls("route")).toContainText("Partial scan");
  });
  await test("rate-limited listing retires retry advice for other temporary failures", async () => {
    await scan("mixedListing");
    await expect(status).toContainText("Retry failed: 1 design");
    await btn("Inspect read errors").click();
    await expect(retryRows).toHaveCount(1);
    state.fault = "limited";
    const before = state.requests.length;
    await btn("Check package listing").click();
    await expect(status).toContainText("HTTP 429");
    await expect(status).not.toContainText("Retry failed");
    await expect(body).toContainText("Reads stopped");
    await expect(body).not.toContainText("Use Retry failed");
    await expect(body).toContainText("1 × SAP read failed (HTTP 500)");
    await expect(retryRows).toHaveCount(0);
    await shot("listing-stopped");
    await expect(retry).toHaveCount(0);
    await expect(btn("Check package listing")).toBeDisabled();
    await choose("Create invoice");
    await tab("Impact");
    await expect(btn("Retry this design")).toHaveCount(0);
    expect(state.requests.slice(before)).toEqual(["GET /api/1.0/workspace/ws0/artifacts/"]);
    await scan("removed");
  });
  await test("listing checks respect rate limits and cannot change a later scan", async () => {
    const check = btn("Check package listing");
    await btn("Inspect read errors").click();
    state.fault = "limited";
    await check.click();
    await expect(status).toContainText("HTTP 429");
    await expect(check).toBeDisabled();
    await scan("removed");
    await btn("Inspect read errors").click();
    state.fault = "slowListing";
    await check.click();
    await expect(check).toBeDisabled();
    await scan();
    await expect(status).toContainText("Scan complete · 8 / 8");
    await expect(check).toHaveCount(0);
  });
  await test("jump to read errors excludes unrelated address warnings and preserves scope after Back", async () => {
    await scan("mixed");
    await btn("Inspect read errors").click();
    await expect(by("Read errors only")).toBeChecked();
    await expect(cls("item")).toHaveCount(2);
    await expect(body).toContainText("HTTP 502");
    await expect(body).toContainText("HTTP 403");
    await expect(body).not.toContainText("Dynamic");
    await shot("read-errors");
    await body.getByRole("button", { name: "Receive order" }).click();
    await btn("← Back").click();
    await expect(by("Read errors only")).toBeChecked();
    await by("Read errors only").uncheck();
    await expect(by("Result scope")).toHaveValue("all");
    await expect(body).toContainText("Dynamic");
  });
  await test("retry never repeats access denials and does not report a false complete scan", async () => {
    await scan("mixed");
    await expect(retry).toHaveText("Retry failed · 1");
    const before = state.requests.length;
    state.fault = "";
    await retry.click();
    await expect(status).toContainText("Partial scan · 7 / 8");
    await expect(retry).toHaveCount(0);
    expect(state.requests.slice(before)).toHaveLength(1);
    expect(state.requests[before]).toContain("/iflows/Entry?");
  });
  await test("a new rate limit or cancelling during retry retains successes and stops more reads", async () => {
    await scan("server");
    state.fault = "429";
    await retry.click();
    await expect(status).toContainText("SAP rate limit reached");
    await expect(retry).toHaveCount(0);
    await scan("server");
    state.fault = "delay";
    await retry.click();
    await expect(status).toContainText("Reading failed designs");
    await btn("Cancel").click();
    await expect(status).toContainText("Cancelled · Partial scan · 6 / 8");
    await expect(cls("entry")).toHaveCount(8);
    await expect(retry).toHaveText("Retry failed · 2");
    state.fault = "";
    await retry.click();
    await expect(status).toContainText("Scan complete · 8 / 8");
  });
  await test("duplicate collections, empty usage and partial coverage never certify no callers", async () => {
    await scan("ambiguousScript");
    await by("Filter iFlows").selectOption("scripts");
    await expect(cls("entry")).toHaveCount(2);
    await cls("entry").first().click();
    await expect(body).toContainText("Usage and impact are unknown");
    await expect(cls("jump")).toHaveCount(0);
    await expect(cls("meta")).toContainText("editor link unavailable");
    await expect(cls("tab").filter({ hasText: /^(Map|List|Resources) ·/ })).toHaveCount(0);
    await tab("Impact");
    await expect(cls("metric")).toHaveCount(0);
    await scan("partial");
    await by("Filter iFlows").selectOption("scripts");
    await cls("entry").click();
    await expect(body).toContainText("Unread designs");
    await scan("noFlows");
    await expect(title).toHaveText("Finance scripts");
    await expect(body).toContainText("No direct references found");
    await expect(cls("entry")).toHaveCount(1);
  });
  for (const [fault, message] of Object.entries({ empty: "No iFlows available", alias: "Ambiguous package catalog", root: "HTTP 403", html: "web page", json: "Invalid JSON", catalog: "Invalid package catalog" })) {
    await test("no stale catalog · " + fault, async () => {
      await scan(fault);
      await expect(modal).toContainText(message);
      if (fault !== "empty") {
        await expect(modal).not.toContainText("No iFlows available");
        await expect(modal).toContainText("Dependency counts are unknown");
      }
      await expect(cls("entry")).toHaveCount(0);
    });
  }
  await test("130 designs, bounded map and catalog paging with complete searchable list", async () => {
    const began = performance.now();
    await scan("large");
    await expect(status).toContainText("130 / 130");
    console.log("130 designs, offline scan through UI", Math.round(performance.now() - began), "ms");
    await choose("Flow 000");
    await expect(cls("node")).toHaveCount(60);
    await body.getByRole("button", { name: /See full list/ }).click();
    await expect(cls("item")).toHaveCount(60);
    await by("Search within results").fill("Flow 129");
    await expect(cls("item")).toHaveCount(1);
    await cls("catalog")
      .getByRole("button", { name: /Show more/ })
      .click();
    await cls("entry").nth(96).click();
    await expect(title).toHaveText("Flow 096");
    await expect(cls("entry")).toHaveCount(120);
  });
  await test("resource member search covers all users and the impact page has bounded DOM size", async () => {
    await choose("Flow 000");
    await tab("Resources");
    await by("Produces · /shared").fill("Flow 129");
    await expect(body).toContainText("Produces · 1 / 129");
    await expect(body.getByRole("button", { name: "Flow 129" })).toBeVisible();
    const before = state.requests.length;
    await body.getByRole("button", { name: "Flow 129" }).click();
    await expect(title).toHaveText("Flow 129");
    await btn("← Back").click();
    await expect(by("Produces · /shared")).toHaveValue("Flow 129");
    await expect(body).toContainText("Produces · 1 / 129");
    expect(state.requests.length).toBe(before);
    await tab("Impact");
    expect(await metrics()).toEqual(["129", "1", "129", "0"]);
    await expect(cls("item")).toHaveCount(30);
    await by("Search within results").fill("Flow 128");
    await expect(cls("item")).toHaveCount(1);
  });
  await test("impact can focus a flow beyond the catalog page without losing a matching search", async () => {
    const before = state.requests.length;
    const find = by("Find iFlow, ID or package");
    await find.fill("flow");
    await expect(cls("entry")).toHaveCount(60);
    await body.getByRole("button", { name: "Flow 128", exact: true }).click();
    await expect(cls("catalog").getByRole("button", { pressed: true })).toContainText("Flow 128");
    await expect(find).toHaveValue("flow");
    await expect(cls("entry")).toHaveCount(60);
    await btn("← Back").click();
    await expect(by("Search within results")).toHaveValue("Flow 128");
    await expect(cls("catalog").getByRole("button", { pressed: true })).toContainText("Flow 000");
    expect(state.requests.length).toBe(before);
  });
  await test("Back keeps expanded catalog and impact results at the prior reading position", async () => {
    const before = state.requests.length;
    await by("Search within results").fill("");
    for (const host of [cls("catalog"), body]) await host.getByRole("button", { name: /Show more/ }).click();
    const target = cls("item").nth(55).locator("button").first();
    await target.scrollIntoViewIfNeeded();
    await cls("catalog").evaluate((n) => (n.scrollTop = 2100));
    const positions = () => modal.evaluate((root) => ["catalog", "body"].map((part) => root.querySelector(".iflowDependencyViewer-" + part).scrollTop));
    const saved = await positions();
    expect(Math.min(...saved)).toBeGreaterThan(0);
    await target.click();
    await btn("← Back").click();
    await expect(cls("entry")).toHaveCount(120);
    await expect(cls("item")).toHaveCount(60);
    await expect(target).toBeInViewport();
    expect(await positions()).toEqual(saved);
    expect(state.requests.length).toBe(before);
  });
  await test("large JMS queue retains all relationships and counts each possible caller once", async () => {
    await scan("dense");
    await expect(status).toContainText("22500 links");
    await choose("Relay 000");
    await expect(cls("entry").first()).toContainText("In 150");
    await expect(cls("entry").first()).toContainText("Out 150");
    await expect(cls("node")).toHaveCount(60);
    await expect(cls("meta")).toContainText("150 iFlows");
    await expect(cls("tab").filter({ hasText: "List" })).toContainText("299");
    await by("Filter iFlows").selectOption("isolated");
    await expect(cls("entry")).toHaveCount(0);
    await btn("Clear").click();
    await tab("Impact");
    expect(await metrics()).toEqual(["149", "2", "0", "149"]);
    await by("Search within results").fill("Relay 149");
    await expect(cls("item")).toHaveCount(1);
    await expect(body).toContainText("Relay 149");
  });
  await test("full graph cycle filtering, cross-package counts, jump to last page and Back", async () => {
    const initial = state.requests.length;
    await cls("meta").getByRole("button", { name: /Cycle/ }).click();
    await expect(body).toContainText("1–60 of 22500 links");
    await expect(cls("item")).toHaveCount(60);
    await by("Cross-package only").check();
    await expect(body).toContainText("1–60 of 11250 links");
    await by("Link page").fill("188");
    await by("Link page").press("Enter");
    await expect(body).toContainText("11221–11250 of 11250 links");
    await expect(cls("item")).toHaveCount(30);
    await expect(btn("Next")).toBeDisabled();
    await btn("Previous").click();
    await expect(cls("item")).toHaveCount(60);
    await btn("Next").click();
    await expect(cls("item").last()).toContainText("Relay 149");
    await expect(cls("item").last()).toContainText("Relay 074");
    await shot("queue");
    await cls("item").last().getByRole("button", { name: "Relay 074" }).click();
    await btn("← Back").click();
    await expect(by("Link page")).toHaveValue("188");
    await expect(cls("item")).toHaveCount(30);
    await by("Search within results").fill("Relay 149");
    await expect(body).toContainText("1–60 of 150 links");
    await expect(by("Link page")).toHaveValue("1");
    await by("Search within results").fill("nonexistent");
    await expect(cls("item")).toHaveCount(0);
    await expect(body).toContainText("No links match");
    expect(state.requests.length).toBe(initial);
  });
  await test("shared live workflow verifies final page on a dense catalog", async () => {
    await btn("Close").click();
    const result = await inspectViewer(page);
    expect(result).toMatchObject({ designs: 150, links: 22500, reachable: 22500, upstream: 149, resources: 1, review: 0, cycles: 150, staticCycles: 0, possibleCycles: 150 });
    await open.click();
    await scan();
  });
  await test("choose a starting point during a running scan", async () => {
    state.fault = "delay";
    await btn("Rescan").click();
    const pending = by("Find an iFlow while scanning");
    await pending.fill("receive order");
    await pending.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await expect(pending).toHaveValue("receive order");
    await shot("scanning");
    await pending.press("Enter");
    await expect(title).toHaveText("Receive order");
    await expect(status).toContainText("Scan complete");
    await scan();
    await expect(title).toHaveText("Receive order");
  });
  await test("cancellation, rescan and late response isolation", async () => {
    state.fault = "delay";
    await btn("Rescan").click();
    await expect(status).toContainText("Reading iFlows");
    await btn("Cancel").click();
    await expect(status).toContainText("Cancelled");
    await by("Filter iFlows").selectOption("unread");
    await cls("entry").first().click();
    await tab("Impact");
    await expect(body).toContainText("Scan stopped");
    await expect(cls("metric")).toHaveCount(0);
    await scan();
    await expect(status).toContainText("Scan complete");
    await expect(cls("entry")).toHaveCount(8);
  });
  await test("close during scan and reopen without cached results", async () => {
    state.fault = "delay";
    await btn("Rescan").click();
    await expect(status).toContainText("Reading iFlows");
    await btn("Close").click();
    await expect(modal).toHaveCount(0);
    await open.click();
    await expect(btn("Scan tenant")).toBeVisible();
    await expect(cls("entry")).toHaveCount(0);
    await scan();
    await choose("Process orders");
    await cls("jump").click();
    await page.waitForURL(origin + editor);
  });
  await test("same-tab navigation and editor auto selection", async () => {
    await open.click({ timeout: 15000 });
    await scan();
    await expect(title).toHaveText("Process orders");
    await btn("Close").click();
    await page.goto(origin + overview);
    await expect(open).toBeVisible({ timeout: 15000 });
  });
  await test("shared live acceptance workflow against the synthetic catalog", async () => {
    const result = await inspectViewer(page);
    expect(result).toMatchObject({ designs: 8, links: 6, review: 11, cycles: 3, staticCycles: 0, possibleCycles: 3 });
    expect(result.resources).toBeGreaterThan(0);
    await expect(modal).toHaveCount(0);
  });
  if (!ff)
    await test("removing the activation setting stops an in-flight scan and discards results", async () => {
      await open.click();
      state.fault = "delay";
      await btn("Scan tenant").click();
      await expect(status).toContainText("Reading iFlows");
      const settings = await context.newPage();
      try {
        await settings.goto("chrome-extension://" + id + "/popup/popup.html");
        await settings.evaluate(() => chrome.storage.sync.remove("iflowDependencyViewer---isActive"));
        await expect(modal).toHaveCount(0);
        await settings.evaluate(() => chrome.storage.sync.set({ "iflowDependencyViewer---isActive": true }));
      } finally {
        await settings.close();
      }
      await page.reload();
      await expect(open).toBeVisible({ timeout: 15000 });
    });
  if (!ff)
    await test("disabling plugin while open closes viewer and clears results", async () => {
      await open.click();
      await scan();
      const settings = await context.newPage();
      try {
        await settings.goto("chrome-extension://" + id + "/popup/popup.html");
        await settings.evaluate(() => chrome.storage.sync.set({ "iflowDependencyViewer---isActive": false }));
        await expect(modal).toHaveCount(0);
      } finally {
        await settings.close();
      }
      await page.reload();
      await page.locator("#__more_plugins").waitFor({ timeout: 15000 });
      await expect(open).toHaveCount(0);
    });
  if (ff) console.log("Firefox baseline diagnostics", baseline.size);
  console.log(channel, passed, "checks passed. No unexpected requests, errors or extra tabs.");
} catch (error) {
  await shot("failure");
  console.log("Unexpected", state.unexpected, "errors", state.errors, "status", await status.textContent({ timeout: 400 }).catch(() => "closed"));
  throw error;
} finally {
  if (ff) await ff.close();
  else await context.close();
}
