// GPL-3.0. Read-only design comparison. See docs/development/IFLOW_DIFF_VIEWER.md.
(() => {
  const mib = 1024 * 1024;
  const zipLimit = 16 * mib;
  const categories = ["Modified", "Added", "Deleted", "Unchanged"];

  const ViewerError = class extends Error {};
  function ensure(test, message) {
    if (!test) throw new ViewerError(message);
  }
  function explain(error) {
    return error instanceof ViewerError ? error.message : "Unable to read this source. Check the connection and retry.";
  }
  function segment(value) {
    ensure(typeof value === "string" && value.trim() && !/^(?:\.|\.\.)$/.test(value), "Missing SAP identifier.");
    return encodeURIComponent(value);
  }

  // Cleanup is best effort. A stalled or rejected cancel must never replace an
  // HTTP, authentication or size error, or block the next comparison.
  async function discard(stream) {
    try {
      await stream?.cancel();
    } catch {
      // A disconnected or already closed stream needs no further cleanup.
    }
  }

  async function readPayload(res, limit = zipLimit) {
    const declared = res.headers.get("content-length");
    if (!res.body || (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit))) {
      void discard(res.body);
      throw new ViewerError("Missing or oversized download (" + limit / mib + " MiB limit).");
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        void discard(reader);
        throw new ViewerError("Download exceeds " + limit / mib + " MiB.");
      }
      chunks.push(value);
    }
    return new Blob(chunks);
  }

  // Only versionHistory's REPORT uses PUT. Never call the UPDATE operation.
  async function read(url, signal, kind = "json", token) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal.throwIfAborted();
    signal.addEventListener("abort", stop, { once: true });
    const timeout = setTimeout(stop, kind === "directory" ? 4000 : 45000);
    try {
      const headers = { Accept: ["zip", "xml", "jar"].includes(kind) ? "*/*" : "application/json" };
      if (kind === "token") headers["X-CSRF-Token"] = "Fetch";
      if (token) headers["X-CSRF-Token"] = token;
      const res = await fetch(url, { headers, method: token ? "PUT" : "GET", credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store", signal: controller.signal });
      const reason = {
        401: "Sign in to SAP again",
        403: "Access denied. Check your SAP permissions",
        404: kind === "zip" ? "Version content unavailable on this SAP host. Review the selected history entries below" : "Version or service unavailable. Refresh the version list",
        429: "SAP rate limit reached. Try again later",
      };
      if (!res.ok) {
        void discard(res.body);
        const error = new ViewerError((reason[res.status] || "SAP request failed") + " (HTTP " + res.status + ")");
        error.status = res.status;
        throw error;
      }
      if (/^(?:text\/html|application\/xhtml\+xml)\b/i.test(res.headers.get("content-type"))) {
        void discard(res.body);
        throw new ViewerError("SAP returned a web page. Check your login.");
      }
      if (kind === "token") {
        const csrf = res.headers.get("x-csrf-token");
        void discard(res.body);
        ensure(csrf && !/^(required|fetch)$/i.test(csrf), "SAP did not return a CSRF token.");
        return csrf;
      }
      const payload = await readPayload(res, kind === "jar" ? 24 * mib : zipLimit);
      if (kind === "zip") return payload.arrayBuffer();
      let data;
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await payload.arrayBuffer());
      if (kind === "xml" || kind === "jar") {
        ensure(!/<!DOCTYPE/i.test(text), "Unexpected runtime XML.");
        const doc = new DOMParser().parseFromString(text, "application/xml");
        ensure(!doc.getElementsByTagNameNS("*", "parsererror").length, "Invalid runtime XML.");
        return doc.documentElement;
      }
      // Some OData v2 servers return an AtomPub service document even with
      // Accept: application/json. Read names only, never follow supplied links.
      if (kind === "directory" && text.trimStart().startsWith("<")) {
        ensure(!/<!DOCTYPE/i.test(text), "Unexpected SAP service directory.");
        const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
        ensure(root.localName === "service", "Invalid SAP service directory. Check your login.");
        return { d: { EntitySets: Array.from(root.getElementsByTagNameNS(root.namespaceURI, "collection"), (item) => item.getAttribute("href")) } };
      }
      try {
        data = JSON.parse(text);
      } catch {
        throw new ViewerError("Invalid JSON from SAP. Check your session and refresh.");
      }
      if (kind === "model" || kind === "directory") return data;
      ensure(Array.isArray(data), "Unexpected SAP response. Check your login and workspace.");
      return data;
    } catch (err) {
      if (controller.signal.aborted && !signal.aborted) throw new ViewerError(kind === "directory" ? "SAP service discovery timed out." : "SAP did not respond within 45 seconds.");
      throw err;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", stop);
    }
  }

  // The Monitor inventory binds the two native downloads to the same package and runtime.
  async function deploymentIdentity(pkg, id, signal) {
    const root = await read("/Operations/com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentsListCommand", signal, "xml");
    ensure(root.localName === "com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentsListResponse", "Unexpected runtime inventory. Check Monitor access.");
    function field(node, key) {
      const matches = [...node.children].filter((c) => c.localName === key);
      return matches.length === 1 && !matches[0].children.length ? matches[0].textContent.trim() : "";
    }
    const rows = [...root.getElementsByTagName("artifactInformations")].filter(
      (n) => field(n, "symbolicName") === id && field(n, "type") === "INTEGRATION_FLOW" && field(n, "nodeType") === "IFLMAP" && field(n, "runtimeLocationId") === "cloudintegration"
    );
    ensure(rows.length, "No visible cloud deployment. Check whether this iFlow is deployed and accessible in Monitor.");
    ensure(rows.length === 1, "Cannot uniquely match the deployment to this package.");
    const matches = rows.filter((n) => {
      const tags = n.querySelectorAll('tags[name="artifact.package.id"]');
      return tags.length === 1 && tags[0].getAttribute("value") === pkg.id;
    });
    ensure(matches.length === 1, "Cannot uniquely match the deployment to this package.");
    const runtime = {};
    for (const key of ["id", "tenantId", "deployedOn", "version", "deployState", "semanticState"]) {
      runtime[key] = field(matches[0], key);
      ensure(runtime[key], "Incomplete runtime identity or status. Check Monitor.");
    }
    if (runtime.deployState !== "DEPLOYED" || runtime.semanticState !== "STARTED") {
      const hint = runtime.deployState === "DELETED" || runtime.semanticState === "STOPPING"
        ? "Deployment is being removed or stopped. Check Monitor before comparing."
        : runtime.semanticState === "STARTING" ? "Recheck after it starts." : "Check the deployment in Monitor.";
      throw new ViewerError("Runtime is " + runtime.deployState + " / " + runtime.semanticState + ". " + hint);
    }
    return runtime;
  }

  async function runtimeJar(runtime, signal) {
    const params = new URLSearchParams({ artifactIds: runtime.id, tenantId: runtime.tenantId });
    const root = await read("/Operations/com.sap.it.nm.commands.deploy.DownloadContentCommand?" + params, signal, "jar");
    const entries = root.getElementsByTagName("artifacts");
    ensure(entries.length === 1, "Expected one runtime archive from SAP.");
    const artifact = entries[0];
    let payload = artifact;
    if (artifact.children.length) {
      // Monitor wraps the Base64 in one content element alongside empty metadata tags.
      // Never concatenate multiple payloads or interpret metadata as archive bytes.
      const children = Array.from(artifact.children);
      const parts = children.filter((node) => node.tagName === "content");
      ensure(
        parts.length === 1 &&
          !parts[0].children.length &&
          children.every((node) => node === parts[0] || (node.tagName === "tags" && !node.children.length && !node.textContent.trim())) &&
          Array.from(artifact.childNodes).every((node) => node.nodeType === 1 || !node.textContent.trim()),
        "Expected one unambiguous runtime archive payload."
      );
      payload = parts[0];
    }
    const encoded = payload.textContent.replace(/\s/g, "");
    ensure(encoded && encoded.length <= 4 * Math.ceil(zipLimit / 3), "Empty or oversized runtime JAR.");
    let raw;
    try {
      raw = atob(encoded);
    } catch {
      throw new ViewerError("Invalid runtime archive encoding.");
    }
    ensure(raw.length <= zipLimit, "Runtime JAR exceeds 16 MiB.");
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes.buffer;
  }

  function workspacePath(flow) {
    return cpihTenantBase() + "/api/1.0/workspace/" + flow.workspace + "/artifacts/" + segment(flow.key) + "/entities/" + segment(flow.workspaceEntity);
  }

  // Parameter snapshots are optional. Never infer a configured value from a default.
  async function parameterSnapshot(flow, runtime, signal) {
    const path = runtime
      ? cpihTenantBase() + "/api/1.0/iflows/" + segment(runtime.id) + "?runtimeLocationId=&artifactType=INTEGRATION_FLOW&isIFlowLeadArtifact="
      : workspacePath(flow) + "/iflows/" + segment(flow.id) + "?action=iPkgConfigure&isConfigureRead=true&type=Flow&filterByRuntimeProfileType=";
    try {
      const data = await read(path, signal, "model");
      const model = runtime ? data : data?.iFlowModelTO;
      const headers = model?.propertyViewModel?.manifestContent;
      const name = headers?.["Bundle-SymbolicName"];
      const version = headers?.["Bundle-Version"];
      if (
        (name != null && (typeof name !== "string" || name.split(";")[0].trim() !== flow.id)) ||
        (version != null && !/^draft$/i.test(runtime?.version ?? flow.savedVersion) && version !== (runtime?.version ?? flow.savedVersion))
      )
        return { mismatch: true };
      ensure(name && version, "Parameter model has no verifiable identity.");
      const entries = model?.listOfExternalizedPropertiesModel;
      ensure(Array.isArray(entries) && entries.length <= 5000 && (!runtime || model.bpmnModel), "Unrecognized parameter model.");
      const values = new Map();
      for (const row of entries) {
        const prop = row?.propertyObj;
        ensure(typeof prop?.key === "string" && prop.key && !values.has(prop.key), "Missing or duplicate parameter key.");
        const sensitive = /password|secret|token|credential|private.?key|api.?key|access.?key|passphrase|authorization|pwd/i;
        const mask = sensitive.test(prop.key) || sensitive.test(prop.dataType);
        const safe = (v) => (row.isTable ? "Structured value" : typeof v !== "string" ? "Unknown" : mask ? "Masked" : JSON.stringify(v));
        values.set(prop.key, { mask, preset: safe(prop.defaultValue), configured: safe(prop.value) });
      }
      return { values };
    } catch (e) {
      signal.throwIfAborted();
      return { error: explain(e) };
    }
  }

  function parameterPanel(design, runtime) {
    const keys = new Set([...(design.values?.keys() || []), ...(runtime.values?.keys() || [])]);
    const details = el("details", "iflowDiffViewer-parameters");
    const summary = el("summary");
    details.append(summary);
    for (const [label, source] of [
      ["Configure", design],
      ["Runtime model", runtime],
    ])
      if (source.error) details.append(el("p", "iflowDiffViewer-warning", label + " · " + source.error));
    details.append(
      el(
        "p",
        "",
        "Compare Configure with View Deployed Artifact first. Configure may return a default. Masked, structured and unknown values cannot be compared. File counts exclude model-only differences. Raw files may contain sensitive data."
      )
    );
    const mismatches = [], distinct = [], other = [];
    let unavailable = 0;
    // Only serialized strings are comparable. Placeholders never prove equality.
    const scalar = (v) => v?.startsWith('"');
    for (const key of [...keys].sort()) {
      const d = design.values?.get(key),
        r = runtime.values?.get(key);
      // A key can change type between the two models. Redact both sides.
      const values = [d?.preset, d?.configured, r?.configured].map((v) => ((d?.mask || r?.mask) && v != null ? "Masked" : v));
      const [preset, configured, deployed] = values;
      const comparable = scalar(configured) && scalar(deployed);
      if (!comparable) unavailable++;
      const mismatch = comparable && configured !== deployed;
      const changed = scalar(preset) && ((scalar(configured) && preset !== configured) || (scalar(deployed) && preset !== deployed));
      (mismatch ? mismatches : changed ? distinct : other).push([key, ...values]);
    }
    summary.textContent = "Externalized parameters · " + keys.size + " listed";
    if (mismatches.length) {
      summary.className = "iflowDiffViewer-mismatch";
      summary.textContent += " · " + mismatches.length + (mismatches.length === 1 ? " differs from runtime (Configure)" : " differ from runtime (Configure)");
    }
    if (distinct.length) summary.textContent += " · " + distinct.length + (distinct.length === 1 ? " other default difference" : " other default differences");
    if (unavailable) summary.textContent += " · " + unavailable + " not comparable";
    if (design.error || runtime.error) summary.textContent += " · incomplete";
    if (!keys.size) return details;
    // Avoid building a large hidden table. Render changed values first, in bounded pages.
    details.ontoggle = () => {
      if (!details.open) return;
      details.ontoggle = null;
      const table = el("table");
      const header = el("tr");
      for (const title of ["Parameter", "Design default", "Configure (incl. defaults)", "Runtime model"]) header.append(el("th", "", title));
      table.append(header);
      const rows = mismatches.concat(distinct, other);
      let shown = 0;
      const more = button("Show more parameters", addPage);
      function addPage() {
        const end = Math.min(rows.length, shown + 100);
        for (; shown < end; shown++) {
          const row = el("tr", shown < mismatches.length + distinct.length ? "iflowDiffViewer-paramChange" : "");
          if (shown < mismatches.length) {
            row.classList.add("iflowDiffViewer-paramMismatch");
            row.title = "Configure differs from the deployed runtime value";
          }
          for (const v of rows[shown]) row.append(el("td", "", v ?? "Unknown"));
          table.append(row);
        }
        more.hidden = shown === rows.length;
        more.textContent = "Show more parameters · " + shown + " / " + rows.length;
      }
      addPage();
      details.append(table, more);
    };
    return details;
  }

  // With Configure overrides SAP rewrites this comment at download time.
  // Compare only this exact header pattern loosely, including the optional
  // empty comment. Other comments and the complete raw files stay intact.
  function parameterBody(item) {
    const header = /^(?:#\r?\n)?#(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?:0[1-9]|[12]\d|3[01]) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d UTC \d{4}\r?\n/;
    return item.text?.replace(header, "");
  }

  // SAP stamps the second line of metainfo.prop on each Draft export.
  // Keep the first comment and all metadata, including the line endings.
  // This exception applies only to the two exports, never to the review.
  function sameDraftEntry(path, a, b) {
    if (!b) return false;
    if (equalBytes(a.bytes, b.bytes)) return true;
    if (path === "src/main/resources/parameters.prop") return sameParameterBody(a, b);
    if (path !== "metainfo.prop" || typeof a.text !== "string" || typeof b.text !== "string") return false;
    const stamp = /^(#[^\r\n]*\r?\n)#(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d\d \d\d:\d\d:\d\d UTC \d{4}(?=\r?\n)/;
    return stamp.test(a.text) && stamp.test(b.text) && a.text.replace(stamp, "$1") === b.text.replace(stamp, "$1");
  }

  function sameParameterBody(a, b) {
    return typeof a.text === "string" && parameterBody(a) === parameterBody(b);
  }

  // Only attribute ordinary, unescaped lines to an override if BOTH models
  // and the exported values agree. Never guess at Java Properties escaping.
  function confirmsOverride(a, b, design, runtime) {
    if (!design.values || !runtime.values) return false;
    const left = parameterBody(a)?.split("\n");
    const right = parameterBody(b)?.split("\n");
    if (!left || left.length !== right?.length) return false;
    const keys = new Set();
    for (const [i, line] of left.entries()) {
      if (!line && !right[i] && i === left.length - 1) continue;
      const pattern = /^([A-Za-z0-9_.-]+)=([^\\\r\n]*)$/;
      const l = pattern.exec(line),
        r = pattern.exec(right[i]);
      if (!l || !r || l[1] !== r[1] || keys.has(l[1])) return false;
      const key = l[1],
        d = design.values.get(key),
        v = runtime.values.get(key);
      if (JSON.stringify(r[2]) !== d?.preset || JSON.stringify(l[2]) !== v?.configured || d.configured !== v.configured) return false;
      keys.add(key);
    }
    return keys.size > 0;
  }

  const deploymentCategories = ["Source", "Review", "Configuration", "Save / layout", "Metadata", "Packaging", "Unchanged"];
  function deploymentFiles(jar, design, configured, deployed) {
    const prefix = "src/main/resources/";
    // SAP also emits runnable copies outside the source tree. Never substitute
    // these for originals, even if filenames match. Keep every path reviewable.
    const files = compare(jar, design);
    function classify({ path, a, b, status, issue, note }) {
      if (status === "Unchanged") return "Unchanged";
      if (path === "META-INF/MANIFEST.MF" || (!a && [".project", "metainfo.prop"].includes(path))) return "Metadata";
      if (!b && path === prefix + "externalconfig.prop") {
        const params = jar.get(prefix + "parameters.prop");
        if (params && equalBytes(a.bytes, params.bytes)) return "Packaging";
        return "Review";
      }
      if (!b && !path.startsWith(prefix)) {
        if (["OSGI-INF/blueprint/beans.xml", "META-INF/deployment/queueDefinitions.json"].includes(path)) return "Packaging";
        if (/^mapping\/[^/]+\.jar$/.test(path) && jar.has(prefix + path.slice(0, -4) + ".mmap") &&
            [80, 75, 3, 4].every((byte, i) => a.bytes[i] === byte)) return "Packaging";
        const original = jar.get(prefix + path.replace(/^resources\//, ""));
        if (original && equalBytes(original.bytes, a.bytes)) return "Packaging";
      }
      if (!path.startsWith(prefix) || issue) return "Review";
      if (a && b) {
        if (path === prefix + "parameters.prop") {
          if (sameParameterBody(a, b)) return "Save / layout";
          if (confirmsOverride(a, b, configured, deployed)) return "Configuration";
          return "Review";
        }
        if (/\.iflw$/i.test(path) && (sameSaveShape(a, b) || (a.focused && a.focused === b.focused))) return "Save / layout";
        if (note) return "Review";
      }
      return /\.(?:groovy|js|mmap|opmap|xslt?|xsd|edmx|xml|wsdl|iflw|propdef)$/i.test(path) ? "Source" : "Review";
    }
    for (const file of files) {
      file.category = classify(file);
      // Compare paths as usual, but distinguish one-sided artifacts from missing sources.
      if (file.status === "Deleted" && file.category !== "Source") file.status = "Runtime only";
      if (file.status === "Added" && file.category === "Metadata") file.status = "Design only";
    }
    return files.sort((a, b) => deploymentCategories.indexOf(a.category) - deploymentCategories.indexOf(b.category));
  }

  async function loadDeployment(pkg, id, signal) {
    const changed = "Design or deployment changed during comparison. Recheck before reviewing.";
    async function snapshot() {
      const [flows, runtime] = await Promise.all([catalog(signal).flows(pkg), deploymentIdentity(pkg, id, signal)]);
      const selected = flows.filter((f) => f.id === id);
      const flow = selected[0];
      ensure(selected.length === 1 && flow.workspaceEntity && flow.modifiedAt && flow.savedVersion && flow.artifactId, "Missing or ambiguous saved design identity. Refresh the package.");
      return { flow, runtime };
    }
    const { flow, runtime } = await snapshot();
    const shared = new Map();
    async function load(isJar) {
      try {
        const buffer = isJar ? await runtimeJar(runtime, signal) : await read(workspacePath(flow) + "?attachment=true&downloadOption=EXCL_CONF", signal, "zip");
        const source = { flow, version: isJar ? runtime.version : flow.savedVersion, buffer, draft: !isJar && /^draft$/i.test(flow.savedVersion) };
        const files = await archive(source, signal, shared);
        const models = [...files].filter(([path]) => /\.iflw$/i.test(path));
        ensure(models.length === 1 && models[0][0].startsWith("src/main/resources/"), "Expected one unambiguous source model.");
        return files;
      } catch (e) {
        throw new ViewerError((isJar ? "Runtime JAR" : "Design ZIP") + " · " + (e.status === 404 ? "Download unavailable (HTTP 404)." : explain(e)));
      }
    }
    const [jar, design, configured, deployed] = await Promise.all([load(true), load(false), parameterSnapshot(flow, null, signal), parameterSnapshot(flow, runtime, signal)]);
    ensure(!configured.mismatch && !deployed.mismatch, "Parameter model identity mismatch. Recheck the selected deployment.");
    if (/^draft$/i.test(flow.savedVersion)) {
      // The ZIP manifest can retain its last numeric version while the workspace
      // reports Draft. A second export must agree before displaying a draft.
      const check = await load(false);
      ensure(
        check.size === design.size &&
          [...design].every(([path, item]) => sameDraftEntry(path, item, check.get(path))),
        changed
      );
    }
    const files = deploymentFiles(jar, design, configured, deployed);
    const after = await snapshot();
    signal.throwIfAborted();
    ensure(["key", "workspaceEntity", "modifiedAt", "savedVersion"].every((k) => flow[k] === after.flow[k]) && Object.keys(runtime).every((k) => runtime[k] === after.runtime[k]), changed);
    // Configure can change independently of the design revision and deployment.
    // Read it last, after both identity checks. Compare only the redacted fields
    // used in the review, never the whole model or the order of its properties.
    if (configured.values) {
      const latest = await parameterSnapshot(flow, null, signal);
      ensure(!latest.mismatch, "Parameter model identity mismatch. Recheck the selected deployment.");
      ensure(latest.values, "Could not recheck configuration. " + latest.error);
      const stale = "Configuration changed during comparison. Recheck before reviewing.";
      ensure(configured.values.size === latest.values.size, stale);
      for (const [key, first] of configured.values) {
        const last = latest.values.get(key);
        ensure(last && first.mask === last.mask && first.preset === last.preset && first.configured === last.configured, stale);
      }
    }
    return { files, flow, runtime, configured, deployed };
  }

  // A shell can serve the full Edmx but route requests to a smaller
  // service. Its actual service document lists the available collections.
  // Use only the same-origin roots already used by CPI Helper. Never
  // forward session credentials to links supplied by a response.
  async function designService(signal) {
    const primary = "/api/v1/";
    const shell = cpihTenantBase() + "/odata/api/v1/";
    let missing = false;
    for (const root of [primary, shell]) {
      try {
        const service = await read(root, signal, "directory");
        const names = service?.d?.EntitySets;
        ensure(Array.isArray(names) && names.length && names.every((name) => typeof name === "string" && name.trim()), "Unrecognized SAP service directory.");
        if (names.includes("IntegrationDesigntimeArtifacts")) return { root };
        missing = true;
      } catch (error) {
        signal.throwIfAborted();
        if (error.status !== 404) return { error: "Could not check SAP design access. " + explain(error) + " Refresh to check again." };
      }
    }
    // For hosts without a readable service document, a keyed read is
    // still possible. It must pass the same strict archive checks.
    return missing ? { workspaceOnly: true } : { root: primary };
  }

  async function readHistory(flow, signal, token) {
    const url = cpihTenantBase() + "/api/1.0/workspace/" + flow.workspace + "/artifacts/" + segment(flow.key) + "?versionhistory=true&webdav=REPORT";
    const rows = await read(url, signal, "json", token);
    ensure(
      rows.every((h) => {
        const revision = h?.technicalVersion;
        if (!(typeof revision === "string" || typeof revision === "number") || !/^\d+$/.test(revision) || !Number.isSafeInteger(Number(revision))) return false;
        if (h.state != null && typeof h.state !== "string") return false;
        const label = h.semanticVersion;
        return label == null || (typeof label === "string" && label.trim() === label && !/[\u0000-\u001f\u007f]/.test(label));
      }),
      "Invalid version history."
    );
    return normalizeHistory(rows);
  }

  function catalog(signal) {
    const base = cpihTenantBase() + "/api/1.0/";
    const cache = new Map();
    // Share only the pending Fetch, never retain a token after it settles.
    let pending;
    function csrf() {
      pending ??= read(base + "user", signal, "token").finally(() => {
        pending = undefined;
      });
      return pending;
    }
    function once(key, task, reload) {
      if (reload) cache.delete(key);
      if (!cache.has(key)) {
        const request = task().catch((err) => {
          if (cache.get(key) === request) cache.delete(key);
          throw err;
        });
        cache.set(key, request);
      }
      return cache.get(key);
    }
    return {
      service: () => once("service", () => designService(signal)),
      packages: (reload) =>
        once(
          "packages",
          async () => {
            const data = await read(base + "workspace/", signal);
            const ids = new Set(), names = new Set();
            for (const p of data) {
              ensure(p && !ids.has(p.id) && (!p.technicalName || !names.has(p.technicalName)), "Ambiguous workspace package. Refresh before comparing.");
              ids.add(p.id);
              names.add(p.technicalName);
            }
            return data.map((p) => ({ key: segment(p.id), id: p.technicalName, label: displayName(p.title, p.technicalName) })).sort(byLabel);
          },
          reload
        ),
      flows: (pkg, reload) =>
        once(
          "package/" + pkg.key,
          async () => {
            const data = await read(base + "workspace/" + pkg.key + "/artifacts/", signal);
            const ids = new Set(), keys = new Set();
            return data
              .filter((a) => a.type === "IFlow")
              .map((a) => {
                const id = a.tooltip || a.technicalName;
                const key = a.id || a.entityID || a.entityId;
                ensure((!id || !ids.has(id)) && (!key || !keys.has(key)), "Ambiguous workspace design. Refresh before comparing.");
                ids.add(id);
                keys.add(key);
                const disabled = !id || !key;
                return {
                  id,
                  key,
                  entity: a.entityID || a.entityId || key,
                  workspaceEntity: a.entityID || a.entityId,
                  savedVersion: a.semanticVersion,
                  workspace: pkg.key,
                  modifiedAt: a.modifiedAt,
                  artifactId: a.id,
                  disabled,
                  label: disabled ? (a.name || id || "Unnamed iFlow") + " · missing ID" : displayName(a.name, id),
                };
              })
              .sort(byLabel);
          },
          reload
        ),
      history: (flow, reload) => once("history/" + flow.workspace + "/" + segment(flow.key), async () => readHistory(flow, signal, await csrf()), reload),
    };
  }
  // Technical revisions define order. Labels can decrease, be reused or point to drafts.
  function normalizeHistory(history) {
    ensure(new Set(history.map((h) => Number(h.technicalVersion))).size === history.length, "Duplicate technical revisions. Refresh before comparing.");
    history.sort((a, b) => Number(b.technicalVersion) - Number(a.technicalVersion));
    let warning = "";
    const saved = history.filter((h) => /^versioned$/i.test(String(h.state).trim()) && typeof h.semanticVersion === "string" && h.semanticVersion.trim() && !/^(draft|active)$/i.test(h.semanticVersion.trim()));
    const counts = new Map();
    for (const h of saved) counts.set(h.semanticVersion, (counts.get(h.semanticVersion) || 0) + 1);
    const revisions = saved.map((h) => {
      const id = h.semanticVersion;
      const duplicate = counts.get(id) > 1;
      const title = (h === history[0] ? "Current · " : "") + id;
      const date = revisionDate(h.createdDate);
      const author = String(h.createdBy || "—"),
        comment = String(h.comment || "");
      return {
        id,
        title,
        current: h === history[0],
        detail: (h.comment || "") + " · Revision " + h.technicalVersion,
        ambiguous: duplicate,
        display: duplicate ? id + " · Rev " + h.technicalVersion : id,
        author,
        comment,
        date,
        number: Number(h.technicalVersion),
        created: String(h.createdDate ?? ""),
        search: [id, author, comment, date, h.technicalVersion].join(" ").toLowerCase(),
      };
    });
    if (history.length !== saved.length) warning = "Draft excluded, unknown state or missing label. Only confirmed saved versions can be compared.";
    if (revisions.some((r) => r.ambiguous)) warning = "Duplicate version labels. Historical copies are records only. Compare current workspace files separately.";
    const enabled = revisions.map((_, i) => i);

    return { rows: revisions, enabled, warning };
  }

  function byLabel(a, b) {
    return a.label.localeCompare(b.label);
  }
  function displayName(title, id) {
    return title && title !== id ? title + " · " + id : id || title || "Unnamed";
  }
  function revisionDate(value) {
    if (!["string", "number"].includes(typeof value) || !String(value).trim()) return "—";
    const date = new Date(/^\d+$/.test(value) ? Number(value) : value);
    if (!Number.isFinite(date.getTime())) return "—";
    const two = (n) => String(n).padStart(2, "0");
    return date.getFullYear() + "-" + two(date.getMonth() + 1) + "-" + two(date.getDate()) + " " + two(date.getHours()) + ":" + two(date.getMinutes()) + ":" + two(date.getSeconds());
  }
  function workspaceCurrent(source) {
    return source.revision?.current && source.flow.workspaceEntity && source.flow.savedVersion === source.version;
  }

  // A native workspace read always means current, regardless of the label.
  // Pin it to the latest timestamped save. Never send a reused label to OData.
  function pinnedCurrent(flow, revision) {
    return revision?.current && !!revision.created && revision.date !== "—" && flow?.savedVersion === revision.id && !!flow.workspaceEntity;
  }

  function download(source, signal, service) {
    const flow = source.flow;
    ensure(!source.revision.ambiguous || (service.workspaceOnly && pinnedCurrent(flow, source.revision)), "This version label identifies multiple revisions. No design downloaded.");
    if (service.workspaceOnly) {
      // Same GET as SAP IFlowHandler / BaseArtifactHandler Download.
      // EXCL_CONF returns defaults. This endpoint ignores historical labels.
      ensure(workspaceCurrent(source), "The workspace only exports the current saved version. Refresh the version list.");
      const url = workspacePath(flow);
      return read(url + "?attachment=true&downloadOption=EXCL_CONF", signal, "zip");
    }
    // SAP describes Version as a selector for the current design. A keyed
    // GET is only an attempt. Neither the directory nor HTTP 200 establishes
    // historical access. Check the archive, then revalidate the selected rows.
    ensure(service.root, service.error || "The SAP design service is unavailable.");
    const quote = (s) => "'" + segment(s.replaceAll("'", "''")) + "'";
    return read(service.root + "IntegrationDesigntimeArtifacts(Id=" + quote(flow.id) + ",Version=" + quote(source.version) + ")/$value", signal, "zip");
  }

  // Same design read as CPI Explorer. This is a limited projection of the
  // current workspace, never a replacement for a historical archive.
  async function currentModel(source, signal) {
    const flow = source.flow;
    ensure(!source.revision.ambiguous || pinnedCurrent(flow, source.revision), "Cannot verify the current saved revision.");
    const entity = segment(flow.entity);
    const url = cpihTenantBase() + "/api/1.0/workspace/" + flow.workspace + "/artifacts/" + segment(flow.key) + "/entities/" + entity + "/iflows/" + segment(flow.id);
    const data = await read(url, signal, "model");
    const headers = data?.propertyViewModel?.manifestContent;
    const symbolicName = typeof headers?.["Bundle-SymbolicName"] === "string" ? headers["Bundle-SymbolicName"].split(";", 1)[0].trim() : "";
    ensure(symbolicName === flow.id && headers["Bundle-Version"] === source.version, "The current iFlow or version changed. Reopen to refresh.");
    const diagram = data.bpmnModel,
      params = data.listOfExternalizedPropertiesModel;
    const invalid = "Incomplete workspace model. Use full ZIPs for a file comparison.";
    ensure(Array.isArray(diagram?.shapes) && Array.isArray(diagram.connectors) && Array.isArray(params), invalid);
    const sections = new Map();
    function section(name, rows, project) {
      ensure(rows.length <= 40000, "Too many model entries. Use full ZIPs.");
      const text = rows
        .map((row) =>
          Object.entries(project(row))
            .filter(([, value]) => value !== undefined)
            .map(([name, value]) => name + " = " + JSON.stringify(value))
            .join("   ·   ")
        )
        .sort()
        .join("\n");
      const bytes = new TextEncoder().encode(text);
      ensure(bytes.length <= 2 * mib, "Model section exceeds 2 MiB. Use full ZIPs.");
      sections.set(name, { bytes, text });
    }
    function element(row) {
      ensure(row?.id && row.attributes, invalid);
      const { name, type, flavor } = row.attributes;
      return { id: row.id, name, type, flavor };
    }
    section("Components", diagram.shapes, element);
    section("Connections", diagram.connectors, (row) => {
      ensure(row?.source && row.target, invalid);
      return { ...element(row), from: row.source, to: row.target };
    });
    section("Parameter defaults", params, (row) => {
      ensure(row?.propertyObj?.key, invalid);
      const { key, defaultValue, dataType } = row.propertyObj;
      return { key, defaultValue, dataType };
    });
    return sections;
  }

  // Validate directory counts and sizes before inflation. JSZip normalizes
  // paths and collapses duplicates, so a count mismatch must be explicit.
  function directory(buffer) {
    const view = new DataView(buffer);
    const u16 = (i) => view.getUint16(i, true),
      u32 = (i) => view.getUint32(i, true);
    let end = buffer.byteLength - 22;
    while (end >= Math.max(0, buffer.byteLength - 65557) && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== buffer.byteLength)) end--;
    ensure(end >= 0 && u32(end) === 0x06054b50 && !u32(end + 4) && u16(end + 8) === u16(end + 10), "Invalid or split ZIP. Choose a single iFlow export.");
    const count = u16(end + 10);
    ensure(count > 0 && count <= 1500, "An export must contain 1–1,500 ZIP entries.");
    const start = u32(end + 16);
    ensure(start + u32(end + 12) === end, "Invalid ZIP directory length.");
    let pos = start,
      size = 0;
    const entries = new Map();
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    for (let i = 0; i < count; i++) {
      ensure(pos + 46 <= end && u32(pos) === 0x02014b50 && !(u16(pos + 8) & 1), "Invalid or encrypted ZIP directory.");
      const length = u32(pos + 24);
      size += length;
      ensure(size <= 32 * mib, "Expanded archive exceeds 32 MiB.");
      const path = decoder.decode(new Uint8Array(buffer, pos + 46, u16(pos + 28)));
      const local = u32(pos + 42);
      ensure(local + 30 <= start && u32(local) === 0x04034b50, "Invalid ZIP entry header.");
      const data = local + 30 + u16(local + 26) + u16(local + 28);
      ensure(data + u32(pos + 20) <= start && u16(local + 6) === u16(pos + 8) && u16(local + 8) === u16(pos + 10), "Inconsistent ZIP entry.");
      ensure(path && !/^[A-Za-z]:|^\/|\\|[\x00-\x1f]|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/.test(path), "Ambiguous ZIP path.");
      ensure(decoder.decode(new Uint8Array(buffer, local + 30, u16(local + 26))) === path, "Inconsistent ZIP path.");
      ensure(!entries.has(path), "Duplicate ZIP paths. Cannot compare safely.");
      entries.set(path, { length, crc: u32(pos + 16) });
      pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32);
    }
    ensure(pos === end, "Incomplete or unsupported ZIP directory.");
    return entries;
  }

  function unpack(entry, meta, signal) {
    return new Promise((resolve, reject) => {
      const out = new Uint8Array(meta.length);
      let offset = 0;
      const stream = entry.internalStream("uint8array");
      stream
        .on("data", (chunk) => {
          if (signal.aborted || offset + chunk.length > out.length) {
            stream.pause();
            reject(new ViewerError("ZIP size mismatch or comparison cancelled."));
            return;
          }
          out.set(chunk, offset);
          offset += chunk.length;
        })
        .on("error", reject)
        .on("end", () => {
          if (offset !== out.length) return reject(new ViewerError("ZIP entry mismatch."));
          resolve(out);
        })
        .resume();
    });
  }
  function equalBytes(a, b) {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  async function archive(source, signal, shared, service) {
    ensure(!source.file || source.file.size <= zipLimit, "Local ZIP exceeds 16 MiB.");
    const buffer = source.buffer ?? (source.file ? await source.file.arrayBuffer() : await download(source, signal, service));
    signal.throwIfAborted();
    const metadata = directory(buffer);
    // Firefox can return a cross-realm view. JSZip uses instanceof checks.
    // Copy only when the view does not belong to the extension's realm.
    const view = new Uint8Array(buffer);
    const zip = await JSZip.loadAsync(view instanceof Uint8Array ? view : new Uint8Array(view)).catch(() => {
      throw new ViewerError("Cannot open this ZIP. Check the export and encryption settings.");
    });
    const files = Object.values(zip.files);
    ensure(files.length === metadata.size, "Duplicate or normalized ZIP paths. Cannot compare safely.");
    const result = new Map();
    let settingLines = 0;
    const crcTable = Array.from({ length: 256 }, (_, x) => {
      for (let j = 0; j < 8; j++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0);
      return x;
    });
    async function extract(file) {
      signal.throwIfAborted();
      if (file.dir) {
        ensure(file.name.endsWith("/") && metadata.get(file.name)?.length === 0, "Ambiguous ZIP directory path.");
        return;
      }
      ensure(file.name === file.unsafeOriginalName && !/^[\\/]|\\|[\x00-\x1f]/.test(file.name), "Ambiguous ZIP path.");
      const meta = metadata.get(file.name);
      ensure(meta, "Cannot verify this ZIP path.");
      const bytes = await unpack(file, meta, signal);
      let crc = 0xffffffff;
      for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
      ensure((crc ^ 0xffffffff) >>> 0 === meta.crc, "ZIP integrity check failed. Export this version again.");
      const peer = shared.get(file.name);
      let item = peer && equalBytes(peer.bytes, bytes) ? peer : resource(file.name, bytes);
      if (!peer) shared.set(file.name, item);
      if (item.settings) {
        settingLines += item.settings.length;
        if (settingLines > 80000) {
          item = { ...item, settings: undefined, issue: "Configuration index exceeds 80,000 entries. Review this file directly." };
        }
      }
      result.set(file.name, item);
    }
    // JSZip schedules a stream per entry. Bound simultaneous inflation
    // and share parsing only after both CRC and exact bytes agree.
    for (let i = 0; i < files.length; i += 8) {
      await Promise.all(files.slice(i, i + 8).map(extract));
    }
    ensure(result.size, "No files found in this ZIP.");
    // The file name can survive a copy or rename. Identify a design by
    // its bundle headers, never by its .iflw path or Origin-Bundle fields.
    const manifest = result
      .get("META-INF/MANIFEST.MF")
      ?.text?.split(/\r?\n\r?\n/, 1)[0]
      .replace(/\r?\n /g, "");
    const id = manifest?.match(/^Bundle-SymbolicName:[ \t]*([^;\r\n]+)/im)?.[1].trim();
    const version = manifest?.match(/^Bundle-Version:[ \t]*([^\r\n]+)/im)?.[1].trim();
    if (source.flow) {
      ensure(id && version, "SAP export has no verifiable bundle ID or version. No file comparison was performed.");
      ensure(id === source.flow.id, "SAP returned a different iFlow ID. Check the export.");
      ensure(
        version === source.version || (source.draft && /^\d+\.\d+\.\d+(?:[.-][\w.-]+)?$/.test(version)),
        source.revision && !source.revision.current && version === source.flow.savedVersion
          ? "SAP returned a different version (the current design). Historical files could not be verified."
          : "SAP returned a different version. Check the export."
      );
      ensure((manifest.match(/^Bundle-SymbolicName:/gim) || []).length === 1 && (manifest.match(/^Bundle-Version:/gim) || []).length === 1, "Ambiguous SAP bundle identity. No comparison performed.");
      ensure(
        [...result].some(([path, model]) => /\.iflw$/i.test(path) && model.bytes.length),
        "The SAP download is missing the iFlow model. No comparison performed."
      );
    }
    if (source.file && id && version) source.label = id + " · " + version + " · " + source.file.name;
    if (!id || !version) source.unverified = true;
    return result;
  }

  function resource(path, bytes) {
    const item = { bytes };
    if (bytes.length > 2 * mib) {
      item.issue = "Over 2 MiB. Compared exact bytes without rendering text.";
      return item;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error();
      item.text = text;
    } catch {
      item.issue = "Binary or non-UTF-8 content. Compared exact bytes.";
      return item;
    }
    if (item.text.length >= 80000) {
      let count = 1;
      for (let i = 0; i < item.text.length; i++) {
        const code = item.text.charCodeAt(i);
        if ((code === 10 || (code === 13 && item.text.charCodeAt(i + 1) !== 10)) && ++count > 80000) return { bytes, issue: "Over 80,000 lines. Compared exact bytes without rendering text." };
      }
    }
    if (/\.(?:iflw|xml|xsd|edmx|wsdl|xslt?|mmap|opmap|propdef)$/i.test(path)) {
      try {
        Object.assign(item, model(path, item.text));
      } catch (err) {
        item.issue = err instanceof ViewerError ? err.message : "Invalid XML. See the original text.";
      }
    } else if (/(^|\/)parameters\.prop(?:erties)?$/i.test(path)) {
      // Keep the original value including escapes. Do not flatten duplicate
      // names or guess the meaning of continuation lines.
      item.settings = item.text
        .split(/\r\n?|\n/)
        .filter((l) => l.trim() && !/^\s*[!#]/.test(l))
        .map((l) => "Parameter · " + l);
    }
    return item;
  }

  function model(path, text) {
    ensure(text.length <= mib, "XML over 1 MiB. See the original text.");
    ensure(!/<!DOCTYPE/i.test(text), "DTD content was not parsed. See the original text.");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    ensure(!doc.getElementsByTagNameNS("*", "parsererror").length, "Invalid XML. See the original text.");
    const flow = /\.iflw$/i.test(path);
    const focused = [],
      settings = [];
    const bpmn = "http://www.omg.org/spec/BPMN/20100524/MODEL";
    if (flow) ensure(doc.documentElement.namespaceURI === bpmn && doc.documentElement.localName === "definitions", "Unrecognized iFlow model. See the original text.");
    const lines = (s) => JSON.stringify(s);
    // A save may reorder the plane's shapes and edges, even for a single drag.
    // Sort only known, uniquely identified diagram siblings. Keep process order,
    // waypoint order, extension content and the original file intact.
    const diagram = bpmn.replace(/MODEL$/, "DI");
    // XML S excludes non-breaking spaces and other Unicode text.
    const hasText = (data) => /[^ \t\r\n]/.test(data);
    function children(node, preserve) {
      if (!flow || preserve || node.namespaceURI !== diagram || node.localName !== "BPMNPlane") return node.childNodes;
      const elements = [...node.children];
      const ids = new Set();
      for (const child of elements) {
        const id = child.getAttribute("id");
        if (!id || ids.has(id) || child.namespaceURI !== diagram || !["BPMNShape", "BPMNEdge"].includes(child.localName)) return node.childNodes;
        ids.add(id);
      }
      if ([...node.childNodes].some((c) => c.nodeType !== 1 && (c.nodeType !== 3 || hasText(c.data)))) return node.childNodes;
      return elements.sort((a, b) => (a.getAttribute("id") < b.getAttribute("id") ? -1 : 1));
    }
    // SAP rerouting can change the number of bends on a single edge. Collapse
    // only plain, typed DC points for classification, retaining both endpoints
    // and the complete focused and raw views. Unknown markup stays significant.
    const bends = new WeakSet();
    const omitted = new Set();
    const numeric = (s) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(Number(s));
    function plainPoint(p) {
      return p.localName === "waypoint" && p.namespaceURI === "http://www.omg.org/spec/DD/20100524/DI" && !p.hasChildNodes() &&
        p.attributes.length === 3 && numeric(p.getAttribute("x")) && numeric(p.getAttribute("y")) &&
        p.getAttributeNS("http://www.w3.org/2001/XMLSchema-instance", "type") === "dc:Point" &&
        p.lookupNamespaceURI("dc") === "http://www.omg.org/spec/DD/20100524/DC";
    }
    const generated = new Map();
    const occurrences = new Map();
    const identities = new Map();
    const savedSettings = new Map();
    const settingRuns = [];
    // SAP may reorder independent inputs when saving a diagram. Compare their
    // configuration by ID only. XML order remains visible and reviewable.
    function inputKind(node, parent, id) {
      if (!id || parent?.namespaceURI !== bpmn || identities.get(parent.getAttribute("id")) !== parent || identities.get(id) !== node) return;
      if (parent.localName === "collaboration" && node.localName === "messageFlow") {
        const from = identities.get(node.getAttribute("sourceRef"));
        const to = identities.get(node.getAttribute("targetRef"));
        if (from?.parentElement === parent && from.namespaceURI === bpmn && from.localName === "participant" && to?.namespaceURI === bpmn && to.localName === "startEvent") return "messageFlow";
        return;
      }
      if (parent.localName !== "process") return;
      if (node.localName === "startEvent") return "startEvent";
      if (node.localName !== "sequenceFlow") return;
      const source = identities.get(node.getAttribute("sourceRef"));
      if (source?.parentElement === parent && source.namespaceURI === bpmn && source.localName === "startEvent" && identities.get(node.getAttribute("targetRef"))?.parentElement === parent) return "sequenceFlow";
    }
    // Count decoded references too. Never suppress a change in a referenced ID.
    if (flow) {
      const scan = (v) => {
        for (const [id] of v.matchAll(/TimerEventDefinition_\d+|FormalExpression_SequenceFlow_\d+_\d{13}/g)) occurrences.set(id, (occurrences.get(id) || 0) + 1);
      };
      scan(doc.documentElement.textContent);
      for (const node of doc.getElementsByTagName("*")) {
        for (const attr of node.attributes) scan(attr.value);
        const id = node.getAttribute("id");
        if (id) identities.set(id, identities.has(id) ? null : node);
      }
    }
    // SAP may regenerate these two child IDs during Save. Bind their settings
    // to a unique BPMN owner, never to the changing number or to sibling order.
    function savedChild(node, parent, id) {
      if (parent?.namespaceURI !== bpmn || occurrences.get(id) !== 1) return false;
      const owner = parent.getAttribute("id");
      if (identities.get(owner) !== parent) return false;
      const timer = node.localName === "timerEventDefinition" && parent.localName === "startEvent" && /^TimerEventDefinition_\d+$/.test(id);
      const condition = node.localName === "conditionExpression" && parent.localName === "sequenceFlow" && /^FormalExpression_SequenceFlow_\d+_\d{13}$/.test(id) && id === "FormalExpression_" + owner + "_" + id.slice(-13);
      if (!timer && !condition) return false;
      for (const other of parent.children) if (other !== node && other.localName === node.localName) return false;
      return true;
    }
    let count = 0,
      geometry = 0;
    function walk(node, depth, preserve) {
      ensure(depth < 96 && ++count < 40000, "Complex XML. See the original text.");
      if (node.nodeType !== 1) {
        if (node.nodeType === 3 && !preserve && !hasText(node.data)) return;
        focused.push(node.nodeType === 3 ? "text " + lines(node.data) : new XMLSerializer().serializeToString(node));
        return;
      }
      const tag = node.localName;
      const parent = node.parentElement;
      let block;
      const graphical = flow && parent?.namespaceURI === diagram;
      const bounds = graphical && ["BPMNShape", "BPMNLabel"].includes(parent.localName) && tag === "Bounds" && node.namespaceURI === "http://www.omg.org/spec/DD/20100524/DC";
      const waypoint = graphical && parent.localName === "BPMNEdge" && tag === "waypoint" && node.namespaceURI === "http://www.omg.org/spec/DD/20100524/DI";
      const attrs = [];
      for (const a of node.attributes) {
        if (!a.namespaceURI && ((bounds && ["x", "y", "width", "height"].includes(a.name)) || (waypoint && ["x", "y"].includes(a.name))) && numeric(a.value)) {
          // Ignore only the value. A missing or renamed attribute is still a structural change.
          attrs.push(a.name + "=<coordinate>");
          geometry++;
          continue;
        }
        attrs.push(a.name + "=" + lines(a.value));
      }
      focused.push("<" + [node.nodeName, ...attrs.sort()].join(" ") + ">");
      if (flow && node.namespaceURI === bpmn && node.hasAttribute("id")) {
        const props = [];
        for (const ext of node.children) {
          if (ext.localName !== "extensionElements") continue;
          for (const prop of ext.children) {
            if (prop.localName !== "property") continue;
            const key = [...prop.children].find((c) => c.localName === "key")?.textContent;
            const value = [...prop.children].find((c) => c.localName === "value");
            if (key && value) props.push([key, value.textContent]);
          }
        }
        const type = props.find(([k]) => k === "activityType")?.[1];
        const adapter = props.find(([k]) => k === "ComponentType" || k === "adapterType")?.[1];
        const variant = props.find(([k]) => k === "cmdVariantUri")?.[1];
        const modifier = tag === "callActivity" && (/^ContentModifier$/i.test(type) || (type === "Enricher" && /^ctype::FlowstepVariant\/cname::Enricher(?:\/|$)/.test(variant)));
        const group = modifier ? "Content Modifier" : tag === "messageFlow" && adapter ? "Adapter" : "Component";
        const id = node.getAttribute("id");
        const kind = !preserve && inputKind(node, parent, id);
        if (kind) {
          let run = settingRuns.at(-1);
          if (run?.last !== node.previousElementSibling || run?.kind !== kind) {
            run = { kind, blocks: [] };
            settingRuns.push(run);
          }
          block = { id, start: settings.length };
          run.blocks.push(block);
          run.last = node;
        }
        const saved = savedChild(node, parent, id);
        const keyId = saved ? parent.getAttribute("id") + " / " + tag : id;
        const prefix = group + " · " + (node.getAttribute("name") || type || tag) + " [";
        const label = prefix + id + "]";
        const start = settings.length;
        ensure((prefix.length + Math.max(id.length, keyId.length) + 1) * (props.length + 4) < 2 * mib, "Complex component labels. See the original text.");
        if (saved) generated.set(focused.length - 1, id);
        settings.push(label + " · " + tag);
        if (tag === "conditionExpression" && !node.children.length) settings.push(label + " · expression = " + lines(node.textContent));
        for (const k of ["sourceRef", "targetRef", "implementation"]) if (node.hasAttribute(k)) settings.push(label + " · " + k + " = " + lines(node.getAttribute(k)));
        for (const [key, value] of props) settings.push(label + " · " + key + " = " + lines(value));
        if (saved) savedSettings.set(keyId, { start, end: settings.length, prefix, offset: label.length });
      }
      const keep = preserve || node.getAttribute("xml:space") === "preserve" || !node.children.length || [...node.childNodes].some((n) => n.nodeType === 4 || (n.nodeType === 3 && hasText(n.data)));
      if (flow && !keep && node.namespaceURI === diagram && tag === "BPMNEdge" && node.childElementCount > 2) {
        const points = [...node.children];
        if (points.every(plainPoint) && [...node.childNodes].every((n) => n.nodeType === 1 || n.nodeType === 3)) {
          for (let i = 1; i < points.length - 1; i++) bends.add(points[i]);
        }
      }
      if (bends.has(node)) {
        omitted.add(focused.length - 1);
        omitted.add(focused.length);
      }
      for (const child of children(node, keep)) walk(child, depth + 1, keep);
      if (block) block.end = settings.length;
      focused.push("</" + node.nodeName + ">");
    }
    for (const child of doc.childNodes) walk(child, 0, false);
    const result = { focused: focused.join("\n"), geometry, settings: flow ? settings : undefined };
    if (savedSettings.size) result.savedSettings = savedSettings;
    const runs = settingRuns.filter((run) => run.blocks.length > 1).map((run) => run.blocks);
    if (runs.length) result.settingRuns = runs;
    if (generated.size || omitted.size) {
      for (const [index, id] of generated) focused[index] = focused[index].replace(' id="' + id + '"', " id=<generated>");
      result.saveShape = (omitted.size ? focused.filter((_, i) => !omitted.has(i)) : focused).join("\n");
    }
    return result;
  }

  function sameSaveShape(a, b) {
    return a?.focused && b?.focused && (a.saveShape ?? a.focused) === (b.saveShape ?? b.focused);
  }

  function compare(left, right) {
    const files = [];
    for (const path of new Set([...left.keys(), ...right.keys()])) {
      const a = left.get(path),
        b = right.get(path);
      const status = !a ? "Added" : !b ? "Deleted" : equalBytes(a.bytes, b.bytes) ? "Unchanged" : "Modified";
      const issue = [a?.issue && "Left · " + a.issue, b?.issue && "Right · " + b.issue].filter(Boolean).join("  ");
      const focusSame = status === "Modified" && a.focused !== undefined && a.focused === b.focused;
      const note = focusSame
        ? "Same focused XML · review raw formatting or layout"
        : status === "Modified" && sameSaveShape(a, b)
          ? "Only known save or layout patterns differ. Review raw XML."
          : status === "Modified" && a.text !== undefined && b.text !== undefined && a.text.replace(/\r\n?/g, "\n") === b.text.replace(/\r\n?/g, "\n")
            ? "Line endings differ"
            : "";
      files.push({ path, a, b, status, issue, note });
    }
    const rank = (f) => (f.issue ? 3 : f.note ? 2 : /\.(?:iflw|groovy|mmap|xslt?|prop)$/i.test(f.path) ? 0 : 1);
    return files.sort((a, b) => categories.indexOf(a.status) - categories.indexOf(b.status) || rank(a) - rank(b) || a.path.localeCompare(b.path));
  }

  // Use the diff provider already bundled for Inline Trace. Never infer
  // equality from its output if blocks overlap or alignment is incomplete.
  function align(a, b) {
    const rows = [];
    let i = 0,
      j = 0;
    function add(x, y) {
      const left = x ? a[i++] : undefined,
        right = y ? b[j++] : undefined;
      rows.push({ left, right, l: x ? i : null, r: y ? j : null, changed: left !== right });
    }
    function until(x, y) {
      while (i < x || j < y) add(i < x, j < y);
    }
    const coarse = () => {
      rows.length = 0;
      i = j = 0;
      until(a.length, b.length);
      return { rows, coarse: true };
    };
    if (!a.length || !b.length) {
      until(a.length, b.length);
      return { rows };
    }
    // Trim identical edges before applying the budget. A single inserted
    // line must not turn a large identical suffix into thousands of edits.
    let start = 0,
      end = 0;
    const min = Math.min(a.length, b.length);
    while (start < min && a[start] === b[start]) start++;
    while (end < min - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
    until(start, start);
    const x = a.slice(start, a.length - end),
      y = b.slice(start, b.length - end);
    if (!x.length || !y.length || (x.length === 1 && y.length === 1)) {
      until(a.length - end, b.length - end);
      until(a.length, b.length);
      return { rows };
    }
    if (x.length + y.length > 24000 || x.some((line) => line.length > 12000) || y.some((line) => line.length > 12000)) {
      until(a.length - end, b.length - end);
      until(a.length, b.length);
      return { rows, coarse: true };
    }
    try {
      const provider = new (ace.require("ace/ext/diff").DiffProvider)();
      const chunks = provider.compute(x, y, { ignoreTrimWhitespace: false, maxComputationTimeMs: 180 });
      for (const chunk of chunks) {
        const old = chunk.old,
          next = chunk.new;
        if (start + old.start.row < i || start + next.start.row < j || old.end.row > x.length || next.end.row > y.length) return coarse();
        until(start + old.start.row, start + next.start.row);
        until(start + old.end.row, start + next.end.row);
      }
      until(a.length - end, b.length - end);
      until(a.length, b.length);
      return { rows };
    } catch {
      return coarse();
    }
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function named(tag, label) {
    const node = el(tag);
    node.setAttribute("aria-label", label);
    return node;
  }
  function button(label, fn, cls = "") {
    const b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function choices(select, values) {
    select.replaceChildren(
      ...values.map(([value, label, disabled]) => {
        const opt = el("option", "", label);
        opt.value = value;
        opt.disabled = !!disabled;
        return opt;
      })
    );
  }
  // Some IMEs end with a final input, others only send compositionend.
  function onSearch(field, update, pause) {
    let pending;
    field.addEventListener("compositionstart", () => {
      clearTimeout(pending);
      pause?.();
    });
    field.addEventListener("input", (event) => {
      clearTimeout(pending);
      if (!event.isComposing) update();
    });
    field.addEventListener("compositionend", () => {
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (field.isConnected) update();
      }, 0);
    });
  }
  function search(label) {
    const input = named("input", label);
    input.placeholder = label;
    input.type = "search";
    input.setAttribute("aria-keyshortcuts", "Escape");
    input.title = "Esc clears the search";
    input.autocomplete = "off";
    input.spellcheck = false;
    return input;
  }
  function linesOf(item, mode) {
    if (!item) return [];
    if (mode === "settings") return item.settings || [];
    if (item.text === undefined) return ["[" + item.bytes.length.toLocaleString() + " bytes]"];
    if (mode === "focused" && item.focused !== undefined) return item.focused.split("\n");
    // Make line-ending and byte-order changes visible even for one-line files.
    return item.text
      .replace(/^\uFEFF/, "⟦BOM⟧")
      .replace(/\r\n/g, "⟦CRLF⟧\n")
      .replace(/\r/g, "⟦CR⟧\n")
      .split("\n");
  }

  // Separate this view from file diffs. A change in a comment is no evidence of a code change.
  function reviewRecords(host, flow, rows, from, to) {
    const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (from > to) range.reverse();
    const tools = el("div", "iflowDiffViewer-tools");
    const summary = el("strong", "iflowDiffViewer-summary");
    const panel = el("section", "iflowDiffViewer-panel iflowDiffViewer-records");
    panel.setAttribute("aria-label", "Version records only");
    const query = search("Search version records");
    const title = el("strong", "", flow + " · " + rows[from].display + " → " + rows[to].display + " ·");
    tools.append(title, summary, query);
    const list = el("ol", "iflowDiffViewer-log");
    list.tabIndex = 0;
    panel.append(el("div", "iflowDiffViewer-availability", "Version records only · Saved comments, authors and local times. File changes cannot be inferred from these records."), list);
    function draw() {
      const term = query.value.trim().toLowerCase();
      const matches = term ? range.filter((r) => r.search.includes(term)) : range;
      let shown = 0;
      const next = el("li", "iflowDiffViewer-empty");
      const more = button("", append);
      next.append(more);
      function append() {
        const fragment = document.createDocumentFragment();
        const end = Math.min(matches.length, shown + 50);
        for (; shown < end; shown++) {
          const r = matches[shown];
          const item = el("li", "iflowDiffViewer-event");
          const role = r === rows[from] ? "Baseline" : r === rows[to] ? "Target" : "";
          if (role) item.classList.add("iflowDiffViewer-selected");
          item.append(el("strong", "", r.id + (role ? " · " + role : "")), el("small", "", "Revision " + r.number + " · " + r.date + " · " + r.author), el("div", "", r.comment || "No comment"));
          fragment.append(item);
        }
        if (!shown) fragment.append(el("li", "iflowDiffViewer-empty", "No matching records in this range."));
        list.insertBefore(fragment, next);
        if (shown === matches.length) next.remove();
        else more.textContent = "Show more · " + (matches.length - shown) + " remaining";
      }
      summary.textContent = (term ? matches.length + " of " : "") + range.length + " saved versions";
      list.replaceChildren(next);
      append();
      list.scrollTop = 0;
    }
    onSearch(query, draw);
    host.replaceChildren(tools, panel);
    draw();
  }

  function review(host, files, labels, partial, deployment = false) {
    const tools = el("div", "iflowDiffViewer-tools"),
      list = el("nav", "iflowDiffViewer-list"),
      panel = el("div", "iflowDiffViewer-panel");
    const query = search(partial ? "Search model" : "Search files or text");
    const filter = named("select", "File status");
    const view = named("select", "Comparison view");
    const statuses = deployment ? [...categories, "Runtime only", "Design only"] : categories;
    const counts = new Map();
    for (const file of files) counts.set(file.status, (counts.get(file.status) || 0) + 1);
    const count = (kind) => counts.get(kind) || 0;
    const changes = files.length - count("Unchanged");
    const noun = partial ? "sections" : "files";
    // A compiled runtime JAR may have no text preview even when all sources agree.
    const issueLabel = deployment ? "Limited preview" : "Review needed";
    const warnings = files.filter((f) => f.issue).length;
    const fileFilters = [
      ["all", "All " + noun + " (" + files.length + ")"],
      ["changes", "All changes (" + changes + ")"],
      ...statuses.map((s) => [s, s + " (" + count(s) + ")"]),
      ["issues", issueLabel + " (" + warnings + ")"],
    ];
    choices(filter, fileFilters);
    const models = ["a", "b"].map((side) => files.filter((file) => file[side] && /\.iflw$/i.test(file.path)));
    const pair = models.every((entries) => entries.length === 1) && models[0][0] !== models[1][0];
    const modelFiles = pair
      ? [{ ...compare(new Map([["Flow model", models[0][0].a]]), new Map([["Flow model", models[1][0].b]]))[0], path: models[0][0].path.split("/").pop() + " ⇄ " + models[1][0].path.split("/").pop() }]
      : [];
    choices(view, [["focused", "Focused XML"], ["raw", "Raw files"], ["settings", "Configuration"], ...(pair ? [["model", "Flow models"]] : [])]);
    if (partial) {
      view.hidden = true;
      view.value = "raw";
    }
    const summary = el("strong", "iflowDiffViewer-summary", changes + " changed · " + files.length + " " + noun);

    const quick = el("div", "iflowDiffViewer-quick");
    quick.setAttribute("role", "group");
    quick.setAttribute("aria-label", "Quick filters");
    const quickButtons = [];
    for (const [value, name] of [["changes", "Changes"], ...categories.map((name) => [name, name])]) {
      const total = value === "changes" ? changes : count(value);
      if (!total) continue;
      const action = button(
        name + " " + total,
        () => {
          filter.value = filter.value === value ? "all" : value;
          draw();
        },
        "iflowDiffViewer-quick-btn iflowDiffViewer-" + value
      );
      quickButtons.push([value, action]);
      quick.append(action);
    }
    const category = named("select", "Change category");
    if (deployment) {
      const totals = new Map();
      for (const file of files) totals.set(file.category, (totals.get(file.category) || 0) + 1);
      const total = (name) => totals.get(name) || 0;
      const types = deploymentCategories;
      choices(category, [["", "All categories"], ...types.map((t) => [t, t + " (" + total(t) + ")"])]);
      summary.textContent = total("Source") + (total("Source") === 1 ? " source change · " : " source changes · ") + total("Review") + " to review";
      if (total("Configuration")) summary.textContent += " · configured override";
      summary.title = "Review counts unclassified file changes. Check externalized parameters separately. Limited preview covers all files, including compiled runtime archives. Source changes may include SAP rewrites.";
      tools.append(category);
      filter.value = changes ? "changes" : "all";
      quick.replaceChildren();
    }
    tools.append(summary, quick, query, filter, view);
    if (warnings && !deployment)
      tools.append(
        button(
          warnings + " to review",
          () => {
            choices(filter, fileFilters);
            filter.disabled = false;
            filter.value = "issues";
            view.value = "raw";
            query.value = "";
            draw();
          },
          "iflowDiffViewer-warning"
        )
      );
    const body = el("div", "iflowDiffViewer-body");
    list.setAttribute("aria-label", "Resources");
    body.append(list, panel);
    host.replaceChildren(tools, body);

    // Normalize only paired, independently verified children. A one-sided
    // reference or ambiguity must leave both original IDs in Configuration.
    function configurationRows(item, peer) {
      const paired = item?.savedSettings && peer?.savedSettings;
      if (!item?.settings || (!paired && !item.settingRuns)) return item?.settings;
      const rows = item.settings.slice();
      for (const [key, { start, end, prefix, offset }] of paired ? item.savedSettings : []) {
        if (!peer.savedSettings.has(key)) continue;
        const label = prefix + key + "]";
        for (let i = start; i < end; i++) rows[i] = label + rows[i].slice(offset);
      }
      for (const run of item.settingRuns || []) {
        const start = run[0].start;
        const copy = rows.slice(start, run.at(-1).end);
        let cursor = start;
        for (const block of [...run].sort((a, b) => a.id < b.id ? -1 : 1)) {
          for (let i = block.start; i < block.end; i++) rows[cursor++] = copy[i - start];
        }
      }
      return rows;
    }
    function config(side) {
      const map = new Map();
      for (const file of files) {
        if (deployment && !file.path.startsWith("src/main/resources/")) continue;
        const peer = side === "a" ? "b" : "a";
        const values = configurationRows(file[side], file[peer] || modelFiles[0]?.[peer]);
        if (!values) continue;
        for (const value of values) {
          const key = value.slice(0, value.indexOf(" · "));
          if (!map.has(key)) map.set(key, []);
          map.get(key).push(value);
        }
      }
      return map;
    }
    let groups;
    function groupSettings() {
      const configA = config("a"),
        configB = config("b");
      return ["Component", "Adapter", "Content Modifier", "Parameter"]
        .map((path) => {
          const group = (source) => ({ settings: source.get(path) || [] });
          const a = group(configA),
            b = group(configB);
          const status = !a.settings.length ? "Added" : !b.settings.length ? "Deleted" : a.settings.length === b.settings.length && a.settings.every((line, i) => line === b.settings[i]) ? "Unchanged" : "Modified";
          return { path, a, b, status };
        })
        .filter((g) => g.a.settings.length || g.b.settings.length);
    }
    let lastFile, lastMode, alignment;
    const index = new WeakMap();
    function matches(item, term) {
      if (!item) return false;
      if (!index.has(item)) index.set(item, (item.text ?? item.settings?.join("\n") ?? "").toLowerCase());
      return index.get(item).includes(term);
    }
    // A cross-path pair is a reading aid, never an extra archive change.
    // Keep both original paths individually available under the normal filters.
    const paired = deployment ? null : modelFiles[0];
    const selected = { files: paired, settings: null, model: null };
    function draw() {
      if (!host.contains(tools)) return;
      clearTimeout(debounce);
      debounce = null;
      const mode = view.value;
      const key = mode === "settings" || mode === "model" ? mode : "files";
      quick.hidden = deployment || key !== "files";
      category.hidden = key !== "files";
      if (key === "settings") groups ??= groupSettings();
      const term = query.value.trim().toLowerCase();
      const scope = filter.value;
      for (const [value, action] of quickButtons) action.setAttribute("aria-pressed", String(scope === value));
      const options = (key === "settings" ? groups : key === "model" ? modelFiles : files).filter((f) => {
        if (key === "files" && category.value && category.value !== f.category) return false;
        if ((scope === "changes" && f.status === "Unchanged") || (scope === "issues" && !f.issue) || (statuses.includes(scope) && scope !== f.status)) return false;
        return !term || f.path.toLowerCase().includes(term) || matches(f.a, term) || matches(f.b, term);
      });
      const showPair = paired && key === "files" && (scope === "all" || scope === "changes") &&
        (!term || models.some(([file]) => options.includes(file)));
      const active = showPair && selected.files === paired ? paired : options.includes(selected[key]) ? selected[key] : options[0];
      list.replaceChildren(el("div", "iflowDiffViewer-kicker", (key === "settings" ? "Groups" : "Resources") + " · " + options.length));
      if (partial) list.append(el("p", "iflowDiffViewer-help", "Current workspace fields only. No scripts, mappings or complete adapter settings."));
      if (key === "settings") list.append(el("p", "iflowDiffViewer-help", "Independent inputs are matched by ID. Check raw files for XML order and other changes."));
      if (key === "model") list.append(el("p", "iflowDiffViewer-help", "One .iflw per side. Compared across different paths. See Raw files for original paths."));
      if (!active) {
        const empty = el("div", "iflowDiffViewer-empty", key === "settings" && !groups.length ? "No recognized configuration. Check the raw files." : "No matches. Clear the search or change the filter.");
        empty.append(
          button("Reset filters", () => {
            query.value = "";
            filter.value = "all";
            category.value = "";
            draw();
          })
        );
        panel.replaceChildren(empty);
        return;
      }
      function select(f, btn, explicit = true) {
        if (explicit || !paired || key !== "files") selected[key] = f;
        list.querySelector("[aria-current]")?.removeAttribute("aria-current");
        btn.setAttribute("aria-current", "true");
        const actual = mode === "model" ? "focused" : mode;
        if (lastFile !== f || lastMode !== actual) {
          lastFile = f;
          lastMode = actual;
          alignment = align(linesOf(f.a, actual), linesOf(f.b, actual));
        }
        showFile(panel, f, labels, actual, term, alignment, () => {
          if (mode === "model" && paired) selected.files = paired;
          view.value = "raw";
          view.onchange();
        });
      }
      const fragment = document.createDocumentFragment();
      let activeButton;
      if (showPair) {
        const shortcut = button("", () => select(paired, shortcut), "iflowDiffViewer-pair");
        shortcut.title = paired.path;
        shortcut.append(el("strong", "", "Flow models"), el("small", "", "Compare across paths · Original files below"));
        fragment.append(shortcut);
        if (active === paired) activeButton = shortcut;
      }
      const folders = new Map();
      for (const file of options) {
        const btn = button("", () => select(file, btn), "iflowDiffViewer-file");
        btn.title = file.path;
        const name = el("strong", "", file.path.split("/").at(-1));
        const directory = file.path.slice(0, file.path.lastIndexOf("/") + 1);
        const tag = el("span", "iflowDiffViewer-tag iflowDiffViewer-" + file.status.replace(" ", "-"), file.status);
        btn.append(name, tag);
        let parent = fragment;
        if (file.category) {
          btn.append(el("small", "", file.category));
          if (directory) {
            if (!folders.has(directory)) {
              const folder = el("details", "iflowDiffViewer-folder");
              folder.open = true;
              const heading = el("summary");
              for (const part of directory.slice(0, -1).split("/")) heading.append(part + "/", el("wbr"));
              folder.append(heading);
              folders.set(directory, folder);
              fragment.append(folder);
            }
            parent = folders.get(directory);
          }
        } else if (directory) btn.append(el("small", "", directory));
        if (file.note || file.issue) btn.append(el("small", "iflowDiffViewer-warning", file.issue ? issueLabel : file.note));
        parent.append(btn);
        if (active === file) activeButton = btn;
      }
      list.append(fragment);
      select(active, activeButton, false);
      list.scrollTop = Math.max(0, activeButton.offsetTop - list.clientHeight / 2);
    }
    let debounce;
    function pauseSearch() {
      clearTimeout(debounce);
      debounce = null;
    }
    onSearch(query, () => {
      pauseSearch();
      debounce = setTimeout(draw, 80);
    }, pauseSearch);
    query.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (debounce) {
          clearTimeout(debounce);
          debounce = null;
          draw();
        } else panel.querySelector(e.shiftKey ? ".iflowDiffViewer-prev" : ".iflowDiffViewer-next")?.click();
      }
    };
    category.onchange = () => {
      filter.value = "all";
      draw();
    };
    filter.onchange = () => {
      if (["Unchanged", "all", "issues"].includes(filter.value) ||
          (category.value && !files.some((f) => f.category === category.value && f.status === filter.value) && filter.value !== "changes")) category.value = "";
      draw();
    };
    view.onchange = () => {
      filter.disabled = view.value === "model";
      if (filter.disabled) choices(filter, [["all", "Model pair"]]);
      else if (view.value === "settings") {
        choices(filter, [
          ["all", "All groups"],
          ["changes", "Changed groups"],
        ]);
      } else if (filter.options.length <= 2) {
        choices(filter, fileFilters);
      }
      draw();
    };
    draw();
  }

  function showFile(panel, file, labels, mode, term, alignment, raw) {
    const { rows, coarse } = alignment;
    const header = el("div", "iflowDiffViewer-title");
    const name = el("strong", "", file.path);
    name.title = file.path;
    const prev = button("↑ Previous", () => go(-1), "iflowDiffViewer-prev"),
      next = button("Next ↓", () => go(1), "iflowDiffViewer-next");
    const where = el("span", "iflowDiffViewer-position");
    header.append(name, where, prev, next);
    const note = el("div", "iflowDiffViewer-note");
    const messages = [
      file.category === "Configuration"
        ? "Runtime matches Configure. The saved design contains different defaults. Review Externalized parameters."
        : file.category === "Review"
          ? "Uncertain origin. Inspect raw differences."
          : file.category === "Packaging"
            ? "Runtime packaging or byte-identical copy. Not a source deletion."
            : file.category === "Metadata"
              ? "Archive metadata. Review version and generated fields separately."
              : file.category === "Save / layout"
                ? "Formatting, layout, generated ID or timestamp. Check raw files."
                : file.category === "Source"
                  ? "Source content differs. SAP may also rewrite files on save."
                  : "",
      file.issue,
      file.note,
    ];
    if (mode === "focused" && (file.a?.focused !== undefined || file.b?.focused !== undefined)) messages.push("XML formatting normalized. BPMN coordinates hidden. Diagram order normalized where possible.");
    if (coarse) messages.push("Large file · aligned by line number. Insertions may shift later lines.");
    else if (rows.length > 12000) messages.push("Large file · paged view. Jump to changes or use the line controls below.");
    if (!rows.some((r) => r.changed) && file.status === "Modified" && !file.issue && !file.note) messages.push("Original bytes differ. See Raw files.");
    note.textContent = messages.filter(Boolean).join("  ");
    note.hidden = !note.textContent;
    const columns = el("div", "iflowDiffViewer-columns");
    for (const [i, label] of labels.entries()) {
      const title = el("strong", "", (i ? "Right" : "Left") + " · " + label);
      title.title = title.textContent;
      columns.append(title);
    }
    const code = el("div", "iflowDiffViewer-code");
    code.tabIndex = 0;
    const paging = el("div", "iflowDiffViewer-paging");
    panel.replaceChildren(header, note, columns, code, paging);
    const matches = [],
      blocks = [];
    for (const [i, row] of rows.entries()) {
      if (row.changed && !rows[i - 1]?.changed) blocks.push(i);
      if (term && [row.left, row.right].some((line) => line?.toLowerCase().includes(term))) matches.push(i);
    }
    const points = matches.length ? matches : blocks;
    if (mode === "focused" && (file.a?.focused !== undefined || file.b?.focused !== undefined)) {
      if (term && !matches.length && !file.path.toLowerCase().includes(term)) note.append(" Search text is only in the original file.");
      note.append(button("Show raw files", raw));
    }
    const size = 180;
    let index = 0,
      page = 0,
      rendered = -1;
    function cell(n, value, tone, other) {
      const box = el("div", "iflowDiffViewer-cell " + tone);
      const text = el("code");
      const at = term ? value?.toLowerCase().indexOf(term) : -1;
      if (at >= 0) text.append(value.slice(0, at), el("mark", "", value.slice(at, at + term.length)), value.slice(at + term.length));
      else if (tone && other != null && value?.length && value.length < 12000 && other.length < 12000) {
        const current = Array.from(value),
          peer = Array.from(other);
        let start = 0,
          end = 0;
        while (start < Math.min(current.length, peer.length) && current[start] === peer[start]) start++;
        while (end < Math.min(current.length, peer.length) - start && current.at(-end - 1) === peer.at(-end - 1)) end++;
        const stop = current.length - end;
        text.append(current.slice(0, start).join(""), el("b", "iflowDiffViewer-edit", current.slice(start, stop).join("")), current.slice(stop).join(""));
      } else text.textContent = value ?? "";
      const sign = tone === "iflowDiffViewer-plus" ? "+" : tone === "iflowDiffViewer-minus" ? "−" : "";
      box.append(el("span", "", n == null ? "" : sign + String(n)), text);
      return box;
    }
    function render(target) {
      const offset = page * size;
      if (rendered !== page) {
        rendered = page;
        const fragment = document.createDocumentFragment();
        for (let i = offset; i < Math.min(rows.length, offset + size); i++) {
          const r = rows[i];
          const row = el("div", "iflowDiffViewer-line" + (target === i ? " iflowDiffViewer-here" : ""));
          row.append(cell(r.l, r.left, r.changed && r.l ? "iflowDiffViewer-minus" : "", r.right), cell(r.r, r.right, r.changed && r.r ? "iflowDiffViewer-plus" : "", r.left));
          fragment.append(row);
        }
        code.replaceChildren(fragment);
      } else {
        code.querySelector(".iflowDiffViewer-here")?.classList.remove("iflowDiffViewer-here");
        if (target != null) code.children[target - offset]?.classList.add("iflowDiffViewer-here");
      }
      code.scrollTop = 0;
      const hit = code.querySelector(".iflowDiffViewer-here");
      if (hit) code.scrollTop = Math.max(0, hit.offsetTop - code.clientHeight / 3);
      where.textContent = points.length
        ? (target == null ? "" : index + 1 + " / ") + points.length + (matches.length ? " hits" : " changes")
        : file.status === "Modified"
          ? file.issue
            ? "Bytes differ"
            : "Same in this view"
          : "No text changes";
      prev.disabled = next.disabled = points.length === 0;
      paging.hidden = rows.length <= size;
      if (!paging.hidden) {
        const earlier = button("Previous lines", () => {
          page--;
          render();
        });
        const later = button("More lines", () => {
          page++;
          render();
        });
        earlier.disabled = page === 0;
        later.disabled = offset + size >= rows.length;
        paging.replaceChildren(earlier, el("span", "", offset + 1 + "–" + Math.min(offset + size, rows.length) + " of " + rows.length), later);
      }
    }
    function go(delta) {
      if (!points.length) return;
      index = (index + delta + points.length) % points.length;
      page = Math.floor(points[index] / size);
      render(points[index]);
    }
    code.onkeydown = (e) => {
      if (e.key === "F7") {
        e.preventDefault();
        e.stopPropagation();
        go(e.shiftKey ? -1 : 1);
      }
    };
    prev.title = "Previous change or match (Shift+F7 in code)";
    next.title = "Next change or match (F7 in code)";
    if (points.length) go(0);
    else render();
  }

  // A saved label may be reused while the dialog stays open. Bundle-Version
  // alone cannot distinguish the new save from the one originally selected.
  // Re-read once per affected iFlow, without updating the picker behind the user.
  async function verifyRevisions(sources, signal) {
    const groups = new Map();
    for (const { flow, revision } of sources) {
      if (!flow) continue;
      const key = flow.workspace + "/" + segment(flow.key);
      if (!groups.has(key)) groups.set(key, { flow, selected: [] });
      groups.get(key).selected.push(revision);
    }
    const remote = [...groups.values()];
    if (!remote.length) return;
    const token = await read(cpihTenantBase() + "/api/1.0/user", signal, "token");
    await Promise.all(
      remote.map(async ({ flow, selected }) => {
        const { rows } = await readHistory(flow, signal, token);
        for (const rev of selected) {
          const found = rows.find((r) => r.number === rev.number);
          ensure(
            found && found.ambiguous === rev.ambiguous && (!found.ambiguous || pinnedCurrent(flow, found)) && found.id === rev.id && found.created === rev.created && found.current === rev.current,
            "Version history changed during comparison. Refresh and select the revisions again."
          );
        }
      })
    );
  }

  function sameSource(a, b) {
    return a.file
      ? a.file === b.file
      : a.flow.id === b.flow?.id &&
          a.flow.key === b.flow.key &&
          a.flow.entity === b.flow.entity &&
          a.flow.workspaceEntity === b.flow.workspaceEntity &&
          a.flow.workspace === b.flow.workspace &&
          a.version === b.version &&
          a.revision?.number === b.revision?.number &&
          a.revision?.created === b.revision?.created &&
          a.revision?.current === b.revision?.current;
  }

  async function loadPair(sources, signal, currentOnly, localCache, service) {
    const same = sameSource(...sources);
    const shared = new Map();
    for (const file of localCache.keys()) if (!sources.some((s) => s.file === file)) localCache.delete(file);
    async function load(source) {
      if (currentOnly) return currentModel(source, signal);
      const cached = localCache.get(source.file);
      if (cached) {
        source.label = cached.label;
        source.unverified = cached.unverified;
        return cached.files;
      }
      const files = await archive(source, signal, shared, service);
      signal.throwIfAborted();
      if (source.file) localCache.set(source.file, { files, label: source.label, unverified: source.unverified });
      return files;
    }
    const tasks = sources.map((source, i) =>
      i && same
        ? null
        : load(source).catch((err) => {
            const revision = source.revision;
            const which = revision ? " · " + revision.display + " · " : " · ";
            const detail = err.status === 404 && revision && !revision.current ? "Historical design unavailable (HTTP 404). SAP may serve only the current version." : explain(err);
            throw new ViewerError((i ? "Right" : "Left") + which + detail);
          })
    );
    const [a, b] = await Promise.all(tasks);
    signal.throwIfAborted();
    // SAP can save a new technical revision under the same label during
    // either concurrent read. Check current exports and models as well.
    await verifyRevisions(sources, signal);
    signal.throwIfAborted();
    if (same) sources[1].label = sources[0].label;
    return compare(a, b || a);
  }

  function makeSide(index, viewer) {
    const { helper, partial, refresh, findRevision, clear, checkService, syncHistory, sides } = viewer;
    const node = el("fieldset", "iflowDiffViewer-source");
    const title = el("legend");
    const pick = el("select");
    choices(pick, [
      ["tenant", "SAP tenant"],
      ["zip", "Local ZIP"],
    ]);
    const pkg = el("select"),
      flow = el("select"),
      version = el("select");
    const upload = el("input");
    upload.type = "file";
    upload.accept = ".zip,application/zip";
    const versions = el("select");
    let library = [];
    versions.hidden = true;
    versions.onchange = () => show("Selected export · " + library[versions.value].name);
    function field(name, control, wide = false) {
      const label = el("label", wide ? "iflowDiffViewer-field iflowDiffViewer-wide" : "iflowDiffViewer-field");
      label.append(el("span", "", name), control);
      return label;
    }
    const packageField = field("Package", pkg, true);
    const flowField = field("iFlow", flow, true);
    const versionField = field("Version", version);
    const uploadField = field("iFlow ZIP", upload, true);
    const libraryField = field("Available exports", versions, true);
    libraryField.hidden = uploadField.hidden = true;
    const find = search("Find package or iFlow");
    const matches = el("span", "iflowDiffViewer-help");
    const findBar = el("div", "iflowDiffViewer-find");
    findBar.append(find, matches);
    findBar.hidden = true;
    const findBtn = button("Find", () => {
      findBar.hidden = !findBar.hidden;
      clearFind();
      if (!findBar.hidden) find.focus();
    });
    function clearFind() {
      find.value = "";
      for (const select of [pkg, flow]) for (const opt of select.options) opt.hidden = false;
      matches.textContent = "Search by name or technical ID";
    }
    function findOptions() {
      const term = find.value.trim().toLowerCase();
      if (!term) {
        clearFind();
        return [];
      }
      const hits = [];
      for (const select of [pkg, flow]) {
        for (const opt of select.options) {
          if (!opt.value || opt.disabled) continue;
          opt.hidden = !opt.text.toLowerCase().includes(term);
          if (!opt.hidden) hits.push([select, opt]);
        }
      }
      matches.textContent = hits.length === 1 ? "Enter to select " + hits[0][1].text : hits.length ? hits.length + " matches in the lists" : "No match in packages or this package’s iFlows";
      return hits;
    }
    onSearch(find, findOptions);
    find.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const hits = findOptions();
        if (hits.length !== 1) return;
        const [select, opt] = hits[0];
        select.value = opt.value;
        select.onchange();
        select.focus();
      }
    };
    const message = el("div", "iflowDiffViewer-help");
    const retry = button("Reload", () => (viewer.historyMode ? refresh.click() : flow.value ? loadHistory(true) : pkg.value ? loadFlows(undefined, true) : loadPackages(true)));
    const row = el("div", "iflowDiffViewer-row");
    row.append(field("Source", pick), packageField, uploadField, findBtn);
    const fields = el("div", "iflowDiffViewer-row");
    fields.append(flowField, versionField);
    const info = el("div", "iflowDiffViewer-info");
    info.append(message, retry);
    node.append(title, findBar, row, fields, libraryField, info);
    let packages = [],
      flows = [],
      revisions = [],
      serial = 0;
    let label,
      history,
      missingRevision = false;
    function rename(i) {
      label = i ? "Right" : "Left";
      title.textContent = label + " · " + (i ? "Target" : "Baseline");
      findBtn.setAttribute("aria-label", label + " find");
      find.setAttribute("aria-label", label + " search");
      versions.setAttribute("aria-label", label + " export");
      for (const [input, name] of [
        [pick, "source"],
        [pkg, "package"],
        [flow, "iFlow"],
        [version, "version"],
        [upload, "ZIP"],
      ])
        input.setAttribute("aria-label", label + " " + name);
    }
    rename(index);
    function reset(input, text) {
      if (input === version) {
        revisions = [];
        history = null;
        missingRevision = false;
      }
      delete input.dataset.pinned;
      input.disabled = true;
      choices(input, [["", text]]);
    }
    function source() {
      if (pick.value === "zip") {
        const file = library[versions.value] || upload.files[0];
        return file && { file, label: file.name };
      }
      const artifact = flows[flow.value],
        revision = revisions[version.value];
      if (!artifact || !revision || (partial() ? !revision.current : version.disabled)) return null;
      return { flow: artifact, version: revision.id, label: artifact.id + " · " + revision.id + " · Revision " + revision.number, revision };
    }
    function show(text, failed = false) {
      message.textContent = text;
      message.title = text;
      message.classList.toggle("iflowDiffViewer-warning", failed);
      retry.hidden = !failed;
      clear();
    }
    function valid(n) {
      return n === serial && !viewer.aborted;
    }
    async function loadPackages(reload = false, previous, target) {
      const n = ++serial;
      reset(pkg, "Loading packages…");
      reset(flow, "Choose iFlow");
      reset(version, "Version");
      show("Reading the workspace…");
      try {
        const data = await viewer.api.packages(reload);
        if (!valid(n)) return;
        packages = data;
        ensure(packages.length, "No packages available. Choose a ZIP instead.");
        choices(pkg, [["", "Choose package"], ...packages.map((p, i) => [i, p.label])]);
        pkg.disabled = false;
        if (viewer.historyMode && label === "Right") return show("Choose a package and iFlow.");
        const current = packages.findIndex((p) => p.id === (previous ? previous.pkg : helper.currentPackageId));
        if (current !== -1) {
          pkg.value = String(current);
          await loadFlows(previous ? previous.flow : helper.currentArtifactType === "IFlow" ? helper.currentIflowId : undefined, false, previous?.version, target);
        } else show("Select a package to load its iFlows.");
      } catch (e) {
        if (valid(n)) {
          reset(pkg, "Unavailable");
          show(explain(e), true);
        }
      }
    }
    async function loadFlows(current, reload = false, previous, target) {
      const n = ++serial;
      reset(flow, "Choose iFlow");
      reset(version, "Version");
      if (!pkg.value) return show("Select a package.");
      show("Reading iFlows…");
      try {
        const data = await viewer.api.flows(packages[pkg.value], reload);
        if (!valid(n)) return;
        flows = data;
        ensure(flows.length, "No iFlows in this package.");
        choices(flow, [["", "Choose iFlow"], ...flows.map((a, i) => [i, a.label, a.disabled])]);
        flow.disabled = false;
        const match = flows.findIndex((f) => !f.disabled && f.id === current);
        if (match !== -1) {
          flow.value = String(match);
          await loadHistory(false, previous, target);
        } else show("Choose an iFlow to see its versions.");
      } catch (e) {
        if (valid(n)) show(explain(e), true);
      }
    }
    async function loadHistory(reload = false, previous, target) {
      const n = ++serial;
      reset(version, "Loading versions…");
      if (!flow.value) {
        reset(version, "Version");
        return show("Choose an iFlow.");
      }
      const artifact = flows[flow.value];
      if (!partial()) checkService();
      show("Reading version history…");
      let parsed;
      try {
        parsed = await viewer.api.history(artifact, reload);
      } catch (e) {
        if (valid(n)) {
          reset(version, "Unavailable");
          show(explain(e), true);
        }
        return;
      }
      if (!valid(n)) return;
      bindHistory(parsed, previous);
      if (viewer.historyMode && label === "Left") syncHistory(target);
    }
    function bindHistory(parsed, previous) {
      history = parsed;
      revisions = parsed.rows;
      const { enabled, warning } = parsed;
      if (!enabled.length) {
        reset(version, "No saved version");
        show(warning || "No saved version. Refresh after saving a version in CPI.", true);
        return;
      }
      choices(
        version,
        revisions.map((r, i) => {
          const current = r.ambiguous && pinnedCurrent(flows[flow.value], r);
          return [i, current ? "Current · " + r.display : r.ambiguous ? r.display + " · records only" : r.title, r.ambiguous && !current];
        })
      );
      version.disabled = false;
      const restored = previous == null ? undefined : enabled.find((i) => revisions[i].id === previous.id && revisions[i].number === previous.number && revisions[i].created === previous.created);
      missingRevision = !!previous && restored === undefined;
      if (missingRevision) version.prepend(new Option("Select a saved version", ""));
      version.value = missingRevision ? "" : String(restored ?? (label === "Left" && enabled.length > 1 && (viewer.historyMode || !viewer.workspaceOnly) ? enabled[1] : enabled[0]));
      autoChooseCurrent = !previous;
      version.onchange = (event) => {
        if (event) autoChooseCurrent = false;
        if (version.value !== "") missingRevision = false;
        const selected = revisions[version.value];
        const message = partial() && !selected?.current ? "No unique current saved version. Choose Version history." : missingRevision ? "Previous revision unavailable. Select a saved version." : warning;
        if (!viewer.historyMode && (partial() || viewer.workspaceOnly) && selected?.ambiguous && pinnedCurrent(flows[flow.value], selected)) {
          show("Current save · Revision " + selected.number + " · " + selected.date);
        } else show(message || selected?.detail || "Saved design", !!message);
      };
      savedSelection = version.value;
      applyScope();
    }
    let savedSelection,
      autoChooseCurrent = false;
    function applyScope() {
      pick.disabled = partial();
      if (!history || !history.enabled.length) return;
      if (partial()) {
        savedSelection = version.value;
        const current = revisions.findIndex((r) => r.current && (!r.ambiguous || pinnedCurrent(flows[flow.value], r)));
        version.value = current < 0 ? "" : String(current);
        version.dataset.pinned = "true";
        version.disabled = true;
      } else if (version.dataset.pinned) {
        version.disabled = false;
        version.value = savedSelection;
        delete version.dataset.pinned;
      }
      version.onchange();
    }
    pick.onchange = () => {
      const local = pick.value === "zip";
      clearFind();
      findBar.hidden = true;
      packageField.hidden = findBtn.hidden = local;
      uploadField.hidden = !local;
      libraryField.hidden = !local || !library.length;
      upload.hidden = !local;
      pkg.hidden = fields.hidden = local;
      if (local) {
        serial++;
        const reference = flows[flow.value]?.id,
          selectedVersion = revisions[version.value]?.id;
        show(source()?.file ? "Ready · local comparison" : reference && selectedVersion ? "Choose export for " + reference + " · " + selectedVersion : "Select an exported iFlow ZIP. Processed locally.");
      } else if (!version.disabled && flow.value) version.onchange();
      else if (flow.value) loadHistory();
      else if (pkg.value) loadFlows();
      else loadPackages();
    };
    pkg.onchange = () => {
      clearFind();
      findRevision.value = "";
      loadFlows();
    };
    flow.onchange = async () => {
      clearFind();
      const other = sides.find((s) => s.node !== node);
      findRevision.value = "";
      if (!viewer.historyMode && label === "Left" && flow.value) other?.follow(packages[pkg.value].key, flows[flow.value].id);
      await loadHistory();
    };
    upload.onchange = () => {
      library = [];
      versions.replaceChildren();
      libraryField.hidden = true;
      show(upload.files.length ? "Ready · local comparison" : "Select an iFlow ZIP.");
    };
    upload.hidden = true;
    return {
      node,
      rename,
      source,
      snapshot: () => (history && flow.value ? { packages, flows, pkg: pkg.value, flow: flow.value, history } : null),
      mirror: (data, target) => {
        serial++;
        clearFind();
        if (pkg.disabled || packages !== data.packages) choices(pkg, [["", "Choose package"], ...data.packages.map((p, i) => [i, p.label])]);
        packages = data.packages;
        flows = data.flows;
        choices(flow, [["", "Choose iFlow"], ...flows.map((f, i) => [i, f.label, f.disabled])]);
        pkg.value = data.pkg;
        flow.value = data.flow;
        pkg.disabled = flow.disabled = false;
        delete version.dataset.pinned;
        const selected = flows[flow.value];
        const restore = target && selected.key === target.flow.key && selected.workspace === target.flow.workspace ? target.revision : undefined;
        bindHistory(data.history, restore);
      },
      missing: () => missingRevision,
      history: () => (version.disabled ? [] : revisions),
      enabled: () => (version.disabled ? [] : history.enabled),
      selection: () => (version.value === "" ? -1 : Number(version.value)),
      useCurrentDefault() {
        if (!autoChooseCurrent || version.disabled || pick.value !== "tenant") return;
        const i = revisions.findIndex((r) => r.current && (!r.ambiguous || pinnedCurrent(flows[flow.value], r)));
        if (i >= 0 && version.value !== String(i)) {
          version.value = String(i);
          version.onchange();
        }
      },
      selectRevision: (i) => {
        if (i < 0 || version.disabled || !revisions[i]) return;
        version.value = String(i);
        version.onchange();
      },
      applyScope,
      local: () => pick.value === "zip",
      chooseSource: (value) => {
        if (pick.value === value) return;
        pick.value = value;
        pick.onchange();
      },
      useLibrary: (files, i) => {
        library = files;
        upload.value = "";
        versions.hidden = libraryField.hidden = false;
        choices(
          versions,
          files.map((f, index) => [index, index + 1 + " · " + f.name + " · " + Math.ceil(f.size / 1024) + " KiB"])
        );
        versions.value = String(i);
        versions.onchange();
      },
      refresh: (target) => {
        clearFind();
        if (pick.value === "tenant") loadPackages(false, { pkg: packages[pkg.value]?.id, flow: flows[flow.value]?.id, version: revisions[version.value] }, target);
        else {
          reset(version, "Version");
          reset(flow, "Choose iFlow");
          reset(pkg, "Choose package");
        }
      },
      loadPackages,
      follow: (key, id) => {
        if (pick.value !== "tenant" || pkg.disabled || flow.value || (pkg.value && packages[pkg.value].key !== key)) return;

        const value = packages.findIndex((p) => p.key === key);
        if (value < 0) return;
        pkg.value = String(value);
        loadFlows(id);
      },
    };
  }

  let announcementHint;
  function open(helper) {
    if (document.querySelector(".iflowDiffViewer")) return;
    // SAP UI5 redirects focus back to its announcement dialog, even above a CPI Helper modal.
    const news = document.querySelectorAll('.cpiUiAnnouncementsDialog[role="dialog"]');
    if ([...news].some((node) => node.getClientRects().length && getComputedStyle(node).visibility === "visible")) {
      if (!announcementHint) {
        announcementHint = cpihToast({
          title: plugin.name,
          message: "Close SAP News and Announcements first, then open the viewer.",
          displayTime: 5200,
          onRemove() {
            if (!announcementHint?.element.isConnected) announcementHint = null;
          },
        });
      }
      return;
    }
    announcementHint?.close();
    announcementHint = null;
    const modal = el("div", "cpiHelper ui modal iflowDiffViewer");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-label", "iFlow Diff Viewer");
    modal.setAttribute("aria-modal", "true");
    modal.dataset.version = plugin.version;
    const close = button("Close", () => cpihModal.hide(modal));
    const heading = el("div", "header");
    heading.append(el("strong", "", "iFlow Diff Viewer"), el("span", "iflowDiffViewer-tenant", location.host + " · Read only"), close);
    const controls = el("div", "iflowDiffViewer-sources");
    const result = el("div", "iflowDiffViewer-result");
    const feedback = el("div", "iflowDiffViewer-status");
    feedback.setAttribute("role", "status");
    const compareBtn = button("Compare", () => run(), "iflowDiffViewer-primary");
    let currentOnly = false,
      historyMode = false,
      deploymentMode = true,
      service = undefined;
    const partial = () => currentOnly;
    const modes = el("div", "iflowDiffViewer-modes");
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", "Comparison scope");
    function modeButton(value, name, hint) {
      const btn = button("", () => setMode(value), "iflowDiffViewer-mode");
      btn.setAttribute("aria-label", name);
      btn.append(el("strong", "", name), el("small", "", hint));
      modes.append(btn);
      return btn;
    }
    const deploymentPicker = el("div", "iflowDiffViewer-deployment");
    const packageSelect = named("select", "Deployment package");
    const flowSelect = named("select", "Deployment iFlow");
    const searchSelect = search("Find package or iFlow");
    const hint = el("span", "iflowDiffViewer-help", "Enter selects one match");
    const searchBox = el("label", "iflowDiffViewer-field");
    searchBox.append(hint, searchSelect);
    for (const [name, select] of [
      ["Package", packageSelect],
      ["iFlow", flowSelect],
    ]) {
      const label = el("label", "iflowDiffViewer-field");
      label.append(el("span", "", name), select);
      deploymentPicker.append(label);
    }
    deploymentPicker.append(searchBox);
    let packages = [],
      flows = [],
      generation = 0,
      legacyStarted = false;
    function resetSearch() {
      searchSelect.value = "";
      for (const select of [packageSelect, flowSelect]) for (const opt of select.options) opt.hidden = false;
      hint.textContent = "Find by name or ID";
    }
    function searchOptions() {
      const term = searchSelect.value.trim().toLowerCase(),
        hits = [];
      if (!term) {
        resetSearch();
        return hits;
      }
      for (const select of [packageSelect, flowSelect])
        for (const opt of select.options) {
          if (!opt.value || opt.disabled) continue;
          opt.hidden = !opt.text.toLowerCase().includes(term);
          if (!opt.hidden) hits.push([select, opt]);
        }
      hint.textContent = hits.length === 1 ? "Enter to select" : hits.length + " matches";
      return hits;
    }
    onSearch(searchSelect, searchOptions);
    searchSelect.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== "Enter") return;
      e.preventDefault();
      const hits = searchOptions();
      if (hits.length !== 1) return;
      const [select, opt] = hits[0];
      select.value = opt.value;
      select.onchange();
    };
    function resetFlows() {
      flows = [];
      flowSelect.disabled = true;
      choices(flowSelect, [["", "Choose iFlow"]]);
      resetSearch();
    }
    function deploymentStatus(message, warning = false) {
      feedback.textContent = feedback.title = message;
      feedback.classList.toggle("iflowDiffViewer-warning", warning);
      compareBtn.disabled = !flows[flowSelect.value];
    }
    async function chooseDeployment(reload = false, packageChanged = false) {
      const n = ++generation;
      const valid = () => n === generation && deploymentMode && !lifetime.signal.aborted;
      const currentPkg = packages[packageSelect.value]?.id ?? helper.currentPackageId;
      const currentFlow = packageChanged ? null : (flows[flowSelect.value]?.id ?? (currentPkg === helper.currentPackageId && helper.currentArtifactType === "IFlow" ? helper.currentIflowId : null));
      resetFlows();
      clear();
      try {
        if (!packageChanged) {
          packageSelect.disabled = true;
          choices(packageSelect, [["", "Loading packages…"]]);
          deploymentStatus("Reading workspace packages…");
          const data = await api.packages(reload);
          if (!valid()) return;
          packages = data;
          choices(packageSelect, [["", "Choose package"], ...packages.map((p, i) => [i, p.label, !p.id])]);
          ensure(packages.length, "No visible packages. Check your SAP workspace.");
          packageSelect.disabled = false;
          if (currentPkg && packages.filter((p) => p.id === currentPkg).length === 1) packageSelect.value = String(packages.findIndex((p) => p.id === currentPkg));
        }
        const pkg = packages[packageSelect.value];
        if (!pkg) return deploymentStatus("Choose a package and iFlow. Only the last saved design is compared.");
        deploymentStatus("Reading iFlows…");
        const rows = await api.flows(pkg, reload);
        if (!valid()) return;
        flows = rows;
        choices(flowSelect, [["", "Choose iFlow"], ...flows.map((f, i) => [i, f.label, f.disabled])]);
        ensure(flows.length, "No iFlows in this package.");
        flowSelect.disabled = false;
        const i = flows.findIndex((f) => f.id === currentFlow && !f.disabled);
        if (i < 0) return deploymentStatus("Select an iFlow to compare its saved design with the cloud deployment.");
        flowSelect.value = String(i);
        flowSelect.onchange();
      } catch (e) {
        if (valid()) deploymentStatus(explain(e) + " Refresh to retry.", true);
      }
    }
    packageSelect.onchange = () => chooseDeployment(false, true);
    flowSelect.onchange = () => {
      resetSearch();
      clear();
      if (flows[flowSelect.value]) run();
    };

    const deployment = modeButton("deployment", "Deployment Diff", "Deployed → saved design");
    const full = modeButton("full", "Version history", "Revisions and availability");
    const different = modeButton("different", "Different iFlows", "Choose two designs and versions");
    const current = modeButton("current", "Current models", "Live structure only");
    const local = button("Local ZIPs", () => setMode("local"), "iflowDiffViewer-secondary");
    modes.append(local);
    function setMode(value) {
      if (job) return;
      const wasCurrent = currentOnly;
      const wasHistory = historyMode;
      deploymentMode = value === "deployment";
      currentOnly = value === "current";
      historyMode = value === "full";
      if (deploymentMode) {
        if (wasCurrent) for (const side of sides) side.applyScope();
        return chooseDeployment(true);
      }
      generation++;
      if (!legacyStarted && value !== "local") {
        legacyStarted = true;
        for (const side of sides) if (!side.local()) side.loadPackages();
      }
      for (const side of sides) {
        if (wasCurrent !== currentOnly) side.applyScope();
        side.chooseSource(value === "local" ? "zip" : "tenant");
      }
      if (!currentOnly && value !== "local" && !deploymentMode && sides.some((s) => s.source()?.flow)) checkService();
      if (value === "different" && wasHistory && service?.workspaceOnly) {
        for (const side of sides) side.useCurrentDefault();
      }
      if (historyMode && !wasHistory) {
        syncHistory();
        if (sides[0].selection() === sides[1].selection()) choosePair(1, 0);
      }
      clear();
    }
    const picker = el("input");
    picker.type = "file";
    picker.multiple = true;
    picker.accept = ".zip,application/zip";
    picker.setAttribute("aria-label", "Choose ZIP versions");
    picker.hidden = true;
    const batch = button("Choose multiple ZIPs", () => picker.click());
    const drop = el("div", "iflowDiffViewer-drop");
    drop.append(el("span", "", "Drop two or more iFlow ZIPs here, then choose a version on each side."), batch, picker);
    function addVersions(input) {
      if (job) return;
      const files = Array.from(input);
      if (!files.length) return;
      if (files.length < 2 || files.length > 100 || files.some((f) => !f.name.toLowerCase().endsWith(".zip") || f.size > zipLimit)) {
        clear();
        feedback.classList.add("iflowDiffViewer-warning");
        feedback.textContent = "Choose 2–100 ZIPs, up to 16 MiB each. Previous selections kept.";
        return;
      }
      setMode("local");
      sides.forEach((s, i) => s.useLibrary(files, i));
    }
    picker.onchange = () => {
      addVersions(picker.files);
      picker.value = "";
    };
    modal.ondragover = (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = job ? "none" : "copy";
    };
    modal.ondrop = (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      addVersions(e.dataTransfer.files);
    };
    const cancel = button("Cancel", () => job?.abort());
    const records = button("Review records", () => run(true));
    records.hidden = true;
    const swap = button("⇄ Swap", () => {
      if (historyMode) {
        const [a, b] = sides.map((s) => s.selection());
        sides[0].selectRevision(b);
        sides[1].selectRevision(a);
        return;
      }
      sides.reverse();
      for (const [index, side] of sides.entries()) {
        side.rename(index);
        controls.append(side.node);
      }
      clear();
    });
    const toggle = button("Hide sources", () => setExpanded(modes.hidden));
    function setExpanded(expanded) {
      controls.hidden = !expanded || deploymentMode;
      deploymentPicker.hidden = !expanded || !deploymentMode;
      modes.hidden = !expanded;
      timeline.hidden = !expanded || !historyMode;
      drop.hidden = !expanded || deploymentMode || !sides.every((s) => s.local());
      toggle.textContent = expanded ? "Hide sources" : "Show sources";
      toggle.setAttribute("aria-expanded", String(expanded));
    }
    const bar = el("div", "iflowDiffViewer-bar");
    const refresh = button("Refresh", () => {
      if (job) return;
      if (deploymentMode) return chooseDeployment(true);
      lifetime.abort();
      lifetime = new AbortController();
      api = catalog(lifetime.signal);
      service = undefined;
      const target = historyMode ? sides[1].source() : null;
      for (const side of sides) side.refresh(target);
    });
    refresh.title = "Reload SAP packages and saved versions";
    bar.append(feedback, refresh, toggle, swap, records, cancel, compareBtn);
    const timeline = el("div", "iflowDiffViewer-history");
    const historyTools = el("div", "iflowDiffViewer-history-tools");
    const caption = el("strong");
    const findRevision = search("Find version, author or comment");
    onSearch(findRevision, () => renderHistory());
    const latest = button("Latest two", () => choosePair(1, 0));
    const previous = button("Previous pair", () => movePair(1));
    const newer = button("Newer pair", () => movePair(-1));
    historyTools.append(caption, findRevision, previous, newer, latest);
    const entries = el("div", "iflowDiffViewer-entries");
    const availability = el("div", "iflowDiffViewer-availability");
    const details = el("div", "iflowDiffViewer-details");
    const pageBar = el("div", "iflowDiffViewer-history-tools");
    const pageLabel = el("span", "iflowDiffViewer-help");
    const pageSize = 50;
    let pageStart = 0;
    const pageBack = button("Newer versions", () => {
      pageStart -= pageSize;
      renderHistory();
    });
    const pageNext = button("Older versions", () => {
      pageStart += pageSize;
      renderHistory();
    });
    pageBar.append(pageLabel, pageBack, pageNext);
    timeline.append(historyTools, entries, pageBar, details, availability);
    modal.append(heading, modes, deploymentPicker, drop, controls, timeline, bar, result);
    let lifetime = new AbortController();
    let api = catalog(lifetime.signal);
    const localCache = new Map();
    let job;
    const sides = [];
    function checkService() {
      if (service !== undefined) return;
      const activeCatalog = api;
      api
        .service()
        .catch((error) => ({ error: explain(error) }))
        .then((value) => {
          if (activeCatalog !== api || lifetime.signal.aborted || service !== undefined) return;
          service = value;
          if (deploymentMode) return;
          if (value.workspaceOnly && !historyMode && !currentOnly && !job) for (const side of sides) side.useCurrentDefault();
          if (!currentOnly && !job && !result.childElementCount && sides.some((s) => s.source()?.flow)) clear();
        });
    }
    // The hidden target must always use the exact same revision list as the baseline.
    function syncHistory(previous) {
      const snapshot = sides[0].snapshot();
      if (!snapshot) return;
      if (snapshot.history.rows !== sides[1].history()) sides[1].mirror(snapshot, previous);
    }
    function choosePair(base, target) {
      const enabled = sides[0].enabled();
      if (enabled[base] == null || enabled[target] == null) return;
      findRevision.value = "";
      pageStart = Math.floor(enabled[target] / pageSize) * pageSize;
      sides[0].selectRevision(enabled[base]);
      sides[1].selectRevision(enabled[target]);
      revisionNodes.get(enabled[target])?.scrollIntoView({ block: "nearest" });
    }
    function movePair(step) {
      const enabled = sides[0].enabled();
      const at = enabled.indexOf(sides[1].selection()) + step;
      choosePair(at + 1, at);
    }
    let displayedRows,
      displayedTerm,
      displayedStart,
      selectedRows = [];
    const revisionNodes = new Map();
    function renderHistory() {
      if (!historyMode) return;
      const rows = sides[0].history();
      const [a, b] = sides.map((s) => s.selection());
      const selected = rows[a] && rows[b] && rows === sides[1].history();
      const valid = sides[0].enabled();
      historyTools.hidden = entries.hidden = !rows.length;
      details.hidden = !selected;
      availability.hidden = !service || !rows.length;
      availability.textContent =
        service?.error ||
        (service?.workspaceOnly
          ? "The SAP service directory does not list design downloads. Compare records shows comments, authors and dates only. Use Different iFlows for current saved files."
          : "SAP normally exports the current version. Compare checks both downloads against the selected revisions before showing any changes.");
      const at = valid.indexOf(b);
      latest.disabled = job || valid.length < 2;
      previous.disabled = job || at < 0 || at + 2 >= valid.length;
      newer.disabled = job || at < 1;
      const term = findRevision.value.trim().toLowerCase();
      entries.inert = !!job;
      if (displayedRows !== rows || displayedTerm !== term) pageStart = 0;
      pageBack.disabled = !!job || pageStart === 0;
      if (displayedRows !== rows || displayedTerm !== term || displayedStart !== pageStart) {
        displayedStart = pageStart;
        displayedRows = rows;
        displayedTerm = term;
        revisionNodes.clear();
        const matches = term ? rows.map((r, i) => ({ r, i })).filter(({ r }) => r.search.includes(term)) : null;
        const count = matches?.length ?? rows.length;
        const end = Math.min(pageStart + pageSize, count);
        const visible = matches ? matches.slice(pageStart, end) : rows.slice(pageStart, end).map((r, i) => ({ r, i: i + pageStart }));
        pageBar.hidden = count <= pageSize;
        pageNext.dataset.last = String(end >= count);
        pageLabel.textContent = pageStart + 1 + "–" + end + " of " + count;
        caption.textContent = (term ? count + " of " : "") + rows.length + " saved versions";
        const fragment = document.createDocumentFragment();
        const header = el("div", "iflowDiffViewer-revision iflowDiffViewer-legend");
        for (const label of ["Version", "Saved (local time)", "Author", "Comment", "Baseline", "Target"]) header.append(el("span", "", label));
        fragment.append(header);
        for (const { r, i } of visible) {
          const line = el("div", "iflowDiffViewer-revision");
          revisionNodes.set(i, line);
          const version = el("strong", "", r.display);
          if (r.current) version.append(el("small", "iflowDiffViewer-current", "Current"));
          version.title = "Revision " + r.number;
          line.append(version);
          for (const text of [r.date, r.author, r.comment]) {
            const cell = el("span", "", text || "—");
            cell.title = cell.textContent;
            line.append(cell);
          }
          for (const [index, name] of ["Baseline", "Target"].entries()) {
            const btn = button(
              name,
              () => {
                if (job) return;
                const other = sides[1 - index];
                const prior = sides[index].selection();
                if (other.selection() === i && prior !== i) other.selectRevision(prior);
                sides[index].selectRevision(i);
              },
              "iflowDiffViewer-pick"
            );
            btn.setAttribute("aria-label", name + " " + r.display);
            btn.setAttribute("aria-pressed", "false");
            if (r.ambiguous) btn.title = "Duplicate version label. Review this revision as a record only.";
            line.append(btn);
          }
          fragment.append(line);
        }
        if (!visible.length) fragment.append(el("p", "iflowDiffViewer-empty", "No matching versions. Clear the search to see all revisions."));
        entries.replaceChildren(fragment);
        entries.scrollTop = 0;
      }
      pageNext.disabled = !!job || pageNext.dataset.last === "true";
      for (const i of new Set([...selectedRows, a, b])) {
        const line = revisionNodes.get(i);
        if (!line) continue;
        line.classList.toggle("iflowDiffViewer-selected", i === a || i === b);
        for (const [idx, btn] of line.querySelectorAll("button").entries()) {
          const pressed = i === (idx ? b : a);
          if (btn.getAttribute("aria-pressed") !== String(pressed)) {
            btn.setAttribute("aria-pressed", String(pressed));
            btn.textContent = (pressed ? "✓ " : "") + (idx ? "Target" : "Baseline");
          }
        }
      }
      selectedRows = [a, b];
      details.replaceChildren();
      if (selected) {
        for (const [index, r] of [rows[a], rows[b]].entries()) {
          const box = el("div", "iflowDiffViewer-detail");
          box.append(el("strong", "", (index ? "Target" : "Baseline") + " · " + r.id), el("small", "", "Revision " + r.number + " · " + r.date + " · " + r.author), el("div", "", r.comment || "No comment"));
          details.append(box);
        }
      }
    }
    function onlyRecords(sources) {
      return service?.workspaceOnly || sources.some((s) => s?.revision?.ambiguous);
    }
    function clear() {
      records.hidden = true;
      result.replaceChildren();
      modal.classList.remove("iflowDiffViewer-reviewing");
      toggle.hidden = true;
      setExpanded(true);
      feedback.classList.remove("iflowDiffViewer-warning");
      const bothLocal = !deploymentMode && sides.every((s) => s.local());
      const [a, b] = sides.map((s) => s.source());
      modal.classList.toggle("iflowDiffViewer-version-mode", historyMode);
      full.setAttribute("aria-pressed", String(historyMode));
      different.setAttribute("aria-pressed", String(!historyMode && !currentOnly && !deploymentMode && !bothLocal));
      current.setAttribute("aria-pressed", String(currentOnly));
      deployment.setAttribute("aria-pressed", String(deploymentMode));
      local.setAttribute("aria-pressed", String(bothLocal));
      refresh.hidden = bothLocal;
      swap.hidden = deploymentMode;
      refresh.title = deploymentMode ? "Reload packages, iFlows and deployment" : "Reload SAP packages and saved versions";
      if (deploymentMode) {
        compareBtn.textContent = "Compare deployment";
        deploymentStatus("Choose a package and iFlow. Unsaved editor changes are excluded.");
        return;
      }
      compareBtn.disabled = !(a && b);
      compareBtn.textContent = "Compare";
      swap.disabled = compareBtn.disabled && historyMode;
      feedback.textContent = bothLocal
        ? "ZIPs stay in this window. Check the left and right versions before comparing."
        : currentOnly
          ? "Only components, connections and parameter defaults. Select two current iFlows."
          : "Select a package and iFlow. The left side starts one saved version earlier when available.";
      if (a && b) {
        const same = sameSource(a, b);
        if (same) feedback.textContent = "Both sides use the same source. Choose a different version or iFlow to see changes.";
        else if (!currentOnly) feedback.textContent = "Compare " + a.label + " → " + b.label;
      }
      if (historyMode) {
        renderHistory();
        const matched = a?.flow && b?.flow && a.flow.key === b.flow.key && a.flow.workspace === b.flow.workspace && sides[0].history() === sides[1].history();
        compareBtn.disabled = !matched || a.revision.number === b.revision.number;
        swap.disabled = compareBtn.disabled;
        if (sides.some((s) => s.missing())) {
          feedback.classList.add("iflowDiffViewer-warning");
          feedback.textContent = "Previous revision unavailable. Select a new " + (sides[0].missing() ? "baseline" : "target") + " or use Latest two.";
        } else if (!matched) feedback.textContent = "Choose one iFlow to load its saved versions from CPI.";
        else if (service === undefined) {
          compareBtn.disabled = true;
          feedback.textContent = "Checking whether SAP exposes saved design files…";
        } else if (a.revision.number === b.revision.number)
          feedback.textContent =
            sides[0].enabled().length < 2 ? "CPI has fewer than two distinct saved versions. Choose a different iFlow or refresh after the next save." : "Select two different saved versions to compare.";
        else {
          const between = Math.abs(sides[0].selection() - sides[1].selection()) - 1;
          feedback.textContent = a.revision.display + " → " + b.revision.display + " · " + (between ? between + " intervening revision" + (between === 1 ? "" : "s") : "Adjacent revisions");
          if (service.error) {
            compareBtn.disabled = true;
            records.hidden = false;
            feedback.classList.add("iflowDiffViewer-warning");
            feedback.textContent = "File access unknown. Refresh to retry or review saved records.";
          } else if (onlyRecords([a, b])) {
            compareBtn.textContent = "Compare records";
            if (a.revision.ambiguous || b.revision.ambiguous) availability.textContent = "Duplicate version label. Compare records shows revision details only. Historical files cannot be selected by that label.";
          }
        }
      }
      if (!historyMode && !currentOnly && !deploymentMode && !bothLocal && service === undefined && (a?.flow || b?.flow)) {
        compareBtn.disabled = true;
        feedback.textContent = "Checking whether SAP exposes saved design files…";
      }
      if (!historyMode && !currentOnly && !deploymentMode && !bothLocal && service?.error) {
        feedback.textContent = service.error;
        feedback.classList.add("iflowDiffViewer-warning");
        compareBtn.disabled = true;
      }
      if (!historyMode && !currentOnly && !deploymentMode && !bothLocal && service?.workspaceOnly) {
        const ready = [a, b].every((s) => s && (s.file || workspaceCurrent(s)));
        feedback.textContent = ready ? "Compare saved workspace files with parameter defaults." : "SAP only exports the current saved design. Select Current for each SAP source or refresh if it is unavailable.";
        feedback.classList.toggle("iflowDiffViewer-warning", !ready);
        compareBtn.disabled = !ready;
      }
      if (!historyMode && !deploymentMode && [a, b].some((s) => s?.revision?.ambiguous && !((currentOnly || service?.workspaceOnly) && pinnedCurrent(s.flow, s.revision)))) {
        feedback.classList.add("iflowDiffViewer-warning");
        feedback.textContent = "Duplicate version label. Choose a verified current workspace source or review records in Version history.";
        compareBtn.disabled = true;
      }
      feedback.title = feedback.textContent;
    }

    async function run(recordsRequested = false) {
      const sources = sides.map((s) => s.source());
      if (job || (recordsRequested ? !historyMode || records.hidden : compareBtn.disabled) || (!deploymentMode && sources.some((s) => !s))) return;
      const disabled = compareBtn.disabled;
      records.hidden = true;
      const controller = new AbortController();
      job = controller;
      for (const side of sides) side.node.disabled = true;
      deploymentPicker.inert = true;
      const locks = [deployment, compareBtn, swap, refresh, full, current, different, local, batch, picker, findRevision];
      for (const control of locks) control.disabled = true;
      renderHistory();
      modal.setAttribute("aria-busy", "true");
      cancel.hidden = false;
      result.replaceChildren();
      modal.classList.remove("iflowDiffViewer-reviewing");
      toggle.hidden = true;
      feedback.classList.remove("iflowDiffViewer-warning");
      feedback.textContent = "Reading and comparing both sources…";
      try {
        if (deploymentMode) {
          const pkg = packages[packageSelect.value],
            id = flows[flowSelect.value].id;
          feedback.textContent = "Checking the saved design and cloud deployment…";
          const { files, flow, runtime, configured, deployed } = await loadDeployment(pkg, id, controller.signal);
          controller.signal.throwIfAborted();
          modal.classList.add("iflowDiffViewer-reviewing");
          toggle.hidden = false;
          setExpanded(false);
          const labels = ["Deployed · " + runtime.version, "Saved design · " + flow.savedVersion];
          review(result, files, labels, false, true);
          result.prepend(parameterPanel(configured, deployed));
          compareBtn.textContent = "Recheck";
          feedback.textContent =
            id +
            " · " +
            labels.join(" → ") +
            " · " +
            runtime.semanticState +
            " · deployed " +
            (revisionDate(runtime.deployedOn) === "—" ? runtime.deployedOn : revisionDate(runtime.deployedOn)) +
            " · unsaved edits excluded";
          return;
        }
        if (historyMode && (onlyRecords(sources) || recordsRequested)) {
          toggle.hidden = false;
          setExpanded(false);
          reviewRecords(result, sources[0].flow.id, sides[0].history(), sides[0].selection(), sides[1].selection());
          feedback.classList.add("iflowDiffViewer-warning");
          feedback.textContent = "Version records only. Code and configuration were not compared." + (service.error ? " File access unknown. Refresh to retry." : "");
          return;
        }
        const files = await loadPair(sources, controller.signal, partial(), localCache, service);
        modal.classList.add("iflowDiffViewer-reviewing");
        toggle.hidden = false;
        setExpanded(!historyMode && window.innerWidth > 880 && window.innerHeight > 650);
        review(
          result,
          files,
          sources.map((s) => s.label),
          partial()
        );
        feedback.textContent = files.every((f) => f.status === "Unchanged") ? "Identical file contents." : "Compared by path and exact file contents.";
        if (!partial() && service?.workspaceOnly && sources.some((s) => s.flow)) feedback.textContent += " Workspace exports include defaults only.";
        if (partial()) feedback.textContent = "Limited to current components, connections and parameter defaults. Use Version history to inspect saved revisions.";
        if (sources.some((s) => s.unverified)) feedback.textContent += " Missing bundle ID or version. Verify sources.";
      } catch (e) {
        result.replaceChildren();
        records.hidden = !historyMode || controller.signal.aborted;
        setExpanded(true);
        feedback.classList.add("iflowDiffViewer-warning");
        feedback.textContent = controller.signal.aborted ? "Comparison cancelled." : explain(e);
        controller.abort();
      } finally {
        deploymentPicker.inert = false;
        for (const side of sides) side.node.disabled = false;
        cancel.hidden = true;
        for (const control of locks) control.disabled = false;
        compareBtn.disabled = disabled;
        feedback.title = feedback.textContent;
        modal.removeAttribute("aria-busy");
        job = null;
        renderHistory();
      }
    }
    const deactivate = (changes, area) => {
      const change = changes[plugin.id + "---isActive"];
      if (area === "sync" && change && change.newValue !== true) cpihModal.hide(modal);
    };
    // The two source selectors share the dialog lifetime and catalog.
    const viewer = {
      helper,
      partial,
      refresh,
      findRevision,
      clear: () => {
        if (!deploymentMode) clear();
      },
      checkService,
      syncHistory,
      sides,
      get workspaceOnly() {
        return service?.workspaceOnly;
      },
      get historyMode() {
        return historyMode;
      },
      get api() {
        return api;
      },
      get aborted() {
        return lifetime.signal.aborted;
      },
    };
    sides.push(makeSide(0, viewer), makeSide(1, viewer));
    controls.append(...sides.map((s) => s.node));
    cancel.hidden = true;
    // The UI Kit handles Escape on document capture. Only intercept a nonempty
    // search in this topmost dialog. A second Escape keeps the standard close.
    function clearSearch(event) {
      const field = event.target;
      if (event.key !== "Escape" || cpihModal.top() !== modal || !modal.contains(field) || field.type !== "search") return;
      if (event.isComposing || event.keyCode === 229) {
        event.stopPropagation();
        return;
      }
      if (!field.value) return;
      event.preventDefault();
      event.stopPropagation();
      field.value = "";
      field.dispatchEvent(new Event("input"));
    }
    window.addEventListener("keydown", clearSearch, true);
    modal.onkeydown = (event) => {
      if (event.key !== "Tab") return;
      const visible = (el) => !el.closest("[inert]") && !el.matches(":disabled") && el.getClientRects().length;
      const controls = [...modal.querySelectorAll("button, input, select, summary, [tabindex='0']")];
      const first = controls.find(visible);
      const last = controls.findLast(visible);
      if (first && (event.target === modal || event.target === (event.shiftKey ? first : last))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    cpihModal.show(modal, {
      onHidden: () => {
        window.removeEventListener("keydown", clearSearch, true);
        chrome.storage.onChanged.removeListener(deactivate);
        lifetime.abort();
        job?.abort();
        localCache.clear();
        modal.remove();
      },
    });
    chrome.storage.onChanged.addListener(deactivate);
    chooseDeployment();
  }
  const plugin = {
    metadataVersion: "1.0.0",
    id: "iflowDiffViewer",
    name: "iFlow Diff Viewer",
    version: "0.5.11",
    author: "Zefeng Yuan",
    email: "1669590624@qq.com",
    website: "https://github.com/yzf121",
    description: "Compare the deployed iFlow with its saved design, including code, configuration and resources. Review revisions or compare two designs or ZIPs. Read only, in memory.",
    settings: {},
    toolbarButton: { globalToolbar: true, title: "iFlow Diff Viewer", icon: { type: "text", text: "Δ" }, onClick: open },
  };
  pluginList.push(plugin);
})();
