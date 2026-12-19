// Synthetic, deliberately sharing the same version label across different payloads.
import JSZip from "../../lib/jszip/jszip.min.js";
const command = "/Operations/com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentsListCommand";
const base = "/api/1.0/workspace/pkg1/artifacts/id-Orders/entities/id-Orders";
const R = "src/main/resources/";
async function fixture(runtime, mode, repeat = false) {
  const zip = new JSZip();
  const value = runtime || mode === "configureOnly" || mode === "nbsp" || mode === "mixed" || mode === "layout" || mode === "missingCoordinate" || mode === "extensionBounds" || mode === "referenced" || mode === "override" ? "A" : "B";
  const ver = runtime && mode === "version" ? "2.0.0" : "3.0.0";
  zip.file("META-INF/MANIFEST.MF", "Bundle-SymbolicName: " + (runtime && mode === "foreign" ? "Other" : "Orders") + "\r\nBundle-Version: " + ver + "\r\n");
  const prop = (key, v) => "<property><key>" + key + "</key><value>" + v + "</value></property>";
  const bounds = mode === "missingCoordinate" && !runtime ? '<Bounds xmlns="http://www.omg.org/spec/DD/20100524/DC"/>' : '<Bounds xmlns="http://www.omg.org/spec/DD/20100524/DC" x="' + (runtime ? 1 : 2) + '"/>';
  const shapes = ['<BPMNShape id="shape1">' + bounds + '</BPMNShape>', '<BPMNShape id="shape2"/>'];
  if (mode === "layout" || mode === "extensionBounds") {
    const point = '<di:waypoint x="10" y="20" xsi:type="dc:Point"/>';
    shapes.push('<BPMNEdge id="edge" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' + point.repeat(runtime ? 2 : 4) + '</BPMNEdge>');
  }
  const plane = '<BPMNPlane xmlns="http://www.omg.org/spec/BPMN/20100524/DI">' + (runtime ? shapes : shapes.reverse()).join("") + "</BPMNPlane>";
  const model =
    '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><messageFlow id="Receiver"><extensionElements>' +
    prop("ComponentType", "HTTPS") +
    prop("address", "local-" + value) +
    '</extensionElements></messageFlow><callActivity id="Modifier"><extensionElements>' +
    prop("activityType", "ContentModifier") +
    prop("body", value) +
    '</extensionElements></callActivity><task id="Step' +
    value +
    '"/><startEvent id="StartEvent_1"><timerEventDefinition id="TimerEventDefinition_' +
    (runtime ? 1 : 2) +
    '"><extensionElements>' + prop("scheduleKey", "daily") + '</extensionElements></timerEventDefinition></startEvent>' +
    (mode === "extensionBounds" ? "<extensionElements>" + bounds + "</extensionElements>" : "") +
    '<sequenceFlow id="SequenceFlow_11"><conditionExpression id="FormalExpression_SequenceFlow_11_' +
    (runtime ? "1797154559924" : "1797156347029") +
    '">true</conditionExpression></sequenceFlow>' +
    (mode === "referenced" ? '<association sourceRef="TimerEventDefinition_1"/>' : "") +
    (mode === "nbsp" && !runtime ? "&#160;" : "") +
    (mode === "mixed" ? "<extensionElements><![CDATA[text]]>" + (runtime ? " " : "  ") + "<tag/></extensionElements>" : "") +
    plane +
    "</definitions>";
  zip.file(R + "scenarioflows/integrationflow/PreviousName.iflw", model);
  if (mode === "ambiguous" && runtime) zip.file(R + "other.iflw", model);
  zip.file(R + "script/Step.groovy", "return '" + value + "'");
  zip.file(R + "script/" + value + ".groovy", "// " + value);
  zip.file(R + "script/Logic.js", "const mark='" + value + "'");
  for (const ext of ["mmap", "xsl", "xsd", "edmx", "xml"]) zip.file(R + "mapping/Map." + ext, "<map>" + value + "</map>");
  const header = runtime ? "#Sun Dec 13 08:26:26 UTC 2026\n" : "#\n#Sun Dec 13 08:26:" + (repeat ? "28" : "27") + " UTC 2026\n";
  zip.file(R + "parameters.prop", (mode === "draftInvalidDate" ? header.replace(" Dec ", " Bad ") : header) + "Region=" + (repeat && mode === "draftChanged" ? "C" : mode === "override" && !runtime ? "B" : value) + "\n");
  if (!runtime && mode.startsWith("draft")) {
    const stamp = "#Sun Dec 13 08:26:" + (repeat ? "28" : "27") + " UTC 2026";
    const comment = repeat && mode === "draftComment" ? "#Other export" : "#Design export";
    zip.file("metainfo.prop", comment + "\n" + stamp + "\nID=" + (repeat && mode === "draftMeta" ? "Other" : "Orders"));
  }
  if (runtime) {
    zip.file("script/Step.groovy", "return 'A'");
    zip.file("OSGI-INF/blueprint/beans.xml", "<blueprint/>");
    if (mode === "layout") zip.file("mapping/Map.jar", new Uint8Array([80, 75, 3, 4, 0, 255]));
    if (mode === "ambiguousMapping") {
      zip.file("mapping/Map.jar", "unrecognized content");
      zip.file("mapping/Orphan.jar", new Uint8Array([80, 75, 3, 4, 0, 255]));
    }
    if (mode === "override") zip.file(R + "externalconfig.prop", header + "Region=A\n");
    else if (mode !== "layout" && mode !== "configureOnly") zip.file("unknown.bin", new Uint8Array([0, 2, 4]));
  } else zip.file(".project", "workspace");
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
export async function serveDeployment(route, url, state) {
  const mode = state.deploy,
    p = url.pathname;
  const xml = async (body) => {
    await route.fulfill({ contentType: "application/xml", body });
    return true;
  };
  if (p === command && !url.search) {
    const root = "com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentsListResponse";
    const row =
      '<artifactInformations><type>INTEGRATION_FLOW</type><nodeType>IFLMAP</nodeType><runtimeLocationId>cloudintegration</runtimeLocationId><symbolicName>Orders</symbolicName><tags name="artifact.package.id" value="' +
      (mode === "package" ? "ERP" : "Sales") +
      '"/><deployState>' + (mode === "removing" ? "DELETED" : "DEPLOYED") + '</deployState><semanticState>' +
      (mode === "removing" ? "STOPPING" : mode === "starting" ? "STARTING" : mode === "stopped" ? "STOPPED" : "STARTED") +
      "</semanticState><id>runtime</id><tenantId>scope</tenantId><deployedOn>" +
      (state.redeployed ? 2000 : 1000) +
      "</deployedOn><version>" +
      (mode === "version" ? "2.0.0" : "3.0.0") +
      "</version></artifactInformations>";
    if (mode === "conflictingPackages") return xml("<" + root + ">" + row + row.replace('value="Sales"', 'value="Other"') + "</" + root + ">");
    return xml("<" + root + ">" + (!mode || mode === "none" ? "" : mode === "duplicate" ? row + row : row) + "</" + root + ">");
  }
  if (!mode) return false;
  if (p === base && url.search === "?attachment=true&downloadOption=EXCL_CONF") {
    await route.fulfill({ body: await fixture(false, mode, state.readDesign === true), contentType: "application/zip" });
    state.readDesign = true;
    return true;
  }
  if (p === "/Operations/com.sap.it.nm.commands.deploy.DownloadContentCommand" && url.search === "?artifactIds=runtime&tenantId=scope") {
    if (mode === "denied") {
      await route.fulfill({ status: 403 });
      return true;
    }
    if (mode === "resave") state.savedAgain = true;
    if (mode === "redeploy") state.redeployed = true;
    if (mode === "html") {
      await route.fulfill({ body: "<html/>", contentType: "text/html" });
      return true;
    }
    if (mode === "doctype") return xml("<!DOCTYPE invalid><doc/>");
    if (mode === "multiple") return xml("<doc><artifacts/><artifacts/></doc>");
    const data = (await fixture(true, mode)).toString("base64");
    const content = "<content>" + data + "</content>";
    const envelope = (body) => xml("<doc><artifacts>" + body + "</artifacts></doc>");
    if (mode === "flat") return envelope(data);
    if (mode === "duplicateContent") return envelope(content + content);
    if (mode === "mixedContent") return envelope(data + "<content/>");
    if (mode === "nestedContent") return envelope("<content><other>" + data + "</other></content>");
    if (mode === "metadataOnly") return envelope("<tags>" + data + "</tags>");
    if (mode === "otherPayload") return envelope(content + "<other/>");
    return envelope("  " + content + '<tags name="artifact.package.id" value="Sales"/><tags name="sample" value="local"/>  ');
  }
  const runtime = p + url.search === "/api/1.0/iflows/runtime?runtimeLocationId=&artifactType=INTEGRATION_FLOW&isIFlowLeadArtifact=";
  if (runtime || p + url.search === base + "/iflows/Orders?action=iPkgConfigure&isConfigureRead=true&type=Flow&filterByRuntimeProfileType=") {
    if (mode === "missing" && runtime) {
      await route.fulfill({ status: 403 });
      return true;
    }
    const m = {
      bpmnModel: {},
      propertyViewModel: { manifestContent: { "Bundle-SymbolicName": mode === "model" ? "Wrong" : "Orders", "Bundle-Version": runtime && mode === "version" ? "2.0.0" : "3.0.0" } },
      listOfExternalizedPropertiesModel: [
        { propertyObj: { key: "Region", defaultValue: mode === "layout" ? "A" : "B", value: runtime || mode === "nbsp" || mode === "mixed" || mode === "layout" || mode === "missingCoordinate" || mode === "extensionBounds" || mode === "referenced" || mode === "override" ? "A" : "C" } },
        { propertyObj: { key: "Connection", dataType: runtime ? "Password" : "String", value: "should-never-render-type" } },
        ...(mode === "same" ? [{ propertyObj: { key: "db_pwd", value: "should-never-render-password" } }] : []),
        { propertyObj: { key: "Secret", value: "should-never-render" } },
      ],
    };
    if (mode === "configureOnly") {
      m.listOfExternalizedPropertiesModel[0].propertyObj.defaultValue = "A";
      m.listOfExternalizedPropertiesModel.push(
        { propertyObj: { key: "AOverride", defaultValue: "default", value: "same" } },
        { propertyObj: { key: "ATable", value: "ignored" }, isTable: true },
        { propertyObj: { key: "Empty", defaultValue: "", value: runtime ? "" : " " } },
        { propertyObj: { key: runtime ? "Old" : "New", value: "present" } }
      );
    }
    if (!runtime && ++state.configureReads > 1) {
      if (mode === "configureSaved") m.listOfExternalizedPropertiesModel[0].propertyObj.value = "saved later";
      if (mode === "configureLost") {
        await route.fulfill({ status: 403 });
        return true;
      }
    }
    if (mode === "manyParameters") {
      for (let i = 0; i < 500; i++) m.listOfExternalizedPropertiesModel.push({ propertyObj: { key: "A" + i, defaultValue: "A", value: "A" } });
    }
    await route.fulfill({ json: runtime ? m : { iFlowModelTO: m } });
    return true;
  }
  return false;
}
export async function checkDeployment({ test, by, btn, status, file, modal, state, shot, expect }) {
  const primary = modal.locator(".iflowDiffViewer-primary");
  const summary = modal.locator(".iflowDiffViewer-summary");
  const recheck = async (mode) => {
    state.deploy = mode;
    state.configureReads = 0;
    state.readDesign = state.savedAgain = state.redeployed = false;
    await primary.click();
    await expect(primary).toBeEnabled();
  };
  await test("default deployment · same labels, real bytes, GET only", async () => {
    state.deploy = "same";
    await expect(btn("Deployment Diff")).toHaveAttribute("aria-pressed", "true");
    const find = by("Find package or iFlow").filter({ visible: true });
    await find.fill("no such package");
    await find.press("Escape");
    await expect(find).toHaveValue("");
    await by("Deployment package").selectOption("1");
    const start = Date.now();
    await by("Deployment iFlow").selectOption("0");
    await expect(status).toContainText("Deployed · 3.0.0 → Saved design · 3.0.0");
    console.log("Simulated deployment select-to-result ms", Date.now() - start);
    await expect(summary).toContainText("10 source changes · 2 to review");
    await expect(file("B.groovy")).toContainText("Added");
    await expect(file("A.groovy")).toContainText("Deleted");
    for (const ext of ["mmap", "xsl", "xsd", "edmx", "xml"]) await expect(file("Map." + ext)).toContainText("Modified");
    await by("Change category").selectOption("Source");
    await file("Step.groovy").click();
    await expect(modal.locator(".iflowDiffViewer-minus code")).toContainText("return 'A'");
    await expect(modal.locator(".iflowDiffViewer-plus code")).toContainText("return 'B'");
    await shot("deployment");
    const page = modal.page();
    const previousSize = page.viewportSize();
    if (previousSize) {
      await page.setViewportSize({ width: 1280, height: 634 });
      const list = modal.locator(".iflowDiffViewer-list");
      expect(await list.evaluate((n) => [...n.querySelectorAll("button,summary")].every((x) =>
        x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= n.getBoundingClientRect().left + n.clientWidth + 1
      ))).toBe(true);
      await page.setViewportSize(previousSize);
    }
    await modal.locator(".iflowDiffViewer-parameters summary").click();
    await expect(modal.locator(".iflowDiffViewer-paramChange td")).toHaveText(["Region", '"B"', '"C"', '"A"']);
    await expect(modal).not.toContainText("should-never-render");
    await by("Comparison view").selectOption("settings");
    for (const name of ["Adapter", "Content Modifier", "Component", "Parameter"]) await expect(file(name)).toContainText("Modified");
    await file("Adapter").click();
    await expect(modal.locator(".iflowDiffViewer-code")).toContainText("local-B");
    await shot("parameters");
    expect(state.requests.every((v) => v.startsWith("GET "))).toBe(true);
  });
  await test("deployment · plain Base64 and Monitor content with metadata agree", async () => {
    const previous = await summary.innerText();
    await recheck("flat");
    await expect(summary).toHaveText(previous);
    await expect(modal.locator('.iflowDiffViewer-file[title="src/main/resources/script/Step.groovy"]')).toContainText("Modified");
    await expect(modal.locator('.iflowDiffViewer-file[title="script/Step.groovy"]')).toContainText("Packaging");
  });
  await test("deployment · separate missing sources from runtime copies and unrecognized archives", async () => {
    await recheck("ambiguousMapping");
    const entries = modal.locator(".iflowDiffViewer-file");
    await by("Change category").selectOption("Packaging");
    await by("File status").selectOption({ label: "Deleted (1)" });
    await expect(entries).toHaveCount(1);
    await expect(entries).toContainText("A.groovy");
    await expect(entries).toContainText("Source");
    await by("Change category").selectOption("Review");
    await by("File status").selectOption({ label: "Runtime only (5)" });
    await expect(entries).toHaveCount(3);
    for (const path of ["mapping/Map.jar", "mapping/Orphan.jar", "unknown.bin"]) {
      const entry = modal.locator('.iflowDiffViewer-file[title="' + path + '"]');
      await expect(entry).toContainText("Review");
      await expect(entry).toContainText("Runtime only");
    }
    await by("File status").selectOption("Design only");
    await expect(file(".project")).toContainText("Metadata");
  });
  await test("deployment · only layout, timestamp and wrapper", async () => {
    await recheck("layout");
    await expect(summary).toContainText("0 source changes · 0 to review");
    await by("Change category").selectOption("Save / layout");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(2);
    await file("PreviousName").click();
    await btn("Show raw files").click();
    await expect(modal.locator(".iflowDiffViewer-code")).toContainText('x="2"');
    await by("Change category").selectOption("Packaging");
    const compiled = modal.locator('.iflowDiffViewer-file[title="mapping/Map.jar"]');
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(3);
    await expect(by("File status").locator('option[value="Deleted"]')).toHaveText("Deleted (0)");
    await by("File status").selectOption({ label: "Runtime only (3)" });
    await expect(modal.locator(".iflowDiffViewer-file .iflowDiffViewer-tag")).toHaveText(Array(3).fill("Runtime only"));
    await expect(compiled).toContainText("Limited preview");
    await shot("runtime-only");
    await expect(compiled).not.toContainText("Review needed");
    await by("Change category").selectOption("Source");
    await by("File status").selectOption({ label: "Limited preview (1)" });
    await expect(by("Change category")).toHaveValue("");
    await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(1);
    await expect(compiled).toContainText("Packaging");
    await expect(modal.locator(".iflowDiffViewer-note")).toContainText("Compared exact bytes");
    await by("File status").selectOption("Unchanged");
    await expect(file("Logic.js")).toHaveCount(1);
    await by("Comparison view").selectOption("settings");
    await expect(file("Component")).toContainText("Unchanged");
    await file("Component").click();
    await expect(modal.locator(".iflowDiffViewer-code")).toContainText("scheduleKey");
    await recheck("override");
    await expect(summary).toContainText("0 source changes · 0 to review · configured override");
    await by("Change category").selectOption("Configuration");
    await expect(file("parameters.prop")).toContainText("Modified");
    await expect(modal.locator(".iflowDiffViewer-note")).toContainText("Runtime matches Configure");
    await by("Change category").selectOption("Packaging");
    await expect(file("externalconfig.prop")).toContainText("Packaging");
    await recheck("extensionBounds");
    await expect(summary).toContainText("1 source change ·");
    await by("Change category").selectOption("Source");
    await expect(file("PreviousName")).toContainText("Modified");
    await recheck("referenced");
    await expect(summary).toContainText("1 source change ·");
    await by("Change category").selectOption("Source");
    await expect(file("PreviousName")).toContainText("Modified");
  });
  await test("deployment · non-XML whitespace and mixed content stay visible", async () => {
    for (const mode of ["nbsp", "mixed"]) {
      await recheck(mode);
      await expect(summary).toContainText("1 source change ·");
      await by("Change category").selectOption("Source");
      await expect(file("PreviousName")).toContainText("Modified");
    }
  });
  await test("deployment · removing a coordinate is not just a move", async () => {
    await recheck("missingCoordinate");
    await expect(summary).toContainText("1 source change ·");
    await by("Change category").selectOption("Source");
    await expect(file("PreviousName")).toContainText("Modified");
  });
  await test("deployment · Configure changes with no source changes are visible before opening the table", async () => {
    await recheck("configureOnly");
    await expect(summary).toContainText("0 source changes · 0 to review");
    const panel = modal.locator(".iflowDiffViewer-parameters");
    const heading = panel.locator("summary");
    await expect(heading).toContainText("2 differ from runtime");
    await expect(heading).toContainText("5 not comparable");
    await expect(heading).toContainText("1 other default difference ·");
    await expect(panel.locator("tr")).toHaveCount(0);
    await heading.click();
    await expect(panel.locator(".iflowDiffViewer-paramMismatch td:first-child")).toHaveText(["Empty", "Region"]);
    await expect(panel.locator("tr").nth(2).locator("td")).toHaveText(["Region", '"A"', '"C"', '"A"']);
    await expect(panel.locator("tr").nth(3)).toContainText("AOverride");
    await expect(panel).not.toContainText("ignored");
    await expect(panel).not.toContainText("should-never-render");
    await shot("configure-only");
    await recheck("override");
    await expect(heading).not.toContainText("differ from runtime");
    await expect(heading).toContainText("2 not comparable");
    await expect(summary).toContainText("configured override");
  });
  await test("deployment · parameter table is lazy, distinct first and bounded", async () => {
    await recheck("manyParameters");
    const panel = modal.locator(".iflowDiffViewer-parameters");
    await expect(panel).toContainText("503 listed");
    await expect(panel.locator("tr")).toHaveCount(0);
    await panel.locator("summary").click();
    await expect(panel.locator("tr")).toHaveCount(101);
    await expect(panel.locator("tr").nth(1)).toContainText("Region");
    await panel.getByRole("button", { name: /Show more parameters/ }).click();
    await expect(panel.locator("tr")).toHaveCount(201);
    await panel.locator("summary").click();
    await panel.locator("summary").click();
    await expect(panel.locator("tr")).toHaveCount(201);
  });
  await test("deployment · version changed and optional runtime model denied", async () => {
    await recheck("draft");
    await expect(status).toContainText("Saved design · Draft");
    await expect(summary).toContainText("10 source changes");
    await btn("Show sources").click();
    await btn("Hide sources").click();
    await expect(by("Deployment iFlow")).toBeHidden();
    await recheck("version");
    await expect(status).toContainText("Deployed · 2.0.0 → Saved design · 3.0.0");
    await recheck("missing");
    await expect(modal.locator(".iflowDiffViewer-parameters")).toContainText("incomplete");
    await expect(summary).toBeVisible();
  });
  for (const [mode, reason] of Object.entries({
    denied: "403",
    draftChanged: "changed during",
    draftMeta: "changed during",
    draftComment: "changed during",
    draftInvalidDate: "changed during",
    resave: "changed during",
    configureSaved: "Configuration changed during",
    configureLost: "Could not recheck configuration",
    redeploy: "changed during",
    none: "No visible",
    package: "uniquely",
    duplicate: "uniquely",
    conflictingPackages: "uniquely",
    aliasDesign: "Ambiguous workspace design",
    stopped: "STOPPED",
    removing: "DELETED / STOPPING. Deployment is being removed or stopped",
    starting: "STARTING. Recheck after it starts",
    html: "web page",
    multiple: "one runtime",
    duplicateContent: "unambiguous runtime",
    mixedContent: "unambiguous runtime",
    nestedContent: "unambiguous runtime",
    metadataOnly: "unambiguous runtime",
    otherPayload: "unambiguous runtime",
    doctype: "runtime XML",
    foreign: "different iFlow",
    model: "model identity",
    ambiguous: "unambiguous",
  })) {
    await test("deployment fails closed · " + mode, async () => {
      await recheck(mode);
      await expect(status).toContainText(reason);
      await expect(summary).toHaveCount(0);
      await expect(modal.locator(".iflowDiffViewer-file")).toHaveCount(0);
    });
  }
  await btn("Close").click();
  state.deploy = null;
}
