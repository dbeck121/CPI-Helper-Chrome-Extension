import { serveDeployment, checkDeployment } from "./deployment.mjs";
// Real MV3 extension UI. No real workspace, browser profile or business data.
import { inspectHistory, inspectDeployment } from "./acceptance.mjs";
import { launchFirefox, baselineErrors } from "./firefox.mjs";
import { chromium, expect } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import JSZip from "../../lib/jszip/jszip.min.js";
import { checkPluginSource, checkAddedLines, checkManifest, checkGlobalNames, looksMinified, createResults } from "../../.github/scripts/pr-check.mjs";

// Exercise the same reader with streamed responses that have no length header.
{
  const api = {};
  const source = readFileSync("plugins/iflowDiffViewer.js", "utf8");
  runInNewContext(source.replace("pluginList.push(plugin);", "api.read = readPayload; api.request = read;"), {
    api, Blob, TextDecoder, AbortController, setTimeout, clearTimeout, fetch: async () => api.response,
  });
  // A failed or stalled stream teardown must not mask the original diagnosis.
  const request = (kind) => api.request("/test", new AbortController().signal, kind);
  const broken = (status, headers = {}) => new Response(new ReadableStream({
    cancel() { throw new Error("stream already closed"); },
  }), { status, headers });
  for (const status of [401, 403, 404, 429, 503]) {
    api.response = broken(status);
    await assert.rejects(request(), { status });
  }
  api.response = broken(200, { "content-type": "text/html" });
  await assert.rejects(request(), /Check your login/);
  api.response = broken(200, { "content-length": String(24 * 1024 * 1024 + 1) });
  await assert.rejects(request("jar"), /24 MiB/);
  api.response = broken(200);
  await assert.rejects(request("token"), /did not return/);
  api.response = broken(200, { "x-csrf-token": "test-only" });
  assert.equal(await request("token"), "test-only");
  api.response = new Response(new ReadableStream({ cancel: () => new Promise(() => {}) }), { status: 403 });
  await assert.rejects(request(), { status: 403 });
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
  let cancelled = false;
  const chunk = new Uint8Array(1024 * 1024);
  const oversized = new Response(
    new ReadableStream({
      pull(c) {
        c.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
        throw new Error("reader teardown failed");
      },
    })
  );
  await assert.rejects(api.read(oversized), /exceeds 16 MiB/);
  assert(cancelled);
  await assert.rejects(api.read(new Response("x", { headers: { "content-length": String(16 * 1024 * 1024 + 1) } })), /oversized|exceeds/);
}

const results = createResults();
for (const ext of ["js", "css"]) {
  const file = "plugins/iflowDiffViewer." + ext;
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
  const group = stripped.content_scripts.find((g) => g[type]?.includes("/plugins/iflowDiffViewer." + type));
  group[type].splice(group[type].indexOf("/plugins/iflowDiffViewer." + type), 1);
}
expect(stripped).toEqual(JSON.parse(upstream));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
for (const key of ["dependencies", "devDependencies"]) expect(pkg[key]).toEqual(JSON.parse(baseFile("package.json"))[key]);
for (const file of ["README.md", "whatsNew/whatsNewLog.js"]) expect(readFileSync(file, "utf8")).toContain("[Plugin] iFlow Diff Viewer");
// The upstream URL scanner reports OMG and W3C XML namespace literals.
// Require those exact declarations, and reject any unexpected finding.
for (const finding of results.items) {
  expect(finding).toMatchObject({ level: "warning", rule: "data-flow", file: "plugins/iflowDiffViewer.js" });
  const line = readFileSync(finding.file, "utf8").split("\n")[finding.line - 1];
  const pointChecks = [
    'return p.localName === "waypoint" && p.namespaceURI === "http://www.omg.org/spec/DD/20100524/DI" && !p.hasChildNodes() &&',
    'p.getAttributeNS("http://www.w3.org/2001/XMLSchema-instance", "type") === "dc:Point" &&',
    'p.lookupNamespaceURI("dc") === "http://www.omg.org/spec/DD/20100524/DC";',
  ];
  if (!pointChecks.includes(line.trim())) expect(line).toMatch(/(?:const bpmn = |node\.namespaceURI === )"http:\/\/www\.omg\.org\/spec\/(?:BPMN|DD)\/20100524\/(?:MODEL|DI|DC)"/);
}
console.log("Upstream XML namespace warnings", results.items.length);
const channel = process.env.DIFF_BROWSER || "chromium";
const chrome = channel === "chrome";
// Never run workspace assertions against a browser loaded from an older ZIP.
const sourceVersion = readFileSync("plugins/iflowDiffViewer.js", "utf8").match(/\bversion: "(\d+\.\d+\.\d+)"/)[1];
const packaged = process.argv.includes("--packaged");
const root = resolve(packaged ? "dist/CPI-Helper-iFlow-Diff-Viewer-" + sourceVersion : process.env.DIFF_ROOT || ".");
if (root !== resolve(".")) {
  for (const file of ["manifest.json", "plugins/iflowDiffViewer.js", "plugins/iflowDiffViewer.css"]) {
    if (!readFileSync(resolve(root, file)).equals(readFileSync(file))) throw new Error("Stale test build. Rebuild iflow-diff-viewer before testing " + file);
  }
}
console.log("Diff Viewer", sourceVersion, root === resolve(".") ? "workspace" : "verified build");
const origin = "https://example.integrationsuite.cfapps.eu10.hana.ondemand.com";
const overview = "/shell/monitoring/Overview";
const editor = "/shell/design/contentpackage/Sales/integrationflows/Orders";
const state = { fault: 0, requests: [], unexpected: [], errors: [], duplicates: false };
function xml(rev, x) {
  const prop = (k, v) => "<i:property><key>" + k + "</key><value>" + v + "</value></i:property>";
  return (
    '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:i="http://sap.com/it/" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC">\n' +
    '<process id="OrderFlow" name="Order processing">\n<callActivity id="Modifier_1" name="Set region"><extensionElements>' +
    prop("activityType", "Enricher") +
    prop("cmdVariantUri", "ctype::FlowstepVariant/cname::Enricher/version::1.6.1") +
    prop("messageBody", "Order-" + rev) +
    "</extensionElements></callActivity>\n" +
    '<messageFlow id="HTTP_1" name="Send orders"><extensionElements>' +
    prop("ComponentType", "HTTP") +
    prop("address", "{{OrdersUrl}}/v" + rev) +
    '</extensionElements></messageFlow>\n</process>\n<BPMNShape xmlns="http://www.omg.org/spec/BPMN/20100524/DI"><dc:Bounds x="' +
    x +
    '" y="32"/></BPMNShape></definitions>'
  );
}
async function bundle(rev, id, malformed = true) {
  const zip = new JSZip();
  if (id) zip.file("META-INF/MANIFEST.MF", "Bundle-SymbolicName: " + id + "\r\nBundle-Version: " + rev + ".0.0\r\n");
  const dir = "src/main/resources/";
  zip.file(dir + "scenarioflows/integrationflow/Orders.iflw", xml(rev, rev * 50));
  zip.file(dir + "scenarioflows/integrationflow/Layout.iflw", xml(1, rev * 50));
  zip.file(
    dir + "script/Orders.groovy",
    [
      "import com.sap.gateway.ip.core.customdev.util.Message",
      "",
      "def Message processData(Message message) {",
      '    def region = "' + (rev === 1 ? "DE" : "CN") + '"',
      "    def body = message.getBody(String)",
      "    message.setHeader('Region', region)",
      "",
      '    message.setProperty("Version", ' + rev + ")",
      "    return message",
      "}",
    ].join("\n")
  );
  zip.file(dir + "mapping/Order.mmap", "<mapping target='sales'>" + rev + "</mapping>");
  zip.file(dir + "mapping/Convert.xsl", "<xsl:stylesheet xmlns:xsl='http://www.w3.org/1999/XSL/Transform' version='1.0'><xsl:text> " + rev + " </xsl:text></xsl:stylesheet>");
  zip.file(dir + "parameters.prop", "OrdersUrl=/orders/v" + rev);
  zip.file(dir + "schema.xsd", "<schema/>");
  if (malformed) zip.file(dir + "bad.xml", "<invalid>" + rev);
  zip.file(dir + "binary.dat", Buffer.from([0, 255, rev]));
  zip.file(dir + (rev === 1 ? "old.xml" : "new.xml"), "<document/>");
  zip.file("notes.txt", "<img src=x onerror=alert(1)>");
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
const archives = await Promise.all([bundle(1), bundle(2), bundle(3)]);
const remote = new Map();
for (const id of ["Orders", "Billing"]) remote.set(id, await Promise.all([1, 2, 3].map((v) => bundle(v, id))));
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
    args: [
      "--no-proxy-server",
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND",
      ...(chrome ? ["--enable-unsafe-extension-debugging"] : ["--disable-extensions-except=" + root, "--load-extension=" + root]),
    ],
  }));
const path = "test-results/iflow-diff-viewer/";
mkdirSync(path, { recursive: true });
const page = context.pages()[0];
const profileStarted = Date.now();
const shot = (name) => page.screenshot({ path: path + channel + "-" + name + ".png", animations: "disabled" });
page.setDefaultTimeout(6000);
const modal = page.locator(".iflowDiffViewer");
const by = (name) => modal.getByLabel(name, { exact: true });
const btn = (name) => modal.getByRole("button", { name, exact: true });
const status = modal.getByRole("status");
const file = (name) => modal.locator(".iflowDiffViewer-file").filter({ hasText: name });
const panel = modal.locator(".iflowDiffViewer-panel");
const open = page.locator("#cpiHelperToolbarPlugin--iflowDiffViewer");
async function openHistory(options) {
  await open.click(options);
  await btn("Version history").click();
}
let passed = 0;
async function test(title, fn) {
  await fn();
  expect(state.unexpected).toEqual([]);
  expect(state.errors).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  console.log("ok", ++passed, title);
}
async function compare() {
  await btn("Compare").click();
  await expect(btn("Compare")).toBeEnabled({ timeout: 15000 });
}
try {
  let expectedXmlErrors = 0;
  function diagnostic(message) {
    // Firefox logs DOMParser errors even when the caller handles parsererror.
    // The intentionally broken bad.xml fixture contains exactly "<invalid>1" etc.
    if (ff && message.includes("XML Parsing Error: no root element found\nLocation: " + origin + overview + "\nLine Number 1, Column 11:")) {
      expectedXmlErrors++;
      return;
    }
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
    if (method === "GET" && (await serveDeployment(route, url, state))) return;
    if (method === "GET" && (p === "/api/v1/" || p === "/odata/api/v1/")) {
      if (state.delayCatalog && p === "/api/v1/") await new Promise((resolve) => setTimeout(resolve, 650));
      if (state.meta === "atom")
        return route.fulfill({
          contentType: "application/atomsvc+xml",
          body: '<app:service xmlns:app="http://www.w3.org/2007/app"><app:workspace><app:collection href="IntegrationDesigntimeArtifacts"/></app:workspace></app:service>',
        });
      if (state.meta === "invalid") return json({ d: { EntitySets: {} } });
      if (state.discoveryFault) return route.fulfill({ status: state.discoveryFault });
      if (state.meta === "unknown") return route.fulfill({ status: 404 });
      const limited = state.meta === "limited" || state.meta === "native" || (state.meta === "shell" && p === "/api/v1/");
      return json({ d: { EntitySets: ["MessageProcessingLogs", ...(limited ? [] : ["IntegrationDesigntimeArtifacts"])] } });
    }
    if (p === "/api/1.0/user" && method === "GET" && req.headers()["x-csrf-token"] === "Fetch") return route.fulfill({ json: {}, headers: { "X-CSRF-Token": "test-only" } });
    if (p === "/api/1.0/workspace/" && method === "GET") {
      if (state.catalog) return route.fulfill({ status: state.catalog });
      return json([
        { id: "pkg1", technicalName: "Sales", title: "Sales" },
        { id: "pkg2", technicalName: "ERP", title: "Finance" },
      ]);
    }
    if (/^\/api\/1.0\/workspace\/pkg[12]\/artifacts\/$/.test(p) && method === "GET") {
      const id = p.includes("pkg1") ? "Orders" : "Billing";
      return json([
        {
          id: "id-" + id,
          entityID: state.meta === "native" ? "entity-" + id : "id-" + id,
          modifiedAt: state.savedAgain ? 2 : 1,
          tooltip: id,
          type: "IFlow",
          name: id,
          semanticVersion: ["draft", "draftChanged", "draftMeta", "draftComment", "draftInvalidDate"].includes(state.deploy) ? "Draft" : state.stale ? "2.0.0" : "3.0.0",
        },
        { type: "ScriptCollection" },
        ...(state.deploy === "aliasDesign" ? [{ type: "IFlow", tooltip: "Other", id: "id-" + id }] : []),
      ]);
    }
    if (
      /^\/api\/1.0\/workspace\/pkg[12]\/artifacts\/id-(Orders|Billing)$/.test(p) &&
      method === "PUT" &&
      url.search === "?versionhistory=true&webdav=REPORT" &&
      req.headers()["x-csrf-token"] === "test-only" &&
      !req.postData()
    ) {
      if (state.delayReport && p.endsWith("Orders")) await new Promise((resolve) => setTimeout(resolve, 400));
      if (state.invalidJson) return route.fulfill({ contentType: "application/json", body: "{broken" });
      if (state.report) return route.fulfill({ status: state.report });
      if (state.empty) return json([]);
      if (state.reused || state.reusedDates)
        return json(
          [4, 2, 1, 3].map((n) => ({
            semanticVersion: n === 1 ? "1.0.0" : "3.0.0",
            technicalVersion: n,
            comment: "Edit " + n,
            createdDate: state.reusedDates ? String(Date.UTC(2026, 9, n, state.resaved && n === 4 ? 3 : 2)) : undefined,
            state: "versioned",
          }))
        );
      if (state.historySize)
        return json(
          Array.from({ length: state.historySize }, (_, n) => ({
            semanticVersion: "2.0." + n,
            technicalVersion: n + 1,
            comment: "Change " + n,
            createdDate: String(Date.UTC(2026, 10, 1)),
            createdBy: "Reviewer",
            state: "versioned",
          }))
        );
      return json(
        [2, 1, 3].map((n) => ({
          semanticVersion: state.meta === "limited" ? ["", "1.0.12", "1.0.1", "1.0.2"][n] : (state.duplicates && n === 1 ? 2 : n) + ".0.0",
          technicalVersion: state.conflict && n === 3 ? 2 : state.changed && n === 3 ? 4 : n,
          comment: ["", "Initial order mapping", "Set the region header", "Update receiver endpoint"][n],
          createdBy: n === 1 ? "Developer A" : "Developer B",
          createdDate: String(Date.UTC(2026, 9, n, state.resaved && n === 2 ? 3 : 2)),
          state: state.draft && n === 3 ? "workingcopy " : state.unknown && n === 3 ? "unknown" : "versioned",
          ...(n === 3 && state.badRevision),
        }))
      );
    }
    const model = p.match(/^\/api\/1\.0\/workspace\/pkg[12]\/artifacts\/id-(Orders|Billing)\/entities\/id-\1\/iflows\/\1$/);
    if (model && method === "GET" && !url.search) {
      const id = model[1];
      if (state.modelFault === 403) return route.fulfill({ status: 403 });
      return json({
        version: "editor",
        propertyViewModel: {
          manifestContent: { "Bundle-SymbolicName": (state.modelFault === "identity" ? id + "-other" : id) + ";singleton:=true", "Bundle-Version": state.modelFault === "version" ? "1.0.0" : "3.0.0" },
        },
        bpmnModel: { shapes: [{ id: "A", attributes: { type: "Process", name: id, x: 100 } }], connectors: [{ id: "connector", source: "A", target: "B", attributes: { type: "Flow" } }] },
        listOfExternalizedPropertiesModel: state.modelFault === "bad" ? null : [{ propertyObj: { key: "URL", defaultValue: id, value: "configured-excluded" } }],
      });
    }
    const native = p.match(/^\/api\/1\.0\/workspace\/pkg[12]\/artifacts\/id-(Orders|Billing)\/entities\/entity-\1$/);
    if (native && method === "GET" && url.search === "?attachment=true&downloadOption=EXCL_CONF" && !req.headers().label && !req.postData()) {
      if (state.nativeFault === 403 && native[1] === "Orders") return route.fulfill({ status: 403 });
      return route.fulfill({ contentType: "application/x-zip-compressed", body: remote.get(native[1])[state.nativeFault === "drift" ? 1 : 2] });
    }
    const version = p.match(/^\/(?:odata\/)?api\/v1\/IntegrationDesigntimeArtifacts\(Id='(Orders|Billing)',Version='([123])\.0\.0'\)\/\$value$/);
    if (version && method === "GET") {
      // The documented API targets the current version. Success for an older
      // label in other cases is an intentionally hypothetical test capability.
      if (state.fault === "currentOnly" && version[2] !== "3") return route.fulfill({ status: 404 });
      if (state.afterDownload) state[state.afterDownload] = true;
      if (state.fault === "alwaysCurrent") return route.fulfill({ contentType: "application/zip", body: remote.get(version[1])[2] });
      if (state.fault === "incomplete" || state.fault === "ambiguous") {
        const z = new JSZip();
        let manifest = "Bundle-SymbolicName: " + version[1] + "\r\nBundle-Version: " + version[2] + ".0.0\r\n";
        if (state.fault === "ambiguous") manifest += "Bundle-Version: 3.0.0\r\n";
        z.file("META-INF/MANIFEST.MF", manifest);
        return route.fulfill({ contentType: "application/zip", body: await z.generateAsync({ type: "nodebuffer" }) });
      }
      if (state.fault === "network") return route.abort();
      if (state.fault === "html") return route.fulfill({ contentType: "text/html; charset=utf-8", body: "Sign in" });
      if (state.fault === "wrong")
        return route.fulfill({
          contentType: "application/zip",
          body: await new JSZip().file("META-INF/MANIFEST.MF", "Bundle-SymbolicName: " + version[1] + "\r\nBundle-Version: 9.0.0\r\n").generateAsync({ type: "nodebuffer" }),
        });
      if (state.fault === "wait") await new Promise((resolve) => setTimeout(resolve, 1500));
      if (typeof state.fault === "number" && state.fault) return route.fulfill({ status: state.fault });
      const id = state.fault === "identity" ? (version[1] === "Orders" ? "Billing" : "Orders") : version[1];
      return route.fulfill({ contentType: "application/zip", body: (state.fault === "missing" ? archives : remote.get(id))[Number(version[2]) - 1] });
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
    await page.locator('label[for="cpiHelper_popup_plugins-iflowDiffViewer"]').click();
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
  await checkDeployment({ test, by, btn, status, file, modal, state, shot, expect });
  await test("version history remains selectable after deployment review", async () => {
    await openHistory();
  });
  async function choose() {
    await by("Left package").selectOption("1");
    await by("Left iFlow").selectOption("0");
    await expect(by("Right version")).toBeEnabled();
  }
  await test("history sorted, prior vs current, shared catalog and read-only REPORT", async () => {
    await choose();
    await expect(by("Left version")).toHaveValue("1");
    await expect(by("Right version")).toHaveValue("0");
    expect(state.requests.filter((s) => s.startsWith("PUT"))).toHaveLength(1);
    await shot("sources");
    await compare();
    await expect(status).toContainText("Compared by path");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(12);
    await btn("Show sources").click();
  });
  await test("CPI history search, pair navigation, reverse, refresh, one shared revision request", async () => {
    await expect(btn("Version history")).toHaveAttribute("aria-pressed", "true");
    await expect(by("Right package")).toBeHidden();
    await expect(by("Left source")).toBeHidden();
    await expect(btn("Baseline 2.0.0")).toHaveAttribute("aria-pressed", "true");
    await btn("Previous pair").click();
    await expect(btn("Target 2.0.0")).toHaveAttribute("aria-pressed", "true");
    await btn("Newer pair").click();
    await expect(btn("Target 3.0.0")).toHaveAttribute("aria-pressed", "true");
    const q = by("Find version, author or comment");
    await q.fill("developer a");
    await expect(modal.locator(".iflowDiffViewer-pick")).toHaveCount(2);
    await btn("Baseline 1.0.0").click();
    await expect(status).toContainText("1 intervening");
    await q.fill("region");
    await expect(btn("Target 2.0.0")).toBeVisible();
    await q.fill("");
    await btn("⇄ Swap").click();
    await expect(by("Left version")).toHaveValue("0");
    await btn("Latest two").click();
    const before = state.requests.length;
    await btn("Refresh").click();
    await expect(btn("Compare")).toBeEnabled();
    const calls = state.requests.slice(before);
    expect(calls.filter((x) => x.includes("REPORT"))).toHaveLength(1);
    expect(calls.filter((x) => x === "GET /api/v1/")).toHaveLength(1);
    await page.setViewportSize({ width: 390, height: 780 });
    await expect(btn("Target 2.0.0")).toBeVisible();
    expect(await modal.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1440, height: 895 });
  });
  await test("historical pair, raw resource states and two separate change blocks", async () => {
    await btn("Baseline 1.0.0").click();
    await btn("Target 2.0.0").click();
    const before = state.requests.length;
    await compare();
    const reads = state.requests.slice(before);
    expect(reads).toHaveLength(4);
    expect(reads[2]).toBe("GET /api/1.0/user");
    expect(reads[3]).toBe("PUT /api/1.0/workspace/pkg1/artifacts/id-Orders?versionhistory=true&webdav=REPORT");
    for (const v of [1, 2]) expect(reads).toContain("GET /api/v1/IntegrationDesigntimeArtifacts(Id='Orders',Version='" + v + ".0.0')/$value");
    await expect(file("old.xml")).toContainText("Deleted");
    await expect(file("new.xml")).toContainText("Added");
    await expect(file("schema.xsd")).toContainText("Unchanged");
    await file("Orders.groovy").click();
    await expect(panel).toContainText("1 / 2 changes");
    await btn("Next ↓").click();
    await expect(panel).toContainText("2 / 2 changes");
    await expect(panel.locator(".iflowDiffViewer-minus")).toHaveCount(2);
    await expect(panel.locator(".iflowDiffViewer-plus .iflowDiffViewer-edit").first()).toHaveText("CN");
    await expect(by("Left version")).toBeHidden();
    await shot("groovy");
    await btn("↑ Previous").click();
    await panel.locator(".iflowDiffViewer-code").press("F7");
    await expect(panel).toContainText("2 / 2 changes");
    await panel.locator(".iflowDiffViewer-code").press("Shift+F7");
    await expect(panel).toContainText("1 / 2 changes");
  });
  await test("layout and raw files, mapping, XSLT and explicit parse limits", async () => {
    await file("Layout.iflw").click();
    await expect(panel).toContainText("Same focused XML");
    await expect(panel.locator(".iflowDiffViewer-plus")).toHaveCount(0);
    await btn("Show raw files").click();
    await expect(panel.locator(".iflowDiffViewer-plus")).toHaveCount(1);
    for (const name of ["Order.mmap", "Convert.xsl"]) {
      await file(name).click();
      await expect(panel.locator(".iflowDiffViewer-plus")).toHaveCount(1);
    }
    await file("bad.xml").click();
    await expect(panel).toContainText("Invalid XML");
    await file("binary.dat").click();
    await expect(panel).toContainText("Binary");
    await expect(panel).toContainText("Bytes differ");
    await file("notes.txt").click();
    await expect(panel).toContainText("<img");
    await expect(modal.locator("img")).toHaveCount(0);
  });
  await test("components, adapters, content modifiers, parameters and find", async () => {
    await by("Comparison view").selectOption("settings");
    for (const [name, value] of [
      ["Component", "OrderFlow"],
      ["Adapter", "OrdersUrl"],
      ["Content Modifier", "Order-2"],
      ["Parameter", "/orders/v2"],
    ]) {
      await file(name).click();
      await expect(panel).toContainText(value);
    }
    await by("Search files or text").fill("OrdersUrl");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(2);
    await file("Adapter").click();
    await expect(panel.locator("mark").first()).toBeVisible();
    await shot("configuration");
    await by("Search files or text").fill("");
    await by("Comparison view").selectOption("raw");
    await by("File status").selectOption("Deleted");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(1);
    await expect(panel).toContainText("old.xml");
  });
  await test("cross-package, swap and identical version", async () => {
    await btn("Show sources").click();
    await btn("Different iFlows").click();
    await by("Right package").selectOption("0");
    await by("Right iFlow").selectOption("0");
    await compare();
    await expect(panel).toContainText("Billing");
    await btn("⇄ Swap").click();
    await compare();
    await expect(panel).toContainText("Left · Billing");
    await by("Left package").selectOption("1");
    await by("Left iFlow").selectOption("0");
    await by("Left version").selectOption("2");
    const before = state.requests.length;
    await compare();
    const calls = state.requests.slice(before);
    expect(calls.filter((r) => r.includes("/$value"))).toHaveLength(1);
    expect(calls.filter((r) => r.includes("REPORT"))).toHaveLength(1);
    expect(calls).toHaveLength(3);
    await expect(status).toContainText("Identical");
  });
  for (const [fault, text] of [
    [401, "Sign in"],
    [403, "Access denied"],
    [404, "unavailable"],
    [429, "rate limit"],
    [500, "HTTP 500"],
    ["html", "web page"],
    ["network", "connection"],
    ["wrong", "different version"],
    ["identity", "different iFlow"],
    ["missing", "no verifiable"],
  ]) {
    await test("download failure " + fault + " clears old data", async () => {
      state.fault = fault;
      await compare();
      await expect(status).toContainText(text);
      await expect(panel).toHaveCount(0);
    });
  }
  await test("cancel pending download and recover", async () => {
    state.fault = "wait";
    await btn("Compare").click();
    await btn("Cancel").click();
    await expect(status).toContainText("cancelled");
    state.fault = 0;
    await compare();
    await expect(status).toContainText("Identical");
  });
  await test("current model scope pins current versions and never substitutes old exports", async () => {
    await btn("Current models").click();
    await expect(by("Right version")).toHaveValue("0");
    await expect(by("Left version")).toBeDisabled();
    await by("Left package").selectOption("0");
    await by("Left iFlow").selectOption("0");
    await expect(btn("Compare")).toBeEnabled();
    const start = state.requests.length;
    await compare();
    const calls = state.requests.slice(start);
    expect(calls.filter((route) => route.includes("/iflows/"))).toHaveLength(2);
    expect(calls.filter((route) => route.endsWith("/user"))).toHaveLength(1);
    expect(calls.filter((route) => route.includes("REPORT"))).toHaveLength(2);
    expect(calls).toHaveLength(5);
    await expect(status).toContainText("Limited to current");
    await expect(file("Connections")).toContainText("Unchanged");
    await file("Parameter defaults").click();
    await expect(panel).toContainText("defaultValue");
    await expect(panel).not.toContainText("configured-excluded");
    await shot("current");
    state.changed = true;
    await compare();
    await expect(status).toContainText("Version history changed");
    await expect(panel).toHaveCount(0);
    state.changed = false;
    for (const [fault, message] of [
      [403, "Access denied"],
      ["bad", "Incomplete"],
      ["identity", "version changed"],
      ["version", "version changed"],
    ]) {
      state.modelFault = fault;
      await compare();
      await expect(status).toContainText(message);
      await expect(panel).toHaveCount(0);
    }
    state.modelFault = null;
    await btn("Different iFlows").click();
    await expect(by("Right version")).toHaveValue("2");
    await expect(by("Left version")).toBeEnabled();
  });
  const local = (side, buffer) => by(side + " ZIP").setInputFiles({ name: side + ".zip", mimeType: "application/zip", buffer });
  await test("mixed ZIP and tenant, restore tenant selection", async () => {
    const before = state.requests.length;
    await by("Right source").selectOption("zip");
    await local("Right", archives[2]);
    await compare();
    await expect(panel).toContainText("Right · Right.zip");
    expect(state.requests.slice(before)).toEqual([
      "GET /api/v1/IntegrationDesigntimeArtifacts(Id='Billing',Version='2.0.0')/$value",
      "GET /api/1.0/user",
      "PUT /api/1.0/workspace/pkg2/artifacts/id-Billing?versionhistory=true&webdav=REPORT",
    ]);
    await by("Right source").selectOption("tenant");
    await expect(by("Right version")).toHaveValue("2");
  });
  await test("local ZIP pair, no upload, compact and dark theme", async () => {
    const before = state.requests.length;
    await btn("⇄ Swap").click();
    await btn("Local ZIPs").click();
    await expect(by("Left ZIP")).toBeVisible();
    await expect(by("Right ZIP")).toBeVisible();
    await local("Left", archives[0]);
    await local("Right", archives[1]);
    await compare();
    await file("Orders.groovy").click();
    await btn("Hide sources").click();
    await page.setViewportSize({ width: 840, height: 650 });
    await page.evaluate(() => {
      document.documentElement.classList.add("sapUiTheme-sap_horizon_dark");
      document.documentElement.style.cssText =
        "--sapTextColor:#f5f6f7;--sapGroup_ContentBackground:#1d2d3e;--sapBackgroundColor:#162333;--sapContent_LabelColor:#b6c8dd;--sapField_Background:#1d2d3e;--sapLinkColor:#91c8ff;--sapGroup_ContentBorderColor:#40566e;--sapButton_Background:#1d2d3e;--sapButton_TextColor:#91c8ff;--sapInformationBackground:#10365b";
    });
    await shot("dark");
    await btn("Show sources").click();
    await page.setViewportSize({ width: 1440, height: 895 });
    expect(await modal.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    expect(state.requests.length).toBe(before);
  });
  await test("broken ZIP, CRC and ambiguous paths", async () => {
    await local("Left", Buffer.from("invalid"));
    await compare();
    await expect(status).toContainText("Invalid");
    const z = new JSZip();
    z.file("sample.txt", "abc");
    const data = await z.generateAsync({ type: "nodebuffer" });
    data[data.indexOf("abc")] = 120;
    await local("Left", data);
    await compare();
    await expect(status).toContainText("integrity");
    const conflict = await z.generateAsync({ type: "nodebuffer" });
    conflict[conflict.indexOf("sample.txt")] = 98;
    await local("Left", conflict);
    await compare();
    await expect(status).toContainText("Inconsistent ZIP path");
    for (const name of ["C:/ambiguous.xml", "bad\\name.xml", "bad\u001fname.xml"]) {
      const unsafe = new JSZip().file(name, "test", { createFolders: false });
      await local("Left", await unsafe.generateAsync({ type: "nodebuffer" }));
      await compare();
      await expect(status).toContainText("Ambiguous ZIP path");
    }
    z.file("../invalid.xml", "bad");
    await local("Left", await z.generateAsync({ type: "nodebuffer" }));
    await compare();
    await expect(status).toContainText(/path/i);
    const duplicated = await new JSZip().file("a.txt", "one").file("b.txt", "two").generateAsync({ type: "nodebuffer" });
    await local("Left", Buffer.from(duplicated.toString("latin1").replaceAll("b.txt", "a.txt"), "latin1"));
    await compare();
    await expect(status).toContainText("Duplicate");
  });
  await test("different model paths, layout, significant XML, DTD, raw bytes and line limits", async () => {
    const side = async (name, rev) => {
      const z = new JSZip();
      z.file(name + ".iflw", xml(rev, rev));
      z.file("META-INF/MANIFEST.MF", "Bundle-SymbolicName: " + name + "\r\nBundle-Version: 1.0." + rev + "\r\n");
      z.file("order.xml", rev === 1 ? "<a x='1' y='2'>\n<b/>\n</a>" : "<a y='2' x='1'><b/></a>");
      z.file("space.xml", rev === 1 ? "<a> </a>" : "<a></a>");
      z.file("closed.xml", "<!DOCTYPE foo><foo/>");
      z.file("eol.txt", rev === 1 ? "test\r\n" : "test\n");
      z.file("empty.txt", rev === 1 ? "" : "one");
      z.file("many.txt", "\n".repeat(80001) + rev);
      await local(name, await z.generateAsync({ type: "nodebuffer" }));
    };
    await side("Left", 1);
    await side("Right", 2);
    await compare();
    await expect(file("Left.iflw")).toContainText("Deleted");
    await expect(file("Right.iflw")).toContainText("Added");
    await by("Comparison view").selectOption("model");
    await expect(panel).toContainText("Order-2");
    await expect(panel).toContainText("Left · Left · 1.0.1");
    await by("Comparison view").selectOption("focused");
    await file("order.xml").click();
    await expect(panel).toContainText("Same focused XML");
    await file("space.xml").click();
    await expect(panel.locator(".iflowDiffViewer-minus")).toHaveCount(1);
    await file("closed.xml").click();
    await expect(panel).toContainText("DTD");
    await file("eol.txt").click();
    await expect(panel).toContainText("Line endings differ");
    await file("empty.txt").click();
    await expect(panel).toContainText("one");
    await file("many.txt").click();
    await expect(panel).toContainText("80,000");
    await by("Search files or text").evaluate((input) => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      input.value = "未完成";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true }));
    });
    await expect(by("Search files or text")).toHaveValue("未完成");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(9);
    await by("Search files or text").evaluate((input) => {
      input.value = "nonexistent";
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    await by("Search files or text").fill("nonexistent");
    await expect(panel).toContainText("No matches");
    await btn("Reset filters").click();
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(9);
  });
  await test("cross-path model stays paired through raw view, search and file filters", async () => {
    const source = (path, rev) => new JSZip().file(path, xml(rev, rev)).file("parameters.prop", "other=" + rev).generateAsync({ type: "nodebuffer" });
    await local("Left", await source("a/Request.iflw", 1));
    await local("Right", await source("b/Response.iflw", 2));
    const before = state.requests.length;
    await compare();
    const pair = modal.locator(".iflowDiffViewer-pair");
    await expect(pair).toHaveAttribute("aria-current", "true");
    await expect(panel).toContainText("Request.iflw ⇄ Response.iflw");
    await expect(panel).toContainText("Order-1");
    await expect(panel).toContainText("Order-2");
    await expect(modal.locator(".iflowDiffViewer-summary")).toContainText("3 changed · 3 files");
    await shot("paired");
    await by("Comparison view").selectOption("model");
    await btn("Show raw files").click();
    await expect(by("Comparison view")).toHaveValue("raw");
    await expect(pair).toHaveAttribute("aria-current", "true");
    await expect(panel).toContainText("Order-1");
    await expect(panel).toContainText("Order-2");
    await by("Search files or text").fill("other=");
    await expect(pair).toHaveCount(0);
    await expect(panel).toContainText("parameters.prop");
    await by("Search files or text").fill("");
    await expect(pair).toHaveAttribute("aria-current", "true");
    await by("File status").selectOption("changes");
    await expect(pair).toHaveAttribute("aria-current", "true");
    await by("Search files or text").fill("a/Request");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(1);
    await expect(pair).toHaveAttribute("aria-current", "true");
    await expect(panel).toContainText("Order-2");
    await by("Search files or text").fill("");
    await by("File status").selectOption("Deleted");
    await expect(pair).toHaveCount(0);
    await expect(panel).toContainText("Order-1");
    await expect(panel).not.toContainText("Order-2");
    await by("File status").selectOption("Added");
    await expect(pair).toHaveCount(0);
    await expect(panel).not.toContainText("Order-1");
    await expect(panel).toContainText("Order-2");
    await by("File status").selectOption("all");
    await file("Request.iflw").click();
    await expect(panel).not.toContainText("Order-2");
    await pair.click();
    await expect(panel).toContainText("Order-2");
    expect(state.requests.length).toBe(before);
  });
  await test("ambiguous model paths keep their original files without guessing a pair", async () => {
    const zip = new JSZip().file("first.iflw", xml(1, 1)).file("second.iflw", xml(2, 2));
    await local("Left", await zip.generateAsync({ type: "nodebuffer" }));
    await compare();
    await expect(modal.locator(".iflowDiffViewer-pair")).toHaveCount(0);
    await expect(by("Comparison view").locator('option[value="model"]')).toHaveCount(0);
    await expect(file("first.iflw")).toContainText("Deleted");
    await expect(file("second.iflw")).toContainText("Deleted");
    await expect(file("Response.iflw")).toContainText("Added");
  });
  for (const mode of ["reorder", "address", "target", "duplicate", "router"]) {
    await test("input configuration order · " + mode, async () => {
      const sample = (right) => {
        const pair = (fn) => (right ? [2, 1] : [1, 2]).map(fn).join("");
        const starts = pair((n) => '<startEvent id="S' + (mode === "duplicate" ? 1 : n) + '" name="Input ' + n + '"/>');
        const links = pair((n) => '<sequenceFlow id="L' + n + '" sourceRef="' + (mode === "router" ? "R" : "S" + n) + '" targetRef="' + (right && mode === "target" && n === 1 ? "R" : "T") + '"/>');
        const inbound = pair((n) => '<messageFlow id="M' + n + '" sourceRef="P' + n + '" targetRef="S' + n + '"><extensionElements>' +
          '<property><key>ComponentType</key><value>ProcessDirect</value></property><property><key>Address</key><value>' +
          (right && mode === "address" && n === 1 ? "edited" : "/in" + n) + '</value></property></extensionElements></messageFlow>');
        const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="Pool">' + starts +
          '<exclusiveGateway id="R"/><callActivity id="T"/>' + links + '</process><collaboration id="C"><participant id="P1"/><participant id="P2"/>' + inbound + '</collaboration></definitions>';
        return new JSZip().file("Inputs.iflw", xml).generateAsync({ type: "nodebuffer" });
      };
      await local("Left", await sample(false));
      await local("Right", await sample(true));
      await compare();
      await expect(file("Inputs.iflw")).toContainText("Modified");
      await expect(panel).not.toContainText("save or layout patterns");
      await by("Comparison view").selectOption("settings");
      await expect(file("Component")).toContainText(["target", "duplicate", "router"].includes(mode) ? "Modified" : "Unchanged");
      await expect(file("Adapter")).toContainText(["address", "duplicate"].includes(mode) ? "Modified" : "Unchanged");
      if (mode === "address") {
        await file("Adapter").click();
        await expect(panel.locator(".iflowDiffViewer-plus").first()).toContainText("edited");
      }
    });
  }
  const timerSample = async (n, mode) => {
    const prop = (key, value) => "<property><key>" + key + "</key><value>" + value + "</value></property>";
    const timer = (id, value) => '<timerEventDefinition name="Alarm" id="TimerEventDefinition_' + id + '"><extensionElements>' +
      prop("scheduleKey", value) + prop("activityType", "Timer") + "</extensionElements></timerEventDefinition>";
    const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL">' +
      (mode === "missing" ? '<startEvent>' : '<startEvent id="Start_1">') + timer(n, mode === "schedule" && n === 2 ? "hourly" : "daily") +
      (mode === "siblings" ? timer(9, "daily") : "") + '</startEvent>' +
      '<startEvent id="' + (mode === "duplicate" ? "Start_1" : "Start_2") + '">' + timer(n + 2, "weekly") + '</startEvent>' +
      (mode === "ref" ? '<association sourceRef="TimerEventDefinition_&#49;"/>' : "") +
      '<sequenceFlow id="SequenceFlow_4"><conditionExpression id="FormalExpression_SequenceFlow_4_179715455992' + n + '">' +
      (mode === "expression" && n === 2 ? "false" : "true") + '</conditionExpression></sequenceFlow></definitions>';
    return new JSZip().file("Timer.iflw", xml).generateAsync({ type: "nodebuffer" });
  };
  for (const mode of ["generated", "schedule", "expression", "ref", "siblings", "missing", "duplicate"]) {
    await test("timer and condition identities · " + mode, async () => {
      const before = state.requests.length;
      await local("Left", await timerSample(1, mode));
      await local("Right", await timerSample(2, mode));
      await compare();
      await expect(file("Timer.iflw")).toContainText("Modified");
      if (mode === "generated") {
        await expect(panel).toContainText("save or layout patterns");
        await by("Comparison view").selectOption("raw");
        for (const n of [1, 2]) await expect(panel).toContainText("TimerEventDefinition_" + n);
      } else await expect(panel).not.toContainText("save or layout patterns");
      await by("Comparison view").selectOption("settings");
      await expect(file("Component")).toContainText(mode === "generated" ? "Unchanged" : "Modified");
      if (mode === "generated") {
        for (const owner of ["Start_1", "Start_2"]) await expect(panel).toContainText("Alarm [" + owner + " / timerEventDefinition]");
        await expect(panel.locator(".iflowDiffViewer-plus,.iflowDiffViewer-minus")).toHaveCount(0);
      } else {
        await expect(panel.locator(".iflowDiffViewer-plus").first()).toContainText(mode === "schedule" ? "hourly" : mode === "expression" ? "false" : "TimerEventDefinition_2");
      }
      expect(state.requests.length).toBe(before);
    });
  }
  if (process.env.DIFF_PUBLIC_SAMPLE)
    await test("published iFlow ZIP, same export with one parameter edit", async () => {
      const original = readFileSync(process.env.DIFF_PUBLIC_SAMPLE);
      const copy = await JSZip.loadAsync(original);
      const fileName = "src/main/resources/parameters.prop";
      copy.file(fileName, (await copy.file(fileName).async("string")) + "\nDiffDemoParam=example\n");
      await local("Left", original);
      await local("Right", await copy.generateAsync({ type: "nodebuffer" }));
      await compare();
      await expect(modal.locator(".iflowDiffViewer-summary")).toContainText("1 changed");
      await by("Comparison view").selectOption("settings");
      for (const name of ["Component", "Adapter", "Content Modifier"]) await expect(file(name)).toContainText("Unchanged");
      await file("Parameter").click();
      await expect(panel).toContainText("DiffDemoParam");
    });
  await test("large file, line paging and late change location", async () => {
    const large = async (v) => new JSZip().file("large.groovy", "line\n".repeat(13000) + v).generateAsync({ type: "nodebuffer" });
    await local("Left", await large("before"));
    await local("Right", await large("after"));
    const start = Date.now();
    await compare();
    await expect(panel).toContainText("after");
    await expect(panel).toContainText("Large file");
    expect(await panel.locator(".iflowDiffViewer-line").count()).toBeLessThanOrEqual(180);
    console.log("13k rows, compare to visible last change (ms)", Date.now() - start);
    await btn("Previous lines").click();
    await expect(panel).not.toContainText("after");
  });
  await test("single insertion before 13k lines preserves suffix alignment", async () => {
    const text = "unchanged\n".repeat(13000);
    for (const side of ["Left", "Right"]) await local(side, await new JSZip().file("large.groovy", (side === "Right" ? "first change\n" : "") + text).generateAsync({ type: "nodebuffer" }));
    await compare();
    await expect(panel.locator(".iflowDiffViewer-plus")).toHaveCount(1);
    await expect(panel.locator(".iflowDiffViewer-minus")).toHaveCount(0);
    await btn("More lines").click();
    await expect(panel.locator(".iflowDiffViewer-plus")).toHaveCount(0);
  });
  await test("close, reopen, ambiguous version labels disabled", async () => {
    await btn("Close").click();
    await expect(modal).toHaveCount(0);
    state.duplicates = true;
    await openHistory();
    await choose();
    await expect(by("Left version").locator("option:disabled")).toHaveCount(2);
    await expect(modal).toContainText("Duplicate version");
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    state.duplicates = false;
  });
  for (const service of ["native", "full"])
    await test("three distinct revisions reuse the current label, records only on " + service, async () => {
      state.reused = true;
      state.meta = service;
      const before = state.requests.length;
      await openHistory();
      await choose();
      await expect(btn("Compare records")).toBeEnabled();
      await expect(btn("Baseline 3.0.0 · Rev 3")).toHaveAttribute("aria-pressed", "true");
      await btn("Baseline 3.0.0 · Rev 2").click();
      await btn("Compare records").click();
      await expect(panel.locator(".iflowDiffViewer-event")).toHaveCount(3);
      await expect(panel.locator(".iflowDiffViewer-event").first()).toContainText("Edit 2");
      await btn("⇄ Swap").click();
      await btn("Compare records").click();
      await expect(panel.locator(".iflowDiffViewer-event").first()).toContainText("Edit 4");
      await btn("Show sources").click();
      await btn("Refresh").click();
      await expect(btn("Compare records")).toBeEnabled();
      await expect(btn("Target 3.0.0 · Rev 2")).toHaveAttribute("aria-pressed", "true");
      await btn("Different iFlows").click();
      await expect(btn("Compare")).toBeDisabled();
      await expect(status).toContainText("Duplicate version label");
      expect(state.requests.slice(before).filter((x) => x.includes("$value") || x.includes("attachment=") || x.includes("/iflows/"))).toHaveLength(0);
      await btn("Close").click();
      state.meta = null;
      state.reused = false;
    });
  for (const service of ["native", "full"])
    await test("a timestamped current save with a reused label is pinned only for current reads on " + service, async () => {
      state.meta = service;
      state.reusedDates = true;
      await openHistory();
      await choose();
      await expect(btn("Compare records")).toBeEnabled();
      await btn("Different iFlows").click();
      await by("Right package").selectOption("0");
      await by("Right iFlow").selectOption("0");
      await expect(by("Right version")).toBeEnabled();
      await expect(by("Left version").locator("option:disabled")).toHaveCount(2);
      const before = state.requests.length;
      if (service === "full") {
        await by("Left version").selectOption("0");
        await expect(btn("Compare")).toBeDisabled();
        await expect(status).toContainText("Duplicate version label");
        await btn("Current models").click();
      }
      await expect(by("Left version")).toHaveValue("0");
      await expect(by("Right version")).toHaveValue("0");
      await compare();
      await expect(status).toContainText(service === "full" ? "Limited to current" : "defaults only");
      const calls = state.requests.slice(before);
      expect(calls.filter((x) => x.includes("REPORT"))).toHaveLength(2);
      expect(calls.filter((x) => x.includes(service === "full" ? "/iflows/" : "attachment=true"))).toHaveLength(2);
      expect(calls.some((x) => x.includes("$value"))).toBe(false);
      state.resaved = true;
      await compare();
      await expect(status).toContainText("Version history changed");
      await expect(panel).toHaveCount(0);
      await btn("Close").click();
      state.meta = null;
      state.resaved = state.reusedDates = false;
    });
  await test("draft excluded and explicitly explained", async () => {
    state.draft = true;
    await openHistory();
    await choose();
    await expect(modal).toContainText("Draft excluded");
    await expect(by("Right version").locator("option")).toHaveCount(2);
    await btn("Current models").click();
    await expect(btn("Compare")).toBeDisabled();
    await expect(modal).toContainText("No unique current");
    await btn("Version history").click();
    await expect(btn("Compare")).toBeEnabled();
    await btn("Close").click();
    state.draft = false;
  });
  await test("blocked catalog reloads independently", async () => {
    state.catalog = 403;
    await openHistory();
    await expect(modal).toContainText("Access denied");
    state.catalog = 0;
    await btn("Reload").first().click();
    await expect(by("Left package")).toBeEnabled();
    await btn("Close").click();
  });
  for (const fail of [401, 403, "empty"]) {
    await test("history " + fail + " fails closed, retries selected flow", async () => {
      state.report = fail === "empty" ? 0 : fail;
      state.empty = fail === "empty";
      await openHistory();
      await by("Left package").selectOption("1");
      await by("Left iFlow").selectOption("0");
      await expect(btn("Reload")).toHaveCount(1);
      await expect(btn("Compare")).toBeDisabled();
      await expect(by("Right version")).toBeDisabled();
      state.report = 0;
      state.empty = false;
      await btn("Reload").first().click();
      await expect(by("Left version")).toBeEnabled();
      await expect(btn("Compare")).toBeEnabled();
      await btn("Close").click();
    });
  }
  await test("subsequent source change cannot show stale results from interrupted catalog reads", async () => {
    await openHistory();
    await btn("Different iFlows").click();
    await by("Left package").selectOption("1");
    await by("Left iFlow").selectOption("0");
    await by("Left source").selectOption("zip");
    await expect(by("Right version")).toBeEnabled();
    await expect(by("Left ZIP")).toBeVisible();
    await expect(btn("Compare")).toBeDisabled();
    await by("Left source").selectOption("tenant");
    await expect(btn("Compare")).toBeEnabled();
    await btn("Close").click();
  });
  await test("service catalogs without design entity stay on history records, never request files", async () => {
    state.meta = "limited";
    const before = state.requests.length;
    await openHistory();
    await btn("Left find").click();
    await by("Left search").fill("Sales");
    await by("Left search").press("Enter");
    await expect(by("Left iFlow")).toBeEnabled();
    await by("Left search").fill("Orders");
    await by("Left search").press("Enter");
    await expect(btn("Compare records")).toBeEnabled();
    await btn("Previous pair").click();
    await expect(btn("Baseline 1.0.12")).toHaveAttribute("aria-pressed", "true");
    await expect(btn("Target 1.0.1")).toHaveAttribute("aria-pressed", "true");
    await shot("history");
    await btn("Compare records").click();
    await expect(status).toContainText("Code and configuration were not compared");
    await expect(panel).toContainText("Initial order mapping");
    await expect(panel).toContainText("Set the region header");
    await btn("Show sources").click();
    await btn("Target 1.0.2").click();
    await btn("Compare records").click();
    await expect(panel.locator(".iflowDiffViewer-event")).toHaveCount(3);
    await expect(panel.locator(".iflowDiffViewer-event").first()).toContainText("1.0.12");
    await shot("records");
    await by("Search version records").fill("region");
    await expect(panel.locator(".iflowDiffViewer-event")).toHaveCount(1);
    await btn("⇄ Swap").click();
    await btn("Compare records").click();
    await expect(panel.locator(".iflowDiffViewer-event").first()).toContainText("1.0.2");
    expect(state.requests.slice(before).filter((x) => x.includes("$value") || x.includes("/iflows/") || x.includes("attachment=true"))).toHaveLength(0);
    await btn("Close").click();
    state.meta = null;
  });
  await test("500 revisions reuse visible rows, search a distant revision, refresh retains both version IDs", async () => {
    state.historySize = 500;
    await openHistory();
    await choose();
    await expect(btn("Baseline 2.0.498")).toHaveAttribute("aria-pressed", "true");
    await expect(modal.locator(".iflowDiffViewer-detail").first()).toContainText(/2026-1[01]-\d\d \d\d:\d\d:\d\d/);
    await modal.locator(".iflowDiffViewer-entries").evaluate((el) => {
      el.firstElementChild.dataset.original = "1";
    });
    const start = Date.now();
    await btn("Previous pair").click();
    await expect(btn("Target 2.0.498")).toHaveAttribute("aria-pressed", "true");
    console.log("500 rows, select previous pair (ms)", Date.now() - start);
    await expect(modal.locator(".iflowDiffViewer-legend")).toHaveAttribute("data-original", "1");
    const query = by("Find version, author or comment");
    await query.fill("Change 357");
    await btn("Baseline 2.0.357").click();
    await query.fill("");
    state.historySize = 501;
    await btn("Refresh").click();
    await expect(btn("Compare")).toBeEnabled();
    await expect(modal.locator(".iflowDiffViewer-detail").first()).toContainText("2.0.357");
    await expect(modal.locator(".iflowDiffViewer-pick")).toHaveCount(100);
    await btn("Older versions").click();
    await btn("Older versions").click();
    await expect(btn("Baseline 2.0.357")).toHaveAttribute("aria-pressed", "true");
    await btn("Newer versions").click();
    await btn("Newer versions").click();
    await expect(btn("Target 2.0.498")).toHaveAttribute("aria-pressed", "true");
    await btn("Latest two").click();
    await expect(btn("Target 2.0.500")).toHaveAttribute("aria-pressed", "true");
    await btn("Close").click();
    state.historySize = 0;
  });
  await test("one saved revision cannot be compared with itself in history", async () => {
    state.historySize = 1;
    await openHistory();
    await choose();
    await expect(status).toContainText("fewer than two");
    await expect(btn("Compare")).toBeDisabled();
    await btn("Close").click();
    state.historySize = 0;
  });
  await test("starting with current models then switching to CPI history resolves capability", async () => {
    await openHistory();
    await btn("Current models").click();
    await by("Left package").selectOption("1");
    await by("Left iFlow").selectOption("0");
    await expect(btn("Compare")).toBeEnabled();
    await btn("Version history").click();
    await expect(btn("Compare")).toBeEnabled();
    await expect(btn("Baseline 2.0.0")).toHaveAttribute("aria-pressed", "true");
    await btn("Close").click();
  });
  await test("changed timestamp under the same revision requires new selection on refresh", async () => {
    await openHistory();
    await choose();
    state.resaved = true;
    await btn("Refresh").click();
    await expect(status).toContainText("Select a new baseline");
    await expect(btn("Compare")).toBeDisabled();
    await btn("Baseline 2.0.0").click();
    await expect(btn("Compare")).toBeEnabled();
    await btn("Close").click();
    state.resaved = false;
  });
  await test("wide history range bounds initial rendering and searches all records", async () => {
    state.meta = "native";
    state.historySize = 500;
    await openHistory();
    await choose();
    await by("Find version, author or comment").fill("Change 101");
    await btn("Baseline 2.0.101").click();
    await btn("Compare records").click();
    const events = panel.locator(".iflowDiffViewer-event");
    await expect(events).toHaveCount(50);
    await panel.getByRole("button", { name: /Show more/ }).click();
    await expect(events).toHaveCount(100);
    await by("Search version records").fill("Change 499");
    await expect(events).toHaveCount(1);
    await expect(events).toContainText("Target");
    await btn("Close").click();
    state.meta = null;
    state.historySize = 0;
  });
  await test("reused target label with a different technical revision requires explicit reselection", async () => {
    await openHistory();
    await choose();
    state.changed = true;
    await btn("Refresh").click();
    await expect(status).toContainText("Select a new target");
    await expect(btn("Compare")).toBeDisabled();
    await btn("Target 3.0.0").click();
    await compare();
    await expect(status).toContainText("Compared by path");
    state.changed = false;
    await btn("Close").click();
  });
  for (const badRevision of [{ technicalVersion: [3] }, { state: ["versioned"] }, { semanticVersion: "2.0.0 " }]) {
    await test("reject malformed history before selecting files · " + Object.keys(badRevision)[0], async () => {
      const before = state.requests.length;
      state.badRevision = badRevision;
      await openHistory();
      await by("Left package").selectOption("1");
      await by("Left iFlow").selectOption("0");
      await expect(modal).toContainText("Invalid version history");
      await expect(btn("Compare")).toBeDisabled();
      expect(state.requests.slice(before).some((x) => x.includes("$value"))).toBe(false);
      state.badRevision = null;
      await btn("Close").click();
    });
  }
  await test("duplicate technical revisions fail closed and reload recovers", async () => {
    state.conflict = true;
    await openHistory();
    await by("Left package").selectOption("1");
    await by("Left iFlow").selectOption("0");
    await expect(modal).toContainText("Duplicate technical revisions");
    await expect(btn("Compare")).toBeDisabled();
    state.conflict = false;
    await btn("Reload").click();
    await expect(btn("Compare")).toBeEnabled();
    await btn("Close").click();
  });
  await test("a late REPORT from another package cannot change the selected flow", async () => {
    state.delayReport = true;
    await openHistory();
    await by("Left package").selectOption("1");
    await by("Left iFlow").selectOption("0");
    await by("Left package").selectOption("0");
    await by("Left iFlow").selectOption("0");
    await expect(btn("Compare")).toBeEnabled();
    await page.waitForTimeout(450);
    const before = state.requests.length;
    await compare();
    expect(state.requests.slice(before).filter((x) => x.includes("Id='Billing'"))).toHaveLength(2);
    await expect(panel).toContainText("Billing");
    state.delayReport = false;
    await btn("Close").click();
  });
  await test("switch from two different current flows to one CPI history without stale target", async () => {
    await openHistory();
    await choose();
    await btn("Current models").click();
    await by("Right package").selectOption("0");
    await by("Right iFlow").selectOption("0");
    await expect(btn("Compare")).toBeEnabled();
    await btn("Version history").click();
    const before = state.requests.length;
    await compare();
    expect(state.requests.slice(before).filter((x) => x.includes("Id='Orders'"))).toHaveLength(2);
    await expect(panel).not.toContainText("Billing");
    await btn("Close").click();
  });
  await test("download failure offers explicit records review without silently replacing the diff", async () => {
    state.fault = 403;
    await openHistory();
    await choose();
    await compare();
    await expect(status).toContainText("Access denied");
    await expect(panel).toHaveCount(0);
    const before = state.requests.length;
    await btn("Review records").click();
    await expect(panel).toContainText("Version records only");
    expect(state.requests).toHaveLength(before);
    state.fault = 0;
    await compare();
    await expect(status).toContainText("Compared by path");
    await btn("Close").click();
  });
  await test("documented current-only service can advertise designs without supporting older downloads", async () => {
    state.fault = "currentOnly";
    await openHistory();
    await choose();
    await expect(btn("Compare")).toBeEnabled();
    await expect(modal).toContainText("SAP normally exports the current version");
    const before = state.requests.length;
    await compare();
    await expect(status).toContainText("2.0.0 · Historical design unavailable (HTTP 404)");
    await expect(panel).toHaveCount(0);
    await btn("Review records").click();
    await expect(status).toContainText("Code and configuration were not compared");
    expect(state.requests.slice(before).some((x) => x.includes("REPORT") || x.includes("attachment=true") || x.includes("Version='active'"))).toBe(false);
    await btn("Close").click();
    state.fault = 0;
  });
  for (const change of ["changed", "duplicates", "resaved"])
    await test("matching ZIP labels rejected when history changes after selection: " + change, async () => {
      await openHistory();
      await choose();
      state.afterDownload = change;
      const before = state.requests.length;
      await compare();
      await expect(status).toContainText("Version history changed");
      await expect(panel).toHaveCount(0);
      const calls = state.requests.slice(before);
      expect(calls.filter((x) => x.includes("$value"))).toHaveLength(2);
      expect(calls.filter((x) => x.includes("REPORT"))).toHaveLength(1);
      state.afterDownload = null;
      state[change] = false;
      await btn("Refresh").click();
      await expect(btn("Compare")).toBeEnabled();
      await compare();
      await expect(status).toContainText("Compared by path");
      await btn("Close").click();
    });
  await test("final REPORT denied cannot show already downloaded files", async () => {
    await openHistory();
    await choose();
    state.report = 403;
    await compare();
    await expect(status).toContainText("Access denied");
    await expect(panel).toHaveCount(0);
    state.report = 0;
    await btn("Close").click();
  });
  await test("cancelling a comparison during final REPORT suppresses late results", async () => {
    await openHistory();
    await choose();
    state.delayReport = true;
    const before = state.requests.length;
    await btn("Compare").click();
    await expect.poll(() => state.requests.slice(before).filter((x) => x.includes("REPORT")).length).toBe(1);
    await btn("Cancel").click();
    await expect(status).toContainText("cancelled");
    state.delayReport = false;
    await expect(panel).toHaveCount(0);
    await btn("Close").click();
  });
  await test("unknown directory still allows a verified full saved-version comparison", async () => {
    state.meta = "unknown";
    await openHistory();
    await choose();
    await compare();
    await expect(status).toContainText("Compared by path");
    await btn("Close").click();
    state.meta = null;
  });
  await test("shell OData service announces designs, exact two previous versions without manual exports", async () => {
    state.meta = "shell";
    const before = state.requests.length;
    await openHistory();
    await choose();
    await btn("Previous pair").click();
    await expect(btn("Compare")).toBeEnabled();
    await compare();
    await expect(status).toContainText("Compared by path");
    const reads = state.requests.slice(before);
    expect(reads.filter((x) => x.endsWith("/api/v1/"))).toEqual(["GET /api/v1/", "GET /odata/api/v1/"]);
    expect(reads.filter((x) => x.includes("$value")).sort()).toEqual([1, 2].map((v) => "GET /odata/api/v1/IntegrationDesigntimeArtifacts(Id='Orders',Version='" + v + ".0.0')/$value"));
    await file("Orders.groovy").click();
    await expect(panel.locator(".iflowDiffViewer-plus .iflowDiffViewer-edit").first()).toHaveText("CN");
    await btn("Close").click();
    state.meta = null;
  });
  await test("all six ordered pairs of existing versions resolve the selected file identities", async () => {
    await openHistory();
    await choose();
    for (const a of [1, 2, 3])
      for (const b of [1, 2, 3]) {
        if (a === b) continue;
        await btn("Baseline " + a + ".0.0").click();
        await btn("Target " + b + ".0.0").click();
        const before = state.requests.length;
        await compare();
        await expect(status).toContainText("Compared by path");
        await file("Orders.groovy").click();
        await expect(panel).toContainText("Left · Orders · " + a + ".0.0");
        await expect(panel).toContainText("Right · Orders · " + b + ".0.0");
        const reads = state.requests.slice(before);
        expect(reads).toHaveLength(4);
        expect(reads.slice(0, 2).every((x) => x.startsWith("GET /api/v1/IntegrationDesigntimeArtifacts("))).toBe(true);
        expect(reads.filter((r) => r.includes("REPORT"))).toHaveLength(1);
        await btn("Show sources").click();
      }
    await btn("Close").click();
  });
  for (const [fault, reason] of [
    ["alwaysCurrent", "different version"],
    ["ambiguous", "Ambiguous SAP"],
    ["incomplete", "missing the iFlow model"],
  ]) {
    await test("HTTP 200 cannot prove historical content: " + fault, async () => {
      state.fault = fault;
      await openHistory();
      await choose();
      await compare();
      await expect(status).toContainText(reason);
      await expect(panel).toHaveCount(0);
      await expect(btn("Review records")).toBeVisible();
      state.fault = 0;
      await btn("Close").click();
    });
  }
  for (const fault of [401, 403, 429]) {
    await test("service discovery " + fault + " stops before alternate routes or design reads", async () => {
      state.discoveryFault = fault;
      const before = state.requests.length;
      await openHistory();
      await choose();
      await expect(btn("Review records")).toBeVisible();
      await expect(btn("Compare")).toBeDisabled();
      await expect(status).toContainText("File access unknown");
      await expect(modal).toContainText("HTTP " + fault);
      if (fault === 403) await shot("directory-error");
      if (fault === 429) await shot("failure");
      await btn("Review records").click();
      await expect(status).toContainText("File access unknown");
      await expect(btn("Compare")).toBeDisabled();
      await expect(panel).toContainText("Version records only");
      expect(state.requests.slice(before).filter((x) => x.includes("odata/api/") || x.includes("$value") || x.includes("attachment="))).toHaveLength(0);
      await btn("Close").click();
      state.discoveryFault = 0;
    });
  }
  await test("native workspace design download uses EXCL_CONF and separate entity IDs only for current files", async () => {
    state.meta = "native";
    await openHistory();
    await choose();
    await expect(btn("Compare records")).toBeEnabled();
    await btn("Different iFlows").click();
    await by("Right package").selectOption("0");
    await by("Right iFlow").selectOption("0");
    await expect(btn("Compare")).toBeEnabled();
    const before = state.requests.length;
    await compare();
    const calls = state.requests.slice(before);
    expect(calls.filter((x) => x.includes("REPORT"))).toHaveLength(2);
    expect(calls.filter((x) => x.endsWith("/user"))).toHaveLength(1);
    expect(calls.filter((x) => x.includes("attachment=true")).sort()).toEqual([
      "GET /api/1.0/workspace/pkg1/artifacts/id-Orders/entities/entity-Orders?attachment=true&downloadOption=EXCL_CONF",
      "GET /api/1.0/workspace/pkg2/artifacts/id-Billing/entities/entity-Billing?attachment=true&downloadOption=EXCL_CONF",
    ]);
    await expect(status).toContainText("defaults only");
    await expect(file("Orders.groovy")).toBeVisible();
    state.changed = true;
    await compare();
    await expect(status).toContainText("Version history changed");
    await expect(panel).toHaveCount(0);
    state.changed = false;
    await by("Left version").selectOption("1");
    await expect(btn("Compare")).toBeDisabled();
    await by("Left version").selectOption("0");
    for (const [fault, reason] of [
      [403, "Access denied"],
      ["drift", "different version"],
    ]) {
      state.nativeFault = fault;
      await compare();
      await expect(status).toContainText(reason);
      await expect(panel).toHaveCount(0);
    }
    state.nativeFault = 0;
    await btn("Close").click();
    state.meta = null;
  });
  await test("late directory selects current defaults but preserves explicit version choices", async () => {
    state.meta = "native";
    state.delayCatalog = true;
    for (const manual of [false, true]) {
      await openHistory();
      await choose();
      await btn("Different iFlows").click();
      if (manual) await by("Left version").selectOption("2");
      await expect(status).toContainText(manual ? "current saved design" : "parameter defaults");
      await expect(by("Left version")).toHaveValue(manual ? "2" : "0");
      await btn("Close").click();
    }
    state.meta = null;
    state.delayCatalog = false;
  });
  await test("Atom service document supplies collection names only", async () => {
    state.meta = "atom";
    await openHistory();
    await choose();
    await compare();
    await expect(status).toContainText("Compared by path");
    await btn("Close").click();
    state.meta = null;
  });
  await test("invalid directory never triggers design download", async () => {
    state.meta = "invalid";
    const before = state.requests.length;
    await openHistory();
    await choose();
    await expect(btn("Review records")).toBeVisible();
    await expect(btn("Compare")).toBeDisabled();
    await expect(modal).toContainText("Unrecognized SAP service directory");
    await btn("Review records").click();
    expect(state.requests.slice(before).filter((x) => x.includes("$value") || x.includes("attachment="))).toHaveLength(0);
    await btn("Close").click();
    state.meta = null;
  });
  await test("failed directory discovery can recover on refresh with the same historical pair", async () => {
    state.discoveryFault = 503;
    const before = state.requests.length;
    await openHistory();
    await choose();
    await btn("Previous pair").click();
    await expect(status).toContainText("File access unknown");
    await expect(btn("Compare")).toBeDisabled();
    await expect(btn("Compare records")).toHaveCount(0);
    expect(state.requests.slice(before).filter((x) => x.includes("$value") || x.includes("attachment="))).toHaveLength(0);
    state.discoveryFault = 0;
    await btn("Refresh").click();
    await expect(btn("Compare")).toBeEnabled();
    await expect(btn("Review records")).toBeHidden();
    await expect(btn("Baseline 1.0.0")).toHaveAttribute("aria-pressed", "true");
    await expect(btn("Target 2.0.0")).toHaveAttribute("aria-pressed", "true");
    await compare();
    await expect(status).toContainText("Compared by path");
    await btn("Close").click();
  });
  await test("unknown revision state cannot become a saved current version", async () => {
    state.unknown = true;
    await openHistory();
    await choose();
    await expect(btn("Target 3.0.0")).toHaveCount(0);
    await expect(btn("Target 2.0.0")).toHaveAttribute("aria-pressed", "true");
    await btn("Current models").click();
    await expect(btn("Compare")).toBeDisabled();
    await btn("Close").click();
    state.unknown = false;
  });
  await test("stale workspace catalog never selects a live export for a past revision", async () => {
    state.meta = "native";
    state.stale = true;
    await openHistory();
    await choose();
    await expect(btn("Compare records")).toBeEnabled();
    await btn("Different iFlows").click();
    await expect(btn("Compare")).toBeDisabled();
    await expect(status).toContainText("current saved design");
    await btn("Close").click();
    state.meta = null;
    state.stale = false;
  });
  await test("malformed history response clears stale revisions and recovers", async () => {
    await openHistory();
    await choose();
    state.invalidJson = true;
    await btn("Refresh").click();
    await expect(modal).toContainText("Invalid JSON");
    await expect(btn("Compare")).toBeDisabled();
    await expect(modal.locator(".iflowDiffViewer-pick")).toHaveCount(0);
    state.invalidJson = false;
    await btn("Reload").click();
    await expect(btn("Compare")).toBeEnabled();
    await btn("Close").click();
  });
  // Navigation and the real extension's synchronized settings consume the
  // Chromium per-minute write budget. Start lifecycle checks in a fresh window.
  if (!ff) {
    const remaining = profileStarted + 62000 - Date.now();
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  }
  await test("editor context selects the active CPI package and iFlow without manual setup", async () => {
    state.deploy = "same";
    await page.goto(origin + editor);
    await expect(open).toBeVisible({ timeout: 15000 });
    expect(await inspectDeployment(page, "simulation")).toMatchObject({ sameLabel: true, source: 10, review: 2 });
    await open.click();
    await expect(status).toContainText("STARTED");
    await btn("Show sources").click();
    state.deploy = null;
    await btn("Version history").click();
    await expect(btn("Compare")).toBeEnabled();
    await expect(by("Left package")).toHaveValue("1");
    await expect(by("Left iFlow")).toHaveValue("0");
    await expect(btn("Baseline 2.0.0")).toHaveAttribute("aria-pressed", "true");
    await expect(btn("Target 3.0.0")).toHaveAttribute("aria-pressed", "true");
    await btn("Close").click();
  });
  // Exercise the shared acceptance path with valid editor exports. Keep the
  // deliberately malformed XML in the dedicated Overview parser scenarios.
  const originalOrders = remote.get("Orders");
  remote.set("Orders", await Promise.all([1, 2, 3].map((v) => bundle(v, "Orders", false))));
  for (const outcome of ["files", "records", "rejected", "discovery"]) {
    await test("shared installed-editor workflow validates two older revisions · " + outcome, async () => {
      state.meta = outcome === "records" ? "native" : null;
      state.discoveryFault = outcome === "discovery" ? 503 : 0;
      state.fault = outcome === "rejected" ? "alwaysCurrent" : 0;
      const before = state.requests.length;
      const summary = await inspectHistory(page);
      expect(summary.outcome).toBe(outcome);
      const reads = state.requests.slice(before);
      expect(reads.filter((x) => x.includes("$value"))).toHaveLength(["records", "discovery"].includes(outcome) ? 0 : 2);
      state.discoveryFault = 0;
      expect(reads.some((x) => x.includes("attachment=true") || x.includes("Version='3.0.0'"))).toBe(false);
      await expect(modal).toHaveCount(0);
      state.meta = null;
      state.fault = 0;
    });
  }
  remote.set("Orders", originalOrders);
  await page.goto(origin + overview);
  await expect(open).toBeVisible({ timeout: 15000 });
  if (!ff)
    await test("removing activation closes pending history and starts clean after reopening", async () => {
      const settings = await context.newPage();
      try {
        await settings.goto("chrome-extension://" + id + "/popup/popup.html");
        state.delayReport = true;
        await openHistory();
        await by("Left package").selectOption("1");
        const before = state.requests.length;
        await by("Left iFlow").selectOption("0");
        await expect.poll(() => state.requests.slice(before).some((x) => x.startsWith("PUT"))).toBe(true);
        await settings.evaluate(() => chrome.storage.sync.remove("iflowDiffViewer---isActive"));
        await expect(modal).toHaveCount(0);
        await settings.evaluate(() => chrome.storage.sync.set({ "iflowDiffViewer---isActive": true }));
        expect(state.requests.slice(before).some((x) => x.includes("$value"))).toBe(false);
      } finally {
        state.delayReport = false;
        await settings.close();
      }
      await expect(open).toBeVisible({ timeout: 15000 });
    });
  if (!ff)
    await test("disabling plugin while open closes viewer and clears results", async () => {
      await page.reload();
      await expect(open).toBeVisible({ timeout: 15000 });
      await openHistory();
      await expect(panel).toHaveCount(0);
      await choose();
      await compare();
      await expect(panel).toBeVisible();
      const settings = await context.newPage();
      try {
        await settings.goto("chrome-extension://" + id + "/popup/popup.html");
        await settings.evaluate(() => chrome.storage.sync.set({ "iflowDiffViewer---isActive": false }));
        await expect(modal).toHaveCount(0);
      } finally {
        await settings.close();
      }
      await page.reload();
      await page.locator("#__more_plugins").waitFor({ timeout: 15000 });
      await expect(open).toHaveCount(0);
    });
  if (ff) console.log("Firefox baseline diagnostics", baseline.size, "expected malformed XML messages", expectedXmlErrors);
  console.log(channel, passed, "checks passed. No unexpected requests, errors or extra tabs.");
} catch (error) {
  await shot("unexpected-failure");
  console.log("Unexpected", state.unexpected, "errors", state.errors, "status", await status.textContent({ timeout: 400 }).catch(() => "closed"));
  throw error;
} finally {
  if (ff) await ff.close();
  else await context.close();
}
