// GPL-3.0. See docs/development/MULTI_IFLOW_MANAGER.md for the API and UI boundaries.
(() => {
  const runtime = "cloudintegration";
  // Client-side limits, not SAP quotas. One submission page per package.
  const concurrency = { deploy: 3, monitorPages: 3, directReads: 5, logChanges: 2 };
  const isChinaSuite = () => /\.integrationsuite(?:-trial)?\.cpi\.[\w-]+\.apps\.platform\.sapcloud\.cn$/i.test(location.hostname);
  const actions = {
    deploy: "Deploy",
    undeploy: "Undeploy",
    read: "Read log levels",
    trace: "Enable Trace",
    restore: "Restore levels",
  };
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function requireValue(value, message = "Unexpected response. Refresh and check SAP.") {
    if (!value) throw new Error(message);
    return value;
  }

  function valid(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function quoted(value) {
    return "'" + encodeURIComponent(value.replaceAll("'", "''")) + "'";
  }

  // SAP's design-time API limit is per second, separate from deployment
  // concurrency. Keep a rolling window across batches in this content script.
  const designRequests = [];
  async function reserveDesignRequest(signal) {
    for (;;) {
      if (signal?.aborted) throw stoppedBeforeSubmission();
      const now = performance.now();
      while (designRequests.length && now - designRequests[0] >= 1000) designRequests.shift();
      if (designRequests.length < 10) {
        designRequests.push(now);
        return;
      }
      await delay(Math.ceil(designRequests[0] + 1000 - now));
    }
  }

  // Integration Content OData V2. Never follow a login redirect or send CSRF headers to another origin.
  function stoppedBeforeSubmission() {
    return Object.assign(new Error("Stopped before submission"), { stopped: true });
  }

  function sapError(status) {
    const reasons = { 401: "Session expired", 403: "Access denied or CSRF rejected", 429: "Rate limited" };
    return Object.assign(new Error(reasons[status] || "SAP returned HTTP " + status), { rejected: status < 500 && status !== 408, status });
  }

  function stopReason(error) {
    if (error.sessionPage) return "Stopped · check SAP sign-in";
    if (error.status === 401) return "Stopped · session expired";
    if (error.status === 429) return "Stopped · SAP rate limit";
  }

  // Manual redirects are opaque. Do not follow them or treat a submitted
  // write as rejected. Stop pending work just as for a login page.
  async function sapFetch(url, options) {
    const response = await fetch(url, { ...options, cache: "no-store", credentials: "same-origin", mode: "same-origin", redirect: "manual" });
    if (response.type === "opaqueredirect") throw Object.assign(new Error("SAP redirected the request. Check your sign-in."), { sessionPage: true });
    return response;
  }

  // Stream cleanup must never delay queue cancellation or mask the SAP error.
  function discard(stream) {
    void stream?.cancel().catch(() => {});
  }

  // SAP can respond with an HTML login page and HTTP 200. Stop the queue,
  // but keep an already submitted operation unconfirmed until verified.
  async function responseText(response) {
    const page = () => Object.assign(new Error("SAP returned a web page. Check your sign-in."), { sessionPage: true });
    if (/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type"))) {
      discard(response.body);
      throw page();
    }
    const limit = 24 * 1024 * 1024;
    const oversized = "SAP response exceeds 24 MiB.";
    if (Number(response.headers.get("content-length")) > limit) {
      discard(response.body);
      throw new Error(oversized);
    }
    if (!response.body) return "";
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        discard(reader);
        throw new Error(oversized);
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    const text = chunks.join("");
    if (/^\s*<(?:!doctype\s+html|html)\b/i.test(text)) throw page();
    return text;
  }

  // SAP can return Atom errors even when successful responses use JSON.
  function missingRuntime(body) {
    const message = "Requested entity could not be found.";
    if (!body.trimStart().startsWith("<")) {
      const error = body && JSON.parse(body)?.error;
      return error?.code === "Not Found" && error.message?.value === message;
    }
    if (/<!DOCTYPE/i.test(body)) return false;
    const metadata = "http://schemas.microsoft.com/ado/2007/08/dataservices/metadata";
    const root = new DOMParser().parseFromString(body, "application/xml").documentElement;
    if (root.namespaceURI !== metadata || root.localName !== "error" || root.children.length !== 2) return false;
    const [code, detail] = root.children;
    return code.namespaceURI === metadata && detail.namespaceURI === metadata &&
      code.localName === "code" && detail.localName === "message" && !code.children.length && !detail.children.length &&
      code.textContent.trim() === "Not Found" && detail.textContent.trim() === message;
  }

  async function request(resource, { method = "GET", token, workspace = false, beforeWrite, signal } = {}) {
    if (!workspace && !resource.startsWith("IntegrationRuntimeArtifacts")) await reserveDesignRequest(signal);
    if (beforeWrite) await beforeWrite();
    const headers = { Accept: "application/json" };
    if (token) headers["X-CSRF-Token"] = token;
    if (method === "POST") headers["Content-Type"] = "application/json";
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) throw stoppedBeforeSubmission();
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => controller.abort(), method === "GET" ? 45000 : 20000);
    try {
      const response = await sapFetch((workspace ? "/api/1.0/workspace/" : "/api/v1/") + resource, {
        method,
        headers,
        signal: controller.signal,
      });
      if (!response.ok) {
        if (response.status === 404 && method === "GET" && resource.startsWith("IntegrationRuntimeArtifacts(")) {
          // A proxy error or login page is not evidence that this runtime is absent.
          const body = await responseText(response);
          requireValue(missingRuntime(body), "Unverified runtime 404. Check Monitor access.");
          return null;
        }
        discard(response.body);
        throw sapError(response.status);
      }
      const text = await responseText(response);
      if (workspace) {
        const data = JSON.parse(text);
        requireValue(Array.isArray(data), "Invalid workspace response.");
        return data;
      }
      requireValue(!/^\s*</.test(text) || !resource, "Unexpected HTML or XML. Check your session.");
      if (!resource) {
        const csrf = response.headers.get("X-CSRF-Token");
        requireValue(valid(csrf) && !/^(required|fetch)$/i.test(csrf), "Missing CSRF token. Check your session.");
        return csrf;
      }
      if (method !== "GET") {
        requireValue(response.status === 202, "Expected an accepted request. Check SAP.");
        return text.trim();
      }
      return requireValue(JSON.parse(text)?.d);
    } catch (error) {
      if (signal?.aborted && controller.signal.aborted) throw stoppedBeforeSubmission();
      if (error instanceof SyntaxError) throw new Error("Invalid OData response. Check your session.");
      if (error instanceof TypeError || controller.signal.aborted) throw new Error("Connection interrupted. Check SAP and your network.");
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }

  async function collection(resource, signal) {
    const rows = [];
    const seen = new Set();
    let page = resource;
    while (page) {
      requireValue(!seen.has(page), "Repeated page in SAP response.");
      requireValue(seen.size < 1000, "Too many pages in SAP response.");
      seen.add(page);
      const data = await request(page, { signal });
      requireValue(Array.isArray(data.results));
      for (const item of data.results) rows.push(item);
      if (data.__next == null) break;
      requireValue(valid(data.__next));
      const next = new URL(data.__next, location.origin + "/api/v1/" + page);
      requireValue(next.origin === location.origin && !next.username && !next.password && next.pathname === "/api/v1/" + resource && !next.hash, "Invalid continuation link.");
      page = resource + next.search;
    }
    return rows;
  }

  // Some Integration Suite shells expose only monitoring services at /api/v1/.
  // Use the same workspace reads as Enhanced Package View, never as an authorization fallback.
  async function packageList(signal) {
    if (!isChinaSuite()) return collection("IntegrationPackages", signal);
    const data = await request("", { workspace: true, signal });
    return data.map((p) => {
      requireValue(valid(p?.technicalName) && valid(p.id) && p.id !== "." && p.id !== "..", "Invalid workspace package.");
      return { Id: p.technicalName, Name: p.title, workspace: p.id };
    });
  }

  async function designs(pkg, signal) {
    if (pkg.workspace) {
      const data = await request(encodeURIComponent(pkg.workspace) + "/artifacts/", { workspace: true, signal });
      return data
        .filter((a) => a.type === "IFlow")
        .map((a) => {
          requireValue(valid(a.tooltip), "Missing workspace iFlow ID.");
          return { Id: a.tooltip, Name: a.name, Version: a.semanticVersion || "", PackageId: pkg.Id, locked: a.lockInfo?.isLocked, modified: a.modifiedAt };
        });
    }
    const rows = await collection("IntegrationPackages(" + quoted(pkg.Id) + ")/IntegrationDesigntimeArtifacts", signal);
    requireValue(rows.every((row) => valid(row?.Id) && row.PackageId === pkg.Id && valid(row.Version)));
    return rows;
  }

  function validateRuntime(row, id) {
    requireValue(valid(id) && row?.Id === id && row.Type === "INTEGRATION_FLOW" && valid(row.Status), "Unknown runtime identity or status.");
    return row;
  }

  async function inventory(notice, controller, progress) {
    const { signal } = controller;
    function failed(label, error, runtimeOnly = false) {
      if (signal.aborted) return;
      notice(label + " — " + error.message);
      // Runtime status is an optional enrichment of the design inventory.
      // A monitor HTML/login page or transient runtime failure must not
      // discard designs that were read successfully. Design/catalog session
      // failures still stop the inventory because continuing would schedule
      // more requests against an invalid session.
      if (!runtimeOnly && stopReason(error)) controller.abort();
    }
    const deployed = new Map();
    const runtimeRead = readRuntime();
    const packages = await packageList(signal);
    // Do not schedule reads or open the native package editor under an alias.
    const names = new Set(), workspaces = new Set();
    for (const pkg of packages) {
      requireValue(valid(pkg?.Id) && !names.has(pkg.Id) && (!pkg.workspace || !workspaces.has(pkg.workspace)), "Missing or duplicate package identity. Refresh before continuing.");
      names.add(pkg.Id);
      if (pkg.workspace) workspaces.add(pkg.workspace);
    }
    let completed = 0;
    let nextIndex = 0;
    const rows = [];
    const readPackage = async () => {
      while (nextIndex < packages.length && !signal.aborted) {
        const pkg = packages[nextIndex++];
        try {
          for (const design of await designs(pkg, signal)) rows.push({ design, pkg, id: design.Id, name: design.Name || design.Id });
        } catch (error) {
          failed(pkg?.Id || "Package", error);
        } finally {
          progress(++completed, packages.length, rows.length);
        }
      }
    };
    async function readRuntime() {
      try {
        for (const row of await collection("IntegrationRuntimeArtifacts", signal)) {
          requireValue(valid(row?.Id) && valid(row.Type));
          if (row.Type !== "INTEGRATION_FLOW") continue;
          requireValue(!deployed.has(row.Id), "Duplicate runtime ID.");
          deployed.set(row.Id, validateRuntime(row, row.Id));
        }
        return true;
      } catch (error) {
        failed("Runtime", error, true);
        return false;
      }
    }
    const [complete] = await Promise.all([runtimeRead, ...Array.from({ length: 5 }, readPackage)]);
    const ids = new Map();
    for (const row of rows) {
      if (ids.has(row.id)) {
        ids.get(row.id).ambiguous = true;
        notice("Duplicate design ID excluded — " + row.id);
      } else ids.set(row.id, row);
      if (complete) row.live = deployed.get(row.id) || null;
    }
    const result = [...ids.values()].filter((row) => !row.ambiguous).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    // Keep the design inventory usable when the monitor collection is
    // temporarily unavailable. The caller must surface the unknown runtime
    // state and keep every write action disabled until a successful refresh.
    result.runtimeAvailable = complete;
    return result;
  }

  function status(row) {
    if (row.live === undefined) return "Unknown";
    return row.live?.Status || (row.verifiedRemoval ? "Not deployed" : "Not listed");
  }

  // Preserve the original precision. Do not infer a time zone for a timestamp
  // without one. Comparisons always use the unmodified SAP value.
  function deployedAt(row) {
    const value = row.live?.DeployedOn;
    if (!valid(value)) return "";
    const ticks = /^\/Date\((-?\d+)\)\/$/.exec(value);
    const date = ticks && new Date(Number(ticks[1]));
    const stamp = date && Number.isFinite(date.getTime()) ? date.toISOString() : value;
    return stamp.replace(/^(\d{4}-\d\d-\d\d)T/, "$1 ").replace(/Z$/, " UTC");
  }

  function runtimeResource(row) {
    return "IntegrationRuntimeArtifacts(" + quoted(row.id) + ")";
  }

  async function refreshRow(row, signal) {
    row.live = undefined;
    row.verifiedRemoval = false;
    row.level = null;
    const data = await request(runtimeResource(row), { signal });
    row.live = data === null ? null : validateRuntime(data, row.id);
  }

  async function preflight(row, action, readDesigns = designs, signal) {
    requireValue(row.live !== undefined, "Unknown runtime. Refresh first.");
    const before = row.live;
    const next = { id: row.id };
    const [entries] = await Promise.all([readDesigns(row.pkg, signal), refreshRow(next, signal)]);
    row.live = next.live;
    row.verifiedRemoval = false;
    row.level = null;
    const current = entries.filter((d) => d.Id === row.id);
    requireValue(current.length === 1 && current[0].Version === row.design.Version && current[0].modified === row.design.modified, "Design changed. Refresh first.");
    if (action === "deploy" && before) requireValue(valid(before.DeployedOn), "Cannot identify the previous deployment.");
    if (action === "deploy" || action === "undeploy") {
      if (row.pkg.workspace) requireValue(current[0].Name === row.name && entries.filter((d) => d.Name === row.name).length === 1, "Ambiguous or changed design name.");
      requireValue(!current[0].locked, "Design locked. Review in SAP.");
      requireValue(valid(row.design.Version) && !/^draft$/i.test(row.design.Version), "Save a version before deployment changes.");
    }
    requireValue(before?.Status === row.live?.Status && before?.Version === row.live?.Version && before?.DeployedOn === row.live?.DeployedOn, "Runtime changed. Review before retrying.");
    if (action !== "deploy") requireValue(row.live, "No visible runtime deployment.");
  }

  async function deploy(row, action, check, progress, csrf) {
    const remove = action === "undeploy";
    const prior = row.live?.DeployedOn;

    const token = await csrf();
    const target = remove ? runtimeResource(row) : "DeployIntegrationDesigntimeArtifact?Id=" + quoted(row.id) + "&Version=" + quoted(row.design.Version);
    let sent = false;
    let accepted = false;
    let failed = false;
    try {
      const task = await request(target, {
        method: remove ? "DELETE" : "POST",
        token,
        beforeWrite: async () => {
          await check(true);
          progress("Submitting…");
          sent = true;
        },
      });
      accepted = true;
      let built = remove;
      let observed;
      if (!remove) requireValue(/^[\w.-]+$/.test(task), "Missing or invalid deployment task ID.");
      const deadline = Date.now() + 300000;
      for (let attempt = 0; Date.now() < deadline; attempt++) {
        if (attempt) await delay(Math.min(8000, 1500 + attempt * 500));
        await check();
        if (!built) {
          progress("Building…");
          const build = await request("BuildAndDeployStatus(TaskId=" + quoted(task) + ")");
          requireValue(build.TaskId === task, "Unexpected task ID.");
          if (build.Status === "DEPLOYING") continue;
          if (["FAIL", "FAIL_ON_LICENSE_ERROR"].includes(build.Status)) {
            failed = true;
            throw new Error("Build " + build.Status);
          }
          requireValue(build.Status === "SUCCESS", "Unrecognized build status.");
          built = true;
        }
        progress("Verifying runtime…");
        await refreshRow(row);
        if (remove && row.live === null) {
          // A proxy or a missing route can also return 404. Verify the full collection.
          const current = await collection("IntegrationRuntimeArtifacts");
          requireValue(
            current.every((item) => valid(item?.Id) && valid(item.Type)),
            "Invalid runtime inventory."
          );
          if (!current.some((item) => item.Id === row.id && item.Type === "INTEGRATION_FLOW")) {
            row.verifiedRemoval = true;
            return "Undeployed";
          }
          row.live = undefined;
        }
        // After SUCCESS the previous version can remain visible while the runtime catches up.
        if (remove) continue;
        if (observed) requireValue(observed === deploymentIdentity(row), "Deployment changed. Check SAP.");
        if (!valid(row.live?.DeployedOn) || row.live.DeployedOn === prior) continue;
        requireValue(valid(row.live.Version) && (row.design.Version === "active" || row.live.Version === row.design.Version), "Unexpected deployed version. Check SAP.");
        observed = deploymentIdentity(row);
        if (row.live.Status === "ERROR") {
          failed = true;
          throw new Error("Runtime ERROR");
        }
        if (row.live.Status === "STARTED") return "Started";
      }
      throw new Error("Runtime verification timed out.");
    } catch (error) {
      if (!sent) throw error;
      if (!failed && (accepted || !error.rejected)) error.uncertain = true;
      if (!stopReason(error))
        await refreshRow(row).catch((refreshError) => {
          if (refreshError.sessionPage) error.sessionPage = true;
          else if (stopReason(refreshError)) error.status = refreshError.status;
        });
      throw error;
    }
  }

  // Compatibility path for other shells and tenants without the monitor list command.
  function monitorPath(row) {
    const targets = cpihArtifactJumpTargets({ artifactId: row.id, artifactType: "IFlow", runtimeLocationId: runtime });
    return cpihTenantBase() + targets.find((t) => t.path.startsWith("/shell/monitoring/Artifacts/")).path;
  }

  function visible(element) {
    return element.getClientRects().length && !element.closest("#cpihelperglobal, [aria-hidden=true]");
  }

  function labelOf(control) {
    const doc = control.ownerDocument;
    const labels = (control.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => doc.getElementById(id)?.textContent);
    return [control.getAttribute("aria-label"), control.labels?.[0]?.textContent, ...labels].map((text) => text?.trim().replace(/:$/, ""));
  }

  function knownLevel(value) {
    return ["NONE", "ERROR", "INFO", "DEBUG", "TRACE"].includes(value);
  }

  // SAPUI5 maps a pointer press/release pair to its tap event. A click alone does
  // not open sap.m.Select on the Chinese Integration Suite shell.
  function tap(el) {
    const view = el.ownerDocument.defaultView;
    el.scrollIntoView({ block: "center" });
    const rect = el.getBoundingClientRect();
    for (const type of ["mousedown", "mouseup", "click"]) {
      el.dispatchEvent(new view.MouseEvent(type, { view, bubbles: true, cancelable: true, button: 0, buttons: type === "mousedown" ? 1 : 0, clientX: rect.x + 3, clientY: rect.y + 3 }));
    }
  }

  function closeNews(doc) {
    const dialog = [...doc.querySelectorAll('[role="dialog"]')].find((el) => visible(el) && /^(新闻和通告|News and Announcements)\s/i.test(el.innerText.trim()));
    const close = dialog?.querySelector('button[id$="-closeBtn"]');
    if (close && /^(关闭|Close)$/.test(close.innerText.trim())) tap(close);
    return !!dialog;
  }

  // SAP's announcement can appear behind the manager and trap keyboard focus.
  // Offer its own Close action explicitly. Never change the user's news preference.
  function watchAnnouncements(modal, header, search) {
    const notice = element("div", "multiIflowManager-news");
    notice.hidden = true;
    notice.setAttribute("aria-live", "polite");
    const selector = '.cpiUiAnnouncementsDialog[role="dialog"]';
    const current = () => {
      const dialogs = [...document.querySelectorAll(selector)].filter(visible);
      if (dialogs.length !== 1 || !/^(新闻和通告|News and Announcements)\s/i.test(dialogs[0].innerText.trim())) return null;
      const close = dialogs[0].querySelector('button[id$="-closeBtn"]');
      return close && visible(close) && !close.disabled && /^(关闭|Close)$/.test(close.innerText.trim()) ? close : null;
    };
    const update = () => {
      notice.hidden = !current();
    };
    const dismiss = button("Dismiss SAP news", async () => {
      const close = current();
      if (!close) return update();
      dismiss.disabled = true;
      try {
        tap(close);
        await waitFor(() => !modal.isConnected || !close.isConnected || !visible(close), "News dialog still open.", 5000);
        if (modal.isConnected && search.getClientRects().length && !search.disabled) search.focus({ preventScroll: true });
      } catch {
        // Keep the option available if SAP has not closed the dialog yet.
      } finally {
        dismiss.disabled = false;
        update();
      }
    });
    notice.append("SAP news is open behind this panel and may block typing.", dismiss);
    header.after(notice);
    const onFocus = (event) => {
      if (event.target.closest?.(selector) || (!notice.hidden && modal.contains(event.target))) update();
    };
    document.addEventListener("focusin", onFocus, true);
    update();
    return () => document.removeEventListener("focusin", onFocus, true);
  }

  function designerPath(row) {
    return cpihTenantBase() + cpihArtifactPath(row.pkg.Id, "IFlow", row.id);
  }

  function sameMonitor(win, row) {
    const path = win.location.pathname;
    if (win.location.origin !== location.origin) return false;
    return path === monitorPath(row) || path === cpihTenantBase() + "/shell/monitoring/Artifacts/" + cpihMonitorFilter(null, { artifact: row.id });
  }

  function sapLogField(doc, row) {
    const details = doc.querySelector("#ARTIFACTSDETAILS_OBJECTPAGELAYOUT");
    const control = details?.querySelector("#selLogLevel");
    if (!control || !visible(control)) return null;
    const value = (label) => [...details.querySelectorAll("span.sapMLabel")].find((l) => label.test(l.textContent.trim()))?.nextElementSibling?.textContent.trim();
    if (value(/^(ID|标识)$/i) !== row.id || value(/^(Version|版本)$/i) !== row.live.Version) return null;
    if (![...details.querySelectorAll("a[href]")].some((a) => a.href === location.origin + designerPath(row))) return null;
    const level = control.querySelector("#selLogLevel-hiddenInput")?.value;
    return knownLevel(level) ? { control, level, sap: true } : null;
  }

  function selectExactRow(doc, row) {
    const matches = [...doc.querySelectorAll('tr[id*="ARTIFACTS_TABLE-"] td[role="gridcell"]')].filter((td) => visible(td) && td.textContent.trim() === row.name);
    if (matches.length === 1 && matches[0].closest("tr").getAttribute("aria-selected") !== "true") {
      tap(matches[0]);
      return true;
    }
    return false;
  }

  function logField(doc, row) {
    if (doc.querySelector("#selLogLevel")) return sapLogField(doc, row);
    const fields = [...doc.querySelectorAll('select, [role="combobox"]')].filter((el) => visible(el) && labelOf(el).some((name) => /^log level$/i.test(name)));
    if (fields.length !== 1) return null;
    const control = fields[0];
    const scope = control.closest('main, [role="main"], .sapMPage') || doc.body;
    const ids = [...scope.querySelectorAll("label, span, bdi, dt")].filter((el) => /^(artifact )?id:?$/i.test(el.textContent.trim()) && visible(el));
    const values = ids
      .map((el) => {
        const target = doc.getElementById(el.getAttribute("for")) || el.nextElementSibling || el.parentElement.nextElementSibling;
        return target && visible(target) ? (target.value || target.textContent).trim() : "";
      })
      .filter(Boolean);
    if (!values.length || values.some((id) => id !== row.id)) return null;
    const value = control.selectedOptions?.[0]?.textContent || control.value || control.querySelector(".sapMSltLabel")?.textContent || control.textContent;
    const level = value.trim().toUpperCase();
    return knownLevel(level) ? { control, level } : null;
  }

  async function waitFor(read, message, timeout = 10000, signal, watchControls = false) {
    const deadline = Date.now() + timeout;
    do {
      const value = read();
      if (value) return value;
      if (signal?.aborted) throw Object.assign(stoppedBeforeSubmission(), { message: "Stopped before submission. Check the SAP page." });
      // Background tabs throttle timers. Wake as soon as SAP renders a control.
      await new Promise((resolve) => {
        const observer = new MutationObserver(wake);
        const timer = setTimeout(wake, 200);
        function wake() {
          clearTimeout(timer);
          signal?.removeEventListener("abort", wake);
          observer.disconnect();
          resolve();
        }
        signal?.addEventListener("abort", wake, { once: true });
        const options = { subtree: true, childList: true, characterData: true };
        // SAPUI5 may reveal a cached menu or enable an existing button without
        // adding any nodes. Keep polling as a fallback for CSS-only changes.
        if (watchControls) options.attributeFilter = ["hidden", "aria-hidden", "disabled", "aria-disabled", "style", "class"];
        observer.observe(document.body || document.documentElement, options);
      });
    } while (Date.now() < deadline);
    throw new Error(message);
  }

  async function loadMonitor(win, row) {
    requireValue(!win.closed, "Monitor closed.");
    let nextSelection = 0;
    const field = await waitFor(
      () => {
        requireValue(!win.closed, "Monitor closed.");
        if (!sameMonitor(win, row) || win.document.readyState !== "complete" || closeNews(win.document)) return null;
        const doc = win.document;
        const field = logField(doc, row);
        if (field) return field;
        // SAP can reselect the first fuzzy result after the initial table render.
        if (doc.querySelector("#selLogLevel") && Date.now() >= nextSelection) {
          selectExactRow(doc, row);
          nextSelection = Date.now() + 2000;
        }
        return null;
      },
      "Cannot verify the artifact ID and Log Level in SAP.",
      row.pkg.workspace ? 150000 : 10000
    );
    row.level = field.level;
    row.readAt = new Date().toLocaleTimeString();
    return field;
  }

  async function setLevel(win, row, field, target, check, remember) {
    const { control } = field;
    const readOnly = ":disabled, [aria-disabled=true], [readonly], .sapMSltDisabled, .sapMSltReadonly";
    // UI5's hidden form input is read-only even when its interactive combobox is enabled.
    const editable = () => !control.matches(readOnly) && !control.querySelector("[role=combobox]:is([aria-readonly=true],[aria-disabled=true])");
    requireValue(editable(), "Log Level is read-only.");
    const native = control.tagName === "SELECT";
    if (!field.sap && !native) control.click();
    let nextOpen = 0;
    const chinese = { NONE: "无", INFO: "信息", ERROR: "错误", DEBUG: "调试", TRACE: "跟踪" };
    const option = await waitFor(
      () => {
        if (field.sap && closeNews(win.document)) {
          nextOpen = Date.now() + 700;
          return null;
        }
        const combo = field.sap ? control.querySelector("[role=combobox]") : control;
        const list = win.document.getElementById(combo?.getAttribute("aria-controls"));
        if (field.sap && !list && Date.now() >= nextOpen) {
          requireValue(sameMonitor(win, row) && logField(win.document, row)?.control === control && editable(), "Log control changed.");
          tap(control);
          nextOpen = Date.now() + 2000;
          return null;
        }
        const options = native ? [...control.options] : [...(list?.querySelectorAll('[role="option"]') || [])].filter(visible);
        const match = options.filter((el) => [target, chinese[target]].includes(el.textContent.trim().toUpperCase()));
        return match.length === 1 && match[0];
      },
      "Log level option unavailable.",
      field.sap ? 20000 : 10000
    );
    requireValue(!option.matches(":disabled, [aria-disabled=true]"), "Log level option disabled.");
    await check(true);
    if (remember) await remember();
    await check();
    const latest = logField(win.document, row);
    requireValue(sameMonitor(win, row) && latest?.control === control && latest.level === field.level && option.isConnected, "Monitor changed. No update sent.");
    requireValue(editable() && !option.matches(":disabled, [aria-disabled=true]"), "Log level option disabled.");
    if (native) {
      control.selectedIndex = option.index;
      control.dispatchEvent(new win.Event("change", { bubbles: true }));
    } else if (field.sap) tap(option);
    else option.click();
    row.level = null;
    try {
      if (field.sap) {
        const dialog = await waitFor(() => [...win.document.querySelectorAll("[role=alertdialog], [role=dialog]")].find((el) => visible(el) && /^(变更日志级别|Change Log Level)/i.test(el.innerText.trim())), "Log level confirmation missing.");
        const message = dialog.innerText.toLowerCase();
        const change = [...dialog.querySelectorAll("button")].filter((b) => visible(b) && !b.disabled && /^(更改|Change)$/i.test(b.innerText.trim()));
        const transition = message.includes("从 '" + chinese[field.level] + "' 更改为 '" + chinese[target] + "'") || message.includes(("from '" + field.level + "' to '" + target + "'").toLowerCase());
        await check();
        requireValue(transition && change.length === 1 && change[0].isConnected && sameMonitor(win, row) && sapLogField(win.document, row)?.control === control, "Unexpected log confirmation.");
        tap(change[0]);
        await waitFor(() => !dialog.isConnected || !visible(dialog), "SAP did not accept the log change.");
      }
      await waitFor(() => logField(win.document, row)?.level === target, "SAP did not confirm the selection.");
      // The next check reads an independent SAP document.
      await delay(900);
      row.level = target;
    } catch (error) {
      error.uncertain = true;
      throw error;
    }
  }

  // A page may only receive work from the broker if it was created for that task.
  // Use the official activation hook. A regular SAP tab receives no job.
  let offered = false;
  function offerTab() {
    if (offered || !/\/shell\/(monitoring\/Artifacts\/|design\/contentpackage\/)/.test(location.pathname)) return;
    offered = true;
    const port = chrome.runtime.connect({ name: "multiIflowManager:agent" });
    let connected = true;
    let release;
    port.onDisconnect.addListener(() => {
      connected = false;
      release?.();
    });
    port.onMessage.addListener(async (message) => {
      if (message.release) {
        release?.();
        return;
      }
      const { path, action, row, keepOpen } = message;
      const check = async (beforeWrite = false) => {
        if (beforeWrite) {
          // Stop may have been clicked while SAP was loading. Rejoin the
          // original manager before touching the final write control.
          port.postMessage({ readyToSubmit: true });
          await new Promise((resolve) => (release = resolve));
          release = null;
        }
        const key = plugin.id + "---isActive";
        requireValue((await chrome.storage.sync.get(key))[key] === true && connected, "Batch interrupted.");
      };
      const progress = (text, submitting = false, phase) => port.postMessage({ progress: text, submitting, phase });
      try {
        await check();
        requireValue(row.id === row.design.Id && row.pkg.Id === row.design.PackageId, "Invalid flow.");
        let result;
        if (action === "deploy") {
          requireValue(path === packagePath(row), "Package changed.");
          // Submissions in one package must not overlap. Other packages can load independently.
          result = await navigator.locks.request(storageKey("deploy:" + row.pkg.Id), () => submitFromPackage(row, check, progress));
        } else {
          requireValue(["trace", "restore", "read"].includes(action) && path === monitorPath(row), "Invalid monitor request.");
          result = await logAction(window, row, action, check, progress);
        }
        const reusable = keepOpen && action === "deploy" && packageReady(row);
        if (connected) port.postMessage({ result, level: row.level, reusable });
      } catch (error) {
        if (connected) port.postMessage({ error: error.message, uncertain: !!error.uncertain, status: error.status, sessionPage: !!error.sessionPage });
      }
    });
  }

  function packagePath(row) {
    return cpihTenantBase() + cpihPackagePath(row.pkg.Id);
  }

  function managerPort(channel) {
    if (channel?.port) return channel.port;
    const port = chrome.runtime.connect({ name: "multiIflowManager:manager" });
    if (channel) {
      channel.port = port;
      port.onDisconnect.addListener(() => {
        if (channel.port === port) channel.port = null;
      });
    }
    return port;
  }

  // A preloaded page and a page awaiting its next row are both idle. Keep
  // the broker reachable during long starts, but release idle pages on Stop.
  function parkPackage(channel, signal) {
    const { port } = channel;
    const keepAlive = setInterval(() => {
      try {
        port.postMessage({ ping: true });
      } catch {
        discard();
      }
    }, 15000);
    function take() {
      clearInterval(keepAlive);
      signal.removeEventListener("abort", discard);
      port.onDisconnect.removeListener(take);
      channel.take = null;
    }
    function discard() {
      take();
      if (channel.port === port) channel.port = null;
      port.disconnect();
    }
    channel.take = take;
    port.onDisconnect.addListener(take);
    if (signal.aborted) discard();
    else signal.addEventListener("abort", discard, { once: true });
  }

  function closePackage(channel) {
    channel?.take?.();
    channel?.port?.disconnect();
    if (channel) channel.port = null;
  }

  function backgroundStep(row, action, progress, channel, signal, canRelease) {
    return new Promise((resolve, reject) => {
      channel?.take?.();
      const port = managerPort(channel);
      let done = false;
      let sent = false;
      const timer = setTimeout(() => finish({ error: "SAP timed out. Check the monitor.", uncertain: sent }), 225000);
      // Messages keep an active MV3 job alive even during a slow SAP page load.
      const keepAlive = setInterval(() => {
        try {
          port.postMessage({ ping: true });
        } catch {
          disconnected();
        }
      }, 15000);
      function finish(message) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(keepAlive);
        signal?.removeEventListener("abort", cancel);
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(disconnected);
        if (!channel || message.error || !message.reusable) {
          if (channel) channel.port = null;
          port.disconnect();
        } else parkPackage(channel, signal);
        if (message.error) reject(Object.assign(new Error(message.error), { uncertain: message.uncertain, stopped: message.stopped, status: message.status, sessionPage: !!message.sessionPage }));
        else resolve(message);
      }
      function disconnected() {
        finish({ error: chrome.runtime.lastError?.message || "Background service disconnected.", uncertain: sent });
      }
      function cancel() {
        if (!sent) finish({ error: signal.reason, stopped: true });
      }
      function receive(message) {
        if (done) return;
        if (message.readyToSubmit) {
          if (signal?.aborted) return cancel();
          if (sent || action === "read") return finish({ error: "Unexpected submission request.", uncertain: sent });
          // The owner may switch runtime while a temporary SAP page loads.
          // Check synchronously in the same turn as the single release.
          if (!canRelease?.()) return finish({ error: "Tenant or runtime changed. Refresh first.", stopped: true });
          // From this point on keep the port alive to verify the outcome.
          sent = true;
          try {
            port.postMessage({ release: true });
          } catch {
            disconnected();
          }
        } else if (message.progress) {
          progress(message.progress, message.submitting, message.phase);
        } else finish(message);
      }
      port.onDisconnect.addListener(disconnected);
      port.onMessage.addListener(receive);
      if (signal?.aborted) return cancel();
      signal?.addEventListener("abort", cancel, { once: true });
      const { id, name, pkg, design, live } = row;
      const { Id, Version, modified, PackageId } = design;
      const snapshot = {
        id,
        name,
        approvedLevel: row.approvedLevel,
        pkg: { Id: pkg.Id, workspace: pkg.workspace },
        design: { Id, Version, modified, PackageId },
        live: live && { Status: live.Status, Version: live.Version, DeployedOn: live.DeployedOn },
      };
      try {
        port.postMessage({ action, path: action === "deploy" ? packagePath(row) : monitorPath(row), row: snapshot, keepOpen: !!channel });
      } catch {
        disconnected();
      }
    });
  }

  function enabled(button) {
    return button && visible(button) && !button.matches(":disabled") && !button.closest('[aria-disabled="true"],[inert]') && getComputedStyle(button).visibility === "visible";
  }

  function matchesPackageRow(tr, row) {
    return tr?.querySelector(".sapMObjectIdentifierTitle")?.textContent.trim() === row.name && [...tr.querySelectorAll("td")].some((td) => td.innerText.trim() === row.design.Version);
  }

  function packageButton(row) {
    const route = new URL(packagePath(row), location.origin);
    requireValue(location.pathname === route.pathname, "Wrong package page.");
    const matches = [...document.querySelectorAll("tr")].filter((tr) => matchesPackageRow(tr, row) && visible(tr));
    requireValue(matches.length <= 1, "Ambiguous package row.");
    const buttons = matches[0]?.querySelectorAll('button[title="Actions"],button[title="操作"]');
    return buttons?.length === 1 && enabled(buttons[0]) && buttons[0];
  }

  function packageReady(row) {
    return location.pathname === new URL(packagePath(row), location.origin).pathname && document.readyState === "complete" && ![...document.querySelectorAll("[role=dialog],[role=alertdialog],.sapMActionSheet,[role=menu]")].some(visible);
  }

  // A dismissed confirmation can advance the first read, never prove a
  // deployment. Keep polling if the runtime still shows the previous version.
  function waitForSubmitDialog(dialog) {
    if (!dialog?.isConnected || !visible(dialog)) return;
    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!dialog.isConnected || !visible(dialog)) finish();
      });
      const timer = setTimeout(finish, 150);
      function finish() {
        clearTimeout(timer);
        observer.disconnect();
        resolve();
      }
      observer.observe(dialog, { attributes: true, attributeFilter: ["hidden", "aria-hidden", "style", "class"] });
      observer.observe(dialog.parentNode, { childList: true });
    });
  }

  // Only the manager's own page has a cancellation signal. Dedicated pages
  // request release exactly once over their port, immediately before submission.
  async function submitFromPackage(row, check, progress, signal) {
    const local = !!signal;
    const waitControl = (read, message, timeout) => waitFor(read, message, timeout, signal, true);
    if (!local) progress("Locating iFlow in SAP…", false, "page");
    const dialogs = () => [...document.querySelectorAll("[role=dialog],[role=alertdialog]")].filter(visible);
    // Only the dedicated temporary pages may dismiss the SAP news popup.
    const news = () => !local && closeNews(document);
    const open = local
      ? packageButton(row)
      : await waitControl(
          () => {
            if (document.readyState === "loading" || news() || dialogs().length) return null;
            return packageButton(row);
          },
          "Could not verify the package row and version. Check SAP.",
          95000
        );
    const originalRow = open?.closest("tr");
    const path = new URL(packagePath(row), location.origin).pathname;
    function verifyRow() {
      requireValue(location.pathname === path, "Package route changed.");
      requireValue(open.isConnected && open.closest("tr") === originalRow, "Package action moved or replaced.");
      // UI5 can mark the table aria-hidden while the modal owns focus.
      // Require the same rendered row and binding, even if the button survived.
      requireValue(originalRow.getClientRects().length && matchesPackageRow(originalRow, row), "Package row or version changed.");
      for (const title of document.querySelectorAll("tr .sapMObjectIdentifierTitle")) {
        if (title.textContent.trim() !== row.name) continue;
        const tr = title.closest("tr");
        requireValue(tr === originalRow || !tr.getClientRects().length || !matchesPackageRow(tr, row), "Ambiguous package row.");
      }
    }
    // On the user's page, reject stale selections before opening a SAP menu.
    progress(local ? "Checking current version…" : "Opening deployment dialog…", false, "row");
    if (local) await preflight(row, "deploy", designs, signal);
    await check(local);
    requireValue(open && (!local || packageReady(row)) && open === packageButton(row), "Package changed.");
    verifyRow();
    tap(open);
    function menuItem() {
      if (news()) return null;
      const matches = [...document.querySelectorAll(".sapMActionSheet button,[role=menuitem]")].filter((b) => visible(b) && /^(部署|Deploy)$/i.test(b.innerText.trim()));
      return matches.length === 1 && enabled(matches[0]) && matches[0];
    }
    const deploy = await waitControl(menuItem, "Deploy is unavailable. Check access and locks.", 15000);
    await check(local);
    requireValue(menuItem() === deploy && dialogs().every((d) => d.contains(deploy)), "Deploy menu changed.");
    verifyRow();
    tap(deploy);
    function dialogButton(dialog, pattern) {
      const buttons = [...dialog.querySelectorAll("button")].filter((b) => visible(b) && pattern.test(b.innerText.trim()));
      return buttons.length === 1 && enabled(buttons[0]) && buttons[0];
    }
    const profileSelector = '[id$="--runtimeProfile-hiddenInput"]';
    const deployLabel = /^(部署|Deploy)$/i;
    function verifyTarget(dialog, profile) {
      requireValue(profile.value === "iflmap", "Unexpected runtime profile.");
      const text = dialog.innerText;
      requireValue(text.includes("Cloud Integration") && ["'" + row.name + "'", '"' + row.name + '"', "‘" + row.name + "’"].some((n) => text.includes(n)), "Deployment target changed.");
    }
    // Capture all three references together before yielding to SAP again.
    const { dialog, profile, submit } = await waitControl(() => {
      if (news()) return null;
      const active = dialogs();
      if (active.length !== 1 || !active[0].matches("[role=dialog]")) return null;
      const dialog = active[0];
      const profiles = dialog.querySelectorAll(profileSelector);
      requireValue(profiles.length <= 1, "Ambiguous runtime profile.");
      if (!profiles.length) return null;
      const profile = profiles[0];
      verifyTarget(dialog, profile);
      const submit = dialogButton(dialog, deployLabel);
      return submit && { dialog, profile, submit };
    }, "Cannot confirm SAP target and profile.", 20000);
    const cancelButton = () => dialogButton(dialog, /^(取消|Cancel)$/i);
    const cancel = local && cancelButton();
    function ready() {
      verifyRow();
      const active = dialogs();
      requireValue(active.length <= 1, "Another SAP dialog is open.");
      requireValue(active[0] === dialog && dialog.matches("[role=dialog]"), "Deployment dialog closed or replaced.");
      const profiles = dialog.querySelectorAll(profileSelector);
      requireValue(profiles.length === 1 && profiles[0] === profile, "Runtime profile control changed.");
      verifyTarget(dialog, profile);
      const actions = [...dialog.querySelectorAll("button")].filter((b) => visible(b) && deployLabel.test(b.innerText.trim()));
      requireValue(actions.length === 1 && actions[0] === submit, "Deploy button removed, replaced or ambiguous.");
      return enabled(submit);
    }
    try {
      progress("Verifying version and runtime…", false, "dialog");
      await preflight(row, "deploy", designs, signal);
      // Only the original visible control may settle. After a delay, renew
      // the SAP baseline check before requesting the single broker release.
      if (!ready()) {
        await waitControl(ready, "Deploy button remains disabled.", 1200);
        await preflight(row, "deploy", designs, signal);
        requireValue(ready(), "Deploy button disabled again.");
      }
      await check(true);
      requireValue(ready(), "Deploy button disabled before submission.");
    } catch (error) {
      // Never close a different dialog or touch Cancel after a possible write.
      if (local && dialogs().length) {
        try {
          if (cancel && ready() && cancelButton() === cancel) tap(cancel);
          else error.message += " Check the SAP dialog.";
        } catch {
          error.message += " Check the SAP dialog.";
        }
      }
      throw error;
    }
    const prior = row.live?.DeployedOn;
    progress("Submitting in SAP…", true);
    tap(submit);
    try {
      // Leave the page alive until SAP has created a new deployment. Never repeat a write.
      const until = Date.now() + 60000;
      await waitForSubmitDialog(dialog);
      do {
        await check();
        await refreshRow(row);
        if (row.live?.DeployedOn && row.live.DeployedOn !== prior && row.live.Version === row.design.Version) {
          const { Id, Type, Version, Status, DeployedOn } = row.live;
          return { Id, Type, Version, Status, DeployedOn };
        }
        const error = dialogs().find((d) => /^(Error|错误)\s/i.test(d.innerText.trim()));
        if (error) throw new Error("SAP reported a deployment error. Check SAP.");
        await delay(650);
      } while (Date.now() < until);
      throw new Error("No new deployment found. Check SAP.");
    } catch (error) {
      error.uncertain = true;
      throw error;
    }
  }

  async function verifyStart(row, stamp, check, progress) {
    const deadline = Date.now() + 300000;
    try {
      for (let attempt = 0; Date.now() < deadline; attempt++) {
        await check();
        await refreshRow(row);
        requireValue(row.live?.DeployedOn === stamp && row.live.Version === row.design.Version, "Deployment changed. Check SAP.");
        if (row.live.Status === "STARTED") return "Started";
        if (row.live.Status === "ERROR") throw Object.assign(new Error("Runtime ERROR"), { runtimeFailed: true });
        progress("Waiting for start…");
        await delay(Math.min(6000, 600 + attempt * 250));
      }
      throw new Error("Start not confirmed. Check SAP.");
    } catch (error) {
      if (!error.runtimeFailed) error.uncertain = true;
      throw error;
    }
  }

  function storageKey(suffix) {
    return "multiIflowManager:" + location.origin + ":" + suffix;
  }

  // Same monitoring commands as CPI Helper's getIflowInfoExtended and setLogLevel.
  // Limited to the China shell where the SAP UI contract has been verified.
  // Keep responses out of the shared cache and reject login redirects.
  const monitorService = "/Operations/com.sap.it.op.tmn.commands.dashboard.webui.";
  async function monitorRequest(command, body, token) {
    const headers = {};
    if (body) {
      headers["Content-Type"] = "application/json;charset=UTF-8";
      headers["X-CSRF-Token"] = token;
    } else if (command.startsWith("IntegrationComponentDetailCommand")) headers.Accept = "application/json";
    let response;
    try {
      response = await sapFetch(monitorService + command, { method: body ? "POST" : "GET", headers, body, signal: AbortSignal.timeout(15000) });
      if (!response.ok) {
        if (response.status === 404 && command.startsWith("IntegrationComponentsListCommand")) {
          await responseText(response);
          return null;
        }
        discard(response.body);
        throw sapError(response.status);
      }
      return await responseText(response);
    } catch (error) {
      if (error instanceof TypeError || error.name === "TimeoutError") throw new Error("Connection interrupted. Check SAP and your network.");
      throw error;
    }
  }

  function monitorXml(text, type) {
    const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
    requireValue(root.localName === "com.sap.it.op.tmn.commands.dashboard.webui." + type && !root.querySelector("parsererror"), "Unexpected SAP monitoring response.");
    return root;
  }

  async function monitorIndex() {
    const text = await monitorRequest("IntegrationComponentsListCommand?runtimeLocationId=" + runtime);
    if (text === null) return null;
    const root = monitorXml(text, "IntegrationComponentsListResponse");
    const index = new Map();
    for (const entry of root.querySelectorAll(":scope > artifactInformations")) {
      const fields = new Map();
      for (const child of entry.children) {
        const name = child.localName;
        if (name !== "tags") fields.set(name, fields.has(name) || child.children.length ? null : child.textContent);
      }
      const value = (key) => fields.get(key);
      if (value("type") !== "INTEGRATION_FLOW" || value("nodeType") !== "IFLMAP" || value("runtimeLocationId") !== runtime) continue;
      const id = value("symbolicName");
      requireValue(valid(id), "Ambiguous monitoring identity. Refresh first.");
      index.set(id, index.has(id) ? null : { id: value("id"), version: value("version"), stamp: value("deployedOn"), status: value("semanticState") });
    }
    return index;
  }

  async function readDetails(row, entry) {
    requireValue(
      valid(entry?.id) && entry.version === row.live?.Version && entry.status === "STARTED" && valid(row.live?.DeployedOn) && entry.stamp?.replace(/Z$/, "") === row.live.DeployedOn.replace(/Z$/, ""),
      "Runtime changed or ambiguous. Refresh first."
    );
    const text = await monitorRequest("IntegrationComponentDetailCommand?artifactId=" + encodeURIComponent(entry.id) + "&runtimeLocationId=" + runtime);
    let detail;
    try {
      detail = JSON.parse(text);
    } catch {
      throw new Error("Invalid monitoring detail. Check the session.");
    }
    const info = detail?.artifactInformation;
    requireValue(
      info?.id === entry.id && info.symbolicName === row.id && info.version === entry.version && info.nodeType === "IFLMAP" && info.type === "INTEGRATION_FLOW" && info.semanticState === "STARTED" && info.deployState === "DEPLOYED",
      "Unexpected artifact or runtime state."
    );
    const log = detail.logConfiguration;
    requireValue(knownLevel(log?.logLevel) && typeof log.traceActive === "boolean" && typeof log.debugActive === "boolean" && !(log.traceActive && log.debugActive), "Unknown SAP log configuration.");
    // SAP keeps logLevel=INFO even while temporary Trace is active.
    return log.traceActive ? "TRACE" : log.debugActive ? "DEBUG" : log.logLevel;
  }

  async function monitorToken() {
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(reject, 15000);
      });
      const token = await Promise.race([getCsrfToken(false), timeout]);
      requireValue(valid(token) && !/^(required|fetch)$/i.test(token));
      return token;
    } catch {
      throw new Error("Missing CSRF token. Check your session.");
    } finally {
      clearTimeout(timer);
    }
  }

  function traceKey(row) {
    return storageKey("trace:" + row.id);
  }

  function deploymentIdentity(row) {
    return JSON.stringify([row.pkg.Id, row.live?.Version, row.live?.DeployedOn]);
  }

  function restoreLevel(row, saved) {
    return valid(row.live?.Version) && valid(row.live?.DeployedOn) && saved?.identity === deploymentIdentity(row) && knownLevel(saved.level) && saved.level !== "TRACE" ? saved.level : null;
  }

  // Share only overlapping reads. A later operation must see the current design.
  function batchDesignReader() {
    const loading = new Map();
    return (pkg, signal) => {
      const id = pkg.workspace || pkg.Id;
      if (!loading.has(id))
        loading.set(
          id,
          designs(pkg, signal).finally(() => loading.delete(id))
        );
      return loading.get(id);
    };
  }

  function monitorBatch(savedLevels) {
    let index, token, listError;
    return {
      savedLevels,
      lookup() {
        if (!isChinaSuite()) return null;
        // After a shared rejection, later rows must not start any new detail
        // reads or preflight requests using a hint from a previous batch.
        if (listError) throw listError;
        return (index ??= monitorIndex().catch((error) => {
          listError = error;
          throw error;
        }));
      },
      csrf: () => (token ??= monitorToken()),
      readDesigns: batchDesignReader(),
    };
  }

  async function directMonitor(row, action, check, progress, entry, level, token, saved) {
    if (action === "read") return { level, result: level };
    const key = traceKey(row);
    const identity = deploymentIdentity(row);
    const storage = chrome.storage.local;
    const target = logTarget(action, level, saved, identity);
    if (level === target) return { level, result: action === "trace" ? "Trace already active" : "unchanged" };
    // A previous confirmed Trace can already have expired. Start a new record
    // before submitting so an uncertain retry cannot inherit confirmation.
    const record = action === "trace";
    if (record) await storage.set({ [key]: { level, identity } });
    let submitted = false;
    let accepted = false;
    try {
      await check(true);
      progress(action === "trace" ? "Setting Trace…" : "Restoring " + target + "…");
      const body = JSON.stringify({ artifactSymbolicName: row.id, mplLogLevel: target, nodeType: "IFLMAP", runtimeLocationId: runtime });
      submitted = true;
      const text = await monitorRequest("IntegrationComponentSetMplLogLevelCommand", body, token);
      accepted = true;
      const root = monitorXml(text, "IntegrationComponentSetMplLogLevelResponse");
      const config = root.querySelector(":scope > logConfiguration");
      requireValue(config?.querySelector("logLevel")?.textContent === target && !root.querySelector("error") && (target !== "TRACE" || config.querySelector("traceActive")?.textContent === "true"), "Invalid log level acknowledgement.");
      progress("Verifying log level…");
      const before = row.live;
      const verified = { id: row.id };
      const [actual] = await Promise.all([readDetails(row, entry), refreshRow(verified)]);
      row.live = verified.live;
      requireValue(row.live?.DeployedOn === before.DeployedOn && row.live.Version === before.Version && row.live.Status === "STARTED", "Deployment changed. Check SAP.");
      requireValue(actual === target, "Log level change not confirmed by SAP.");
      return { level: actual, result: "verified" };
    } catch (error) {
      // A definite refusal must not give us ownership of someone else's
      // future Trace. Preserve the baseline for an uncertain submission.
      if (record && (!submitted || (!accepted && error.rejected))) {
        if (saved && (saved.identity !== identity || !saved.confirmed)) await storage.set({ [key]: saved });
        else await storage.remove(key);
      }
      if (submitted && (accepted || !error.rejected)) error.uncertain = true;
      throw error;
    }
  }

  function logTarget(action, level, saved, identity) {
    if (action === "trace") {
      requireValue(level === "TRACE" || !saved || saved.identity !== identity || saved.level === level, "Saved level differs. Review in SAP.");
      return "TRACE";
    }
    requireValue(saved?.identity === identity && knownLevel(saved.level) && saved.level !== "TRACE", "No saved level for this deployment.");
    requireValue(level === saved.level || level === "TRACE", "Changed outside this plugin. Skipped.");
    return saved.level;
  }

  async function logAction(win, row, action, check, progress) {
    requireValue(row.live.Status === "STARTED", "Start the iFlow first.");
    progress("Reading monitor…");
    const field = await loadMonitor(win, row);
    await preflight(row, action);
    row.level = field.level;
    if (action === "read") return row.level;
    const key = traceKey(row);
    const storage = chrome.storage.local;
    const saved = (await storage.get(key))[key];
    requireValue(valid(row.live.Version) && valid(row.live.DeployedOn), "Cannot identify the current deployment.");
    const identity = deploymentIdentity(row);
    logTarget(action, row.level, saved, identity);
    if (action === "restore") requireValue(row.approvedLevel === saved.level, "Saved level changed. Review again.");
    if (action === "trace") {
      if (row.level === "TRACE") return "Trace already active";

      progress("Setting Trace…", true);
      await setLevel(win, row, field, "TRACE", check, () => storage.set({ [key]: { level: field.level, identity } }));
      return "changed";
    }

    if (row.level !== saved.level) {
      progress("Restoring " + saved.level + "…", true);
      await setLevel(win, row, field, saved.level, check);
      return "changed";
    }
    return "unchanged";
  }

  async function monitorAction(row, action, check, progress, batch, approvedLevel, signal, canRelease) {
    requireValue(row.live?.Status === "STARTED", "Start the iFlow first.");
    const key = traceKey(row);
    const saved = batch.savedLevels?.[key];
    if (action === "restore") {
      requireValue(approvedLevel, "No saved level for this deployment.");
      requireValue(approvedLevel === restoreLevel(row, saved), "Saved level changed. Review again.");
    }
    row.level = null;
    progress("Reading monitor…");
    const change = action !== "read";
    // A previously verified component ID is only a hint for scheduling the detail
    // read. Every batch still fetches and validates an independent, fresh list.
    const hint = row.component;
    const list = batch.lookup();
    const detail = hint ? readDetails(row, hint) : Promise.resolve(list).then((index) => index && readDetails(row, index.get(row.id)));
    const [index, initialLevel, token] = await Promise.all([list, detail, change && isChinaSuite() ? batch.csrf() : null, change && isChinaSuite() ? preflight({ ...row }, action, batch.readDesigns, signal) : null]);
    let first;
    if (index) {
      const entry = index.get(row.id);
      if (hint) {
        requireValue(entry?.id === hint.id && entry.status === hint.status && entry.version === hint.version && entry.stamp === hint.stamp, "Runtime changed. Refresh first.");
      }
      row.component = entry;
      first = await directMonitor(row, action, check, progress, entry, initialLevel, token, saved);
    } else {
      first = await backgroundStep({ ...row, approvedLevel }, action, progress, null, signal, canRelease);
    }
    const level = first.level;
    if (first.result === "changed") {
      row.level = null;
      try {
        progress("Verifying log level…");
        await check();

        const verified = await backgroundStep(row, "read", progress);
        requireValue(verified.level === level, "Log level change not confirmed by SAP.");
      } catch (error) {
        error.uncertain = true;
        throw error;
      }
    }
    requireValue(knownLevel(level), "Unknown log level.");
    row.level = level;
    row.readAt = new Date().toLocaleTimeString();
    row.logNote = "";
    const changed = ["changed", "verified"].includes(first.result);
    const storage = chrome.storage.local;
    if (action === "restore" && !changed && saved?.confirmed !== true) {
      row.logNote = "Original level retained · recheck in SAP";
      throw Object.assign(new Error("Trace not yet confirmed. Check SAP before restoring again."), { uncertain: true });
    }
    // Only retire a verified Trace after a fresh read of this exact deployment.
    // A delayed write can still take effect after an uncertain submission.
    try {
      if (action === "restore") {
        await storage.remove(key);
        return changed ? "Restored " + level : "Already " + level + " · no change";
      }
      if (level === "TRACE") {
        const record = changed ? (await storage.get(key))[key] : saved;
        const target = restoreLevel(row, record);
        row.logNote = target ? "Restore to " + target : "No saved level";
        if (target && !record.confirmed && (changed || action === "read")) await storage.set({ [key]: { ...record, confirmed: true } });
      } else if (action === "read" && saved?.confirmed && restoreLevel(row, saved) === level) {
        await storage.remove(key);
        row.logNote = "Back to original level";
      }
    } catch {
      // SAP already confirmed the result. Do not encourage another write.
      row.logNote = "Check local storage";
      return level + " · local record not updated";
    }
    return changed ? "Trace enabled" : first.result;
  }

  function element(tag, className = "", text = "") {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }

  function field(tag, label) {
    const el = element(tag);
    el.setAttribute("aria-label", label);
    return el;
  }

  function button(label, handler, variant = "") {
    const el = element("button", "ui button " + variant, label);
    el.type = "button";
    el.addEventListener("click", handler);
    return el;
  }

  function checkbox(label, handler) {
    const el = field("input", label);
    el.type = "checkbox";
    el.addEventListener("change", () => handler(el.checked));
    return el;
  }

  // Independent packages can progress separately. In ordered mode only
  // adjacent items in the same package may be folded into one queue.
  function planBatch(work, action, ordered) {
    const workspace = action === "deploy" && work.every((row) => row.pkg.workspace);
    const parallel = action === "deploy" && !ordered;
    const limit = parallel ? concurrency.deploy : action === "read" ? concurrency.monitorPages : action === "trace" || action === "restore" ? concurrency.logChanges : 1;
    if (!workspace) return { parallel, limit, queues: work.map((row) => [row]) };
    const queues = [];
    const packages = new Map();
    for (const row of work) {
      const id = row.pkg.Id;
      const last = queues.at(-1);
      const group = parallel ? packages.get(id) : last?.[0].pkg.Id === id && last;
      if (group) group.push(row);
      else {
        const queue = [row];
        queues.push(queue);
        if (parallel) packages.set(id, queue);
      }
    }
    return { parallel, limit, queues };
  }

  function openManager(helper) {
    if ((!isChinaSuite() && helper.cpiPlatform !== "cf") || helper.runtimeLocationId !== runtime) {
      showToast("Select the Cloud Integration runtime on Cloud Foundry.", plugin.name, "warning");
      return;
    }
    if (document.querySelector(".multiIflowManager")) return;
    const modal = element("div", "cpiHelper ui large modal multiIflowManager");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-label", plugin.name);
    modal.dataset.version = plugin.version;
    const header = element("div", "header", plugin.name);
    header.append(element("small", "multiIflowManager-version", "v" + plugin.version));
    const content = element("div", "scrolling content");
    const footer = element("div", "actions");
    const reviewPanel = element("div", "scrolling content multiIflowManager-review");
    reviewPanel.hidden = true;
    const stats = element("span", "multiIflowManager-stats");
    const meter = field("progress", "Batch progress");
    meter.hidden = true;
    const issues = checkbox("Issues only", render);
    const issueLabel = element("label");
    issueLabel.append(issues, " Issues only");
    issueLabel.hidden = true;
    const tenant = element("div", "multiIflowManager-tenant");
    const tools = element("div", "multiIflowManager-tools");
    const filters = element("div", "multiIflowManager-filters");
    const feedback = element("div", "multiIflowManager-feedback");
    feedback.setAttribute("role", "status");
    const warnings = element("div", "multiIflowManager-warnings");
    const groupNote = element("div", "multiIflowManager-note");
    const tableBox = element("div", "multiIflowManager-scroll");
    const table = element("table");
    const head = table.createTHead().insertRow();
    const tbody = table.createTBody();
    const empty = element("div", "multiIflowManager-empty");
    const total = element("strong");
    const group = field("select", "Saved group");
    const search = field("input", "Search iFlows");
    search.type = "search";
    search.setAttribute("aria-keyshortcuts", "Escape");
    search.title = "Esc clears the search";
    search.autocomplete = "off";
    total.setAttribute("aria-live", "polite");
    search.spellcheck = false;
    search.placeholder = "Search name, ID, package or status";
    const pkg = field("select", "Package");
    const state = field("select", "Deployment status");
    const selectedOnly = checkbox("Selected only", render);
    const label = element("label");
    label.append(selectedOnly, " Selected only");
    const reset = button("Reset filters", () => {
      search.value = pkg.value = state.value = "";
      selectedOnly.checked = issues.checked = false;
      render();
      search.focus();
    });
    reset.title = "Show all iFlows and keep the current selection";
    const keepVisible = button("Deselect hidden", () => {
      // Remove only hidden selections. Keep the original order of all other
      // selections, especially for deployments with dependencies.
      const visible = new Set(visibleRows.map((row) => row.id));
      for (const id of selected) if (!visible.has(id)) selected.delete(id);
      summary(visibleRows);
      search.focus();
    });
    keepVisible.hidden = true;
    keepVisible.title = "Remove selected iFlows outside these filters from the current selection. Saved groups stay unchanged.";
    const selectAll = checkbox("Select filtered iFlows", (checked) => {
      for (const row of visibleRows) setSelected(row.id, checked);
      render();
    });
    const first = element("th");
    first.append(selectAll);
    head.append(first);
    for (const name of ["Integration flow / ID", "Package", "Deployment", "Log level", "Last result"]) head.append(element("th", "", name));
    const refresh = button("Refresh", load);
    const create = button("Save as group", () => edit("create"));
    const rename = button("Rename", () => edit("rename"));
    const update = button("Replace members", () => edit("update"));
    const remove = button("Delete", () => edit("delete"));
    const clear = button("Clear", () => {
      selected.clear();
      group.value = "";
      selectedOnly.checked = false;
      render();
    });
    remove.title = "Delete this local group only";
    clear.title = "Clear all selections, including hidden iFlows";
    const commands = Object.entries(actions).map(([action, name]) => button(name, () => run(action), action === "deploy" ? "primary" : "multiIflowManager-" + action));
    const stop = button("Stop queue", () => cancelPending());
    stop.title = "Stop queued and preparing items. Operations already sent to SAP will still be checked.";
    const close = button("Close", () => cpihModal.hide(modal));
    const target = element("div");
    target.append(element("strong", "", location.host), element("span", "", "Cloud Integration · Current SAP session"));
    tenant.append(target, stats, refresh);
    tools.append(group, create, rename, update, remove);
    filters.append(search, pkg, state, label, issueLabel, reset, keepVisible);
    tableBox.append(table, empty);
    content.append(tenant, tools, groupNote, filters, warnings, tableBox, meter, feedback);
    footer.append(total, clear, ...commands, stop, close);
    modal.append(header, content, reviewPanel, footer);
    body().append(modal);

    const selected = new Set();
    // A read or a new selection must not erase the warning about a lost write response.
    const uncertain = new Map();
    const groupKey = storageKey("groups");
    let groups = [];
    let rows = [];
    let runtimeAvailable = true;
    let visibleRows = [];
    let byId = new Map();
    let busy = false;
    let running = false;
    let stopping = false;
    let cancellation;
    function cancelPending(reason = "Stopped before submission") {
      stopping = true;
      cancellation?.abort(reason);
    }
    let closed = false;
    let disabled = false;
    let removalPrompt;
    let storageReady = false;
    const currentGroup = () => groups.find((g) => g.name === group.value);
    const missing = () => [...selected].filter((id) => !byId.has(id));

    function setSelected(id, checked) {
      if (checked) selected.add(id);
      else selected.delete(id);
    }

    function filtered() {
      const query = search.value.trim().toLowerCase();
      const packageId = pkg.value,
        deployment = state.value,
        onlySelected = selectedOnly.checked,
        onlyIssues = issues.checked;
      return rows.filter(
        (row) =>
          (!onlySelected || selected.has(row.id)) &&
          (!onlyIssues || row.tone === "fail" || row.tone === "pending" || row.tone === "stopped") &&
          (!packageId || row.pkg.Id === packageId) &&
          (!deployment || status(row) === deployment) &&
          (!query || row.searchText.includes(query) || status(row).toLowerCase().includes(query))
      );
    }

    function controls() {
      if (modal.getAttribute("aria-busy") !== String(busy)) {
        modal.setAttribute("aria-busy", String(busy));
        for (const control of modal.querySelectorAll("input, select, button")) control.disabled = busy;
      }
      const active = currentGroup();
      const blocked = busy || !selected.size || missing().length > 0;
      const runtimeBlocked = !runtimeAvailable || [...selected].some((id) => byId.get(id)?.live === undefined);
      rename.hidden = update.hidden = remove.hidden = !active;
      rename.disabled = remove.disabled = busy || !active;
      update.disabled = blocked || !active;
      create.disabled = blocked || !storageReady;
      clear.disabled = busy || !selected.size;
      // No operation can be safely verified while the runtime collection is
      // unavailable. This also prevents a stale selection from submitting a
      // write against an unknown deployment state.
      for (const command of commands) command.disabled = blocked || runtimeBlocked;
      stop.hidden = !running;
      stop.disabled = stopping;
      close.disabled = running;
    }

    function summary(list) {
      let count = 0;
      for (const row of list) if (selected.has(row.id)) count++;
      if (inventoryController) {
        // The previous package selector is retained to restore the filter.
        // Its count must not appear alongside an empty, loading inventory.
        stats.textContent = "Refreshing inventory…";
        total.textContent = selected.size + " selected";
        groupNote.replaceChildren();
        keepVisible.hidden = true;
        controls();
        return;
      }
      stats.textContent = list.length + " of " + rows.length + " iFlows · " + Math.max(0, pkg.options.length - 1) + " packages" + (runtimeAvailable ? "" : " · Runtime unavailable");

      total.textContent = selected.size + " selected" + (count < selected.size ? " · " + (selected.size - count) + " hidden" : "");
      selectAll.checked = !!list.length && list.length === count;
      selectAll.indeterminate = count > 0 && count < list.length;
      const absent = missing();
      const hiddenCount = selected.size - count;
      keepVisible.hidden = busy || !hiddenCount || !count || absent.length > 0;
      if (!keepVisible.hidden) keepVisible.textContent = "Deselect hidden (" + hiddenCount + ")";
      groupNote.replaceChildren();
      if (absent.length) {
        groupNote.append("Unavailable members block this batch. " + absent.join(", ") + " ");
        groupNote.append(
          button("Exclude unavailable", () => {
            for (const id of absent) selected.delete(id);
            selectedOnly.checked = false;
            render();
          })
        );
      } else {
        const active = currentGroup();
        if (active) {
          const order = [...selected];
          if (active.ids.length !== order.length || active.ids.some((id, i) => id !== order[i])) {
            groupNote.textContent = "Selection differs from the saved group in membership or order. Actions use the current selection. Use Replace members to save it.";
          }
        }
      }
      controls();
      selectAll.disabled = busy || !list.length;
    }

    function paint(row) {
      if (!row.cells) return;
      // Only change cells whose displayed values changed. A queue update
      // must not rebuild hundreds of deployment badges or log timestamps.
      const cells = row.cells;
      const { deployment, log, result } = cells;
      const value = status(row);
      const version = row.live?.Version || "";
      const stamp = row.live?.DeployedOn;
      if (cells.stamp !== stamp || cells.status !== value || cells.version !== version) {
        deployment.replaceChildren(element("strong", "", value), element("small", "", version));
        deployment.title = stamp ? "Deployed " + deployedAt(row) : value === "Not listed" ? "No match in your runtime list. Check visibility before deploying." : "";
        cells.stamp = stamp;
        deployment.dataset.tone = value === "STARTED" ? "ok" : value === "ERROR" ? "fail" : value === "STARTING" || value === "Unknown" ? "pending" : "";
        cells.status = value;
        cells.version = version;
      }
      const level = row.level || (row.live === null ? "—" : "Not read");
      if (cells.level !== level || cells.readAt !== row.readAt || cells.logNote !== row.logNote) {
        log.textContent = level;
        if (row.level) log.append(element("small", "", row.readAt));
        if (row.level && row.logNote) log.append(element("small", "", row.logNote));
        log.dataset.tone = row.level === "TRACE" ? "pending" : "";
        cells.level = level;
        cells.readAt = row.readAt;
        cells.logNote = row.logNote;
      }
      const message = row.result || "—";
      if (cells.message !== message || cells.timing !== row.timing) {
        result.textContent = message;
        result.title = row.preparation || "";
        if (row.timing) result.append(element("small", "", row.timing));
        cells.message = message;
        cells.timing = row.timing;
      }
      if (result.dataset.tone !== (row.tone || "")) result.dataset.tone = row.tone || "";
    }

    // Keep one row per design for this inventory. Filtering reuses controls and painted cells.
    function render() {
      const list = filtered();
      // Filters preserve inventory order. Keep shared rows connected so a small
      // search change doesn't invalidate layout for the entire table.
      const previous = visibleRows;
      const changed = list.length !== previous.length || list.some((row, i) => previous[i] !== row);
      visibleRows = list;
      reset.hidden = !(search.value || pkg.value || state.value || selectedOnly.checked || issues.checked);
      if (changed) {
        const keep = new Set(list);
        for (const row of previous) if (!keep.has(row)) row.cells.tr.remove();
      }
      const fragment = document.createDocumentFragment();
      for (const row of list) {
        if (!row.cells) {
          const tr = document.createElement("tr");
          const check = checkbox("Select " + row.id, (checked) => {
            setSelected(row.id, checked);
            if (selectedOnly.checked) render();
            else summary(visibleRows);
          });
          tr.insertCell().append(check);
          tr.insertCell().append(element("strong", "", row.name), element("small", "", row.id + (row.design.Version ? " · v" + row.design.Version : " · No saved version")));
          tr.insertCell().textContent = row.pkg.Name || row.pkg.Id;
          row.cells = { tr, check, deployment: tr.insertCell(), log: tr.insertCell(), result: tr.insertCell() };
          paint(row);
        }
        const { tr, check } = row.cells;
        if (check.checked !== selected.has(row.id)) check.checked = selected.has(row.id);
        if (check.disabled !== busy) check.disabled = busy;
        if (changed) {
          if (!tr.parentNode) fragment.append(tr);
          else if (fragment.firstChild) tbody.insertBefore(fragment, tr);
        }
      }
      if (fragment.firstChild) tbody.append(fragment);
      empty.hidden = !!list.length;
      empty.textContent = inventoryController ? "Loading iFlows…" : rows.length ? "No matching iFlows. Change the filters." : warnings.childElementCount ? "Inventory incomplete. Review the warnings and refresh." : "No iFlows available.";
      summary(list);
    }

    function options(select, title, entries) {
      const previous = select.value;
      select.replaceChildren(new Option(title, ""));
      for (const [value, name] of entries) select.add(new Option(name, value));
      select.value = previous;
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    }

    function showGroups() {
      options(
        group,
        "Saved groups",
        groups.map((g) => [g.name, g.name + " (" + g.ids.length + ")"])
      );
    }

    function choose() {
      selected.clear();
      for (const id of currentGroup()?.ids || []) selected.add(id);
      search.value = pkg.value = state.value = "";
      issues.checked = false;
      if (!currentGroup()) selectedOnly.checked = false;
      render();
      const first = visibleRows.find((row) => selected.has(row.id));
      // Center on the selected row and keep the sticky header clear.
      if (!first) tableBox.scrollTop = 0;
      else {
        const target = first.cells.tr;
        target.scrollIntoView({ block: "center", inline: "nearest", container: "nearest" });
        requestAnimationFrame(() => {
          if (!target.isConnected || !first.cells.check.checked) return;
          const row = target.getBoundingClientRect();
          const top = head.getBoundingClientRect().bottom;
          const bottom = tableBox.getBoundingClientRect().bottom;
          if (row.bottom <= top || row.top >= bottom) tableBox.scrollTop += (row.top + row.bottom - top - bottom) / 2;
        });
      }
    }

    function warn(text) {
      warnings.append(element("div", "", text));
    }

    let inventoryController;
    async function load() {
      if (busy || closed) return;
      inventoryController = new AbortController();
      busy = true;
      warnings.replaceChildren();
      issues.checked = false;
      issueLabel.hidden = true;
      feedback.textContent = "Reading design and runtime data…";
      rows = [];
      runtimeAvailable = false;
      render();
      try {
        groups = [];
        storageReady = false;
        try {
          const { [groupKey]: data = [] } = await chrome.storage.local.get(groupKey);
          requireValue(Array.isArray(data));
          const names = new Set();
          for (const g of data) {
            requireValue(valid(g?.name) && g.name === g.name.trim() && Array.isArray(g.ids) && g.ids.length && g.ids.every(valid));
            const name = g.name.toLowerCase();
            requireValue(!names.has(name) && new Set(g.ids).size === g.ids.length);
            names.add(name);
          }
          groups = data;
          storageReady = true;
        } catch {
          warn("Cannot read local groups. Saving is disabled.");
        }
        if (closed) return;
        showGroups();
        rows = await inventory(warn, inventoryController, (done, count, found) => {
          meter.max = count;
          meter.value = done;
          meter.hidden = false;
          feedback.textContent = "Loading packages · " + done + " / " + count + " · " + found + " flows found";
        });
        runtimeAvailable = rows.runtimeAvailable !== false;
        for (const row of rows) row.searchText = [row.id, row.name, row.pkg.Id, row.pkg.Name].join("\n").toLowerCase();
      } catch (error) {
        if (!error.stopped && !closed) warn(error.message);
      } finally {
        inventoryController.abort();
        inventoryController = null;
        meter.hidden = true;
        byId = new Map(rows.map((r) => [r.id, r]));
        table.classList.toggle("multiIflowManager-long", rows.length > 60);
        options(pkg, "All packages", new Map(rows.map((r) => [r.pkg.Id, r.pkg.Name || r.pkg.Id])));
        options(
          state,
          "All statuses",
          [...new Set(rows.map(status))].map((s) => [s, s])
        );
        feedback.textContent =
          rows.length + (warnings.childElementCount ? " iFlows · Some data is unavailable. Review the warnings and refresh before continuing." : " iFlows · Select rows or a group. Use Read log levels to check current levels without changing them.");
        if (!runtimeAvailable && !closed) {
          warn("Runtime status is temporarily unavailable. The design inventory remains read-only until Refresh succeeds.");
          feedback.textContent = rows.length + " iFlows · Runtime status unavailable. Refresh before Deploy, Undeploy or Trace.";
        }
        busy = false;
        render();
      }
    }

    // Use the official destructive confirmation in place of the manager.
    // Pass a DOM node, never an HTML string containing tenant data.
    async function confirmUndeploy(box, count) {
      const title = "Undeploy " + count + (count === 1 ? " iFlow?" : " iFlows?");
      const answer = cpihConfirm({ title, content: box, approveText: "Undeploy", denyText: "Cancel" });
      const confirmation = box.closest(".cpiHelper_confirm_modal");
      if (!confirmation) return answer;
      removalPrompt = confirmation;
      confirmation.classList.add("multiIflowManager-undeployReview", "large");
      confirmation.setAttribute("role", "alertdialog");
      confirmation.setAttribute("aria-label", title);
      confirmation.setAttribute("aria-modal", "true");
      confirmation.querySelector(".content").classList.add("scrolling");
      modal.hidden = true;
      try {
        confirmation.querySelector(".deny").focus({ preventScroll: true });
        return await answer;
      } finally {
        removalPrompt = null;
        modal.hidden = false;
        if (!closed) modal.focus({ preventScroll: true });
      }
    }

    // The remaining reviews and group edits stay inside the manager.
    function review({ title, content: box, approveText }) {
      return new Promise((resolve) => {
        const focus = document.activeElement;
        const bar = element("div", "multiIflowManager-reviewBar");
        const approve = button(approveText, () => finish(true), "primary approve");
        const cancel = button("Cancel", () => finish(false), "deny");
        bar.append(cancel, approve);
        // Keep the tenant and scope in view when focus moves to Cancel.
        box.tabIndex = 0;
        box.setAttribute("role", "region");
        box.setAttribute("aria-label", title);
        reviewPanel.replaceChildren(element("h3", "", title), box, bar);
        content.hidden = footer.hidden = true;
        reviewPanel.hidden = false;
        function finish(value) {
          reviewPanel.onkeydown = null;
          reviewPanel.hidden = true;
          reviewPanel.replaceChildren();
          content.hidden = footer.hidden = false;
          resolve(value);
          // Don't steal focus from a filter the user has already started editing.
          if (focus?.isConnected)
            queueMicrotask(() => {
              if (document.activeElement === document.body && !focus.disabled) focus.focus({ preventScroll: true });
            });
        }
        reviewPanel.onkeydown = (event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            event.preventDefault();
            finish(false);
          } else if (event.key === "Enter" && event.target.tagName === "INPUT" && event.target.type === "text" && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            finish(true);
          }
        };
        (box.querySelector("input:not([type=checkbox])") || cancel).focus({ preventScroll: true });
      });
    }

    async function edit(mode) {
      if (busy) return;
      const active = currentGroup();
      const title = { create: "Save as group", rename: "Rename group", update: "Replace members", delete: "Delete group" }[mode];
      const name = field("input", "Group name");
      name.maxLength = 80;
      name.placeholder = "Group name";
      if (mode === "rename") name.value = active.name;
      const box = element("div", "multiIflowManager-confirm");
      box.append(element("strong", "", location.host));
      if (mode === "rename" || mode === "create") box.append(name);
      else box.append(element("p", "", active.name));
      const members = mode === "update" || mode === "create" ? [...selected] : active.ids;
      box.append(element("div", "", members.length + " members"), element("p", "", members.join(", ")));
      busy = true;
      controls();
      try {
        if (!(await review({ title, content: box, approveText: title }))) return;
        const newName = mode === "rename" || mode === "create" ? name.value.trim() : active.name;
        if (!newName || groups.some((g) => (mode === "create" || g !== active) && g.name.toLowerCase() === newName.toLowerCase())) {
          feedback.textContent = "Enter a unique, non-empty group name.";
          return;
        }
        const next = groups.filter((g) => mode === "create" || g !== active);
        if (mode !== "delete") next.push({ name: newName, ids: members });
        await navigator.locks.request(groupKey, async () => {
          const { [groupKey]: stored = [] } = await chrome.storage.local.get(groupKey);
          // chrome.storage can return object properties in a different order.
          const signature = (list) => JSON.stringify(list.map((g) => [g.name, g.ids]));
          if (closed || disabled) return;
          requireValue(Array.isArray(stored) && signature(stored) === signature(groups), "Groups changed. Refresh before editing.");
          await chrome.storage.local.set({ [groupKey]: next });
        });
        if (closed || disabled) return;
        groups = next;
        showGroups();
        group.value = mode === "delete" ? "" : newName;
        if (mode === "delete") choose();
        feedback.textContent = mode === "delete" ? "Group deleted." : "Group saved on this device.";
      } catch (error) {
        feedback.textContent = "Group not saved. " + error.message;
      } finally {
        busy = false;
        render();
      }
    }

    // Apply the same inexpensive checks in the review and the queue. Live
    // preflight still runs for every eligible target immediately before writing.
    function unavailable(row, action, targets) {
      if (row.live === undefined) return "Unknown runtime. Refresh first.";
      if (action === "deploy" || action === "undeploy") {
        if (row.design.locked) return "Design locked. Review in SAP.";
        if (!valid(row.design.Version) || /^draft$/i.test(row.design.Version)) return "Save a version before deployment changes.";
        if (action === "undeploy" && !row.live) return "No visible runtime deployment.";
        if (row.live && (!valid(row.live.DeployedOn) || !valid(row.live.Version))) return "Cannot identify the previous deployment.";
        if (row.live && !["STARTED", "STOPPED", "ERROR"].includes(row.live.Status)) return "Runtime not settled or unrecognized. Refresh first.";
      } else {
        if (row.live?.Status !== "STARTED") return "Start the iFlow first.";
        if (action === "restore" && !targets.get(row.id)) return "No saved level for this deployment.";
      }
      return "";
    }

    function confirmScope(action, batch, sequential, targets) {
      const box = element("div", "multiIflowManager-confirm");
      const visible = new Set(visibleRows);
      const hidden = batch.filter((row) => !visible.has(row)).length;
      const packages = new Set(batch.map((row) => row.pkg.Id)).size;
      const scope = element("div", "multiIflowManager-scope");
      scope.append(element("strong", "", location.host), element("span", "", "Cloud Integration · " + batch.length + (batch.length === 1 ? " iFlow" : " iFlows") + " · " + packages + (packages === 1 ? " package" : " packages")));
      box.append(scope);
      const hints = {
        deploy: "Deploy the listed design versions. This can replace running versions.",
        undeploy: "Processing will stop. This removes the listed runtime deployments. The design versions stay in their packages.",
        trace: "Trace can record sensitive message content. Only the listed iFlows will be changed.",
        restore: "Restore log levels saved on this device for these deployments.",
      };
      box.append(element("p", "", hints[action]));
      const list = element("ol");
      list.tabIndex = 0;
      list.setAttribute("aria-label", "Selected iFlows in selection order");
      let blocked = 0;
      for (const row of batch) {
        const item = element("li");
        const line = element("div", "multiIflowManager-reviewRow");
        const label = element("span", "", row.pkg.Id + " / " + row.id);
        if (!visible.has(row)) label.append(element("small", "multiIflowManager-hiddenTag", "Hidden by filters"));
        let description = status(row);
        const reason = unavailable(row, action, targets);
        if (reason) {
          blocked++;
          description = "Blocked · " + reason;
          line.dataset.tone = "warn";
        } else if (action === "deploy") {
          const version = row.design.Version;
          description = !row.live ? status(row) + " → v" + version : (row.live.Version === version ? "Redeploy v" + version : "v" + (row.live.Version || "?") + " → v" + version) + " · " + status(row);
        } else if (action === "undeploy") description += " · Remove runtime v" + (row.live.Version || "?");
        else if (action === "restore") description += " · Restore " + targets.get(row.id);
        else description += " · Enable TRACE";
        line.append(label, document.createTextNode(" "), element("span", "", description));
        item.append(line);
        if ((action === "deploy" || action === "undeploy") && valid(row.live?.DeployedOn)) item.append(element("small", "multiIflowManager-stamp", "Deployed " + deployedAt(row)));
        if (uncertain.has(row.id)) {
          line.dataset.tone = "warn";
          item.append(element("strong", "multiIflowManager-hiddenTag", "Previous " + uncertain.get(row.id) + " unconfirmed. Verify in SAP before submitting again."));
        }
        list.append(item);
      }
      const notices = [];
      if (action === "deploy" && batch.some((row) => status(row) === "Not listed")) notices.push("Not listed means no visible runtime match. Deployment may replace a running version.");
      if (hidden) notices.push(hidden + " hidden by filters");
      if (blocked) notices.push(blocked + " blocked · counted as failed without submission");
      if (notices.length) box.append(element("div", "multiIflowManager-note", notices.join(" · ")));
      box.append(list);
      if (action === "undeploy") return confirmUndeploy(box, batch.length);
      if (action === "deploy" && batch.length > 1) {
        const parallel = batch.some((row) => row.pkg.workspace) ? "One submission per package at a time." : "SAP API rate limits apply.";
        const parallelText = "Up to " + concurrency.deploy + " concurrent deployments. " + parallel;
        const mode = element("p", "", parallelText);
        mode.setAttribute("aria-live", "polite");
        sequential.onchange = () => {
          mode.textContent = sequential.checked ? "One deployment at a time. The next waits for STARTED." : parallelText;
        };
        box.append(mode);
        const order = element("label");
        order.append(sequential, " Deploy in the listed order. Wait for each start. Stop if a start cannot be verified.");
        box.append(order);
      }
      return review({ title: actions[action] + " selected iFlows?", content: box, approveText: actions[action] });
    }

    function sameRuntime() {
      if (helper.runtimeLocationId === runtime && helper.tenant === location.host) return true;
      if (running && !stopping) cancelPending("Tenant or runtime changed. Refresh first.");
      return false;
    }

    async function checkActive(beforeWrite = false) {
      requireValue(!closed && sameRuntime(), "Tenant or runtime changed.");
      const key = plugin.id + "---isActive";
      const enabled = (await chrome.storage.sync.get(key))[key] === true;
      requireValue(enabled && !closed && !disabled, "Plugin disabled.");
      requireValue(sameRuntime(), "Tenant or runtime changed.");
      if (beforeWrite && stopping) throw stoppedBeforeSubmission();
    }

    async function run(action) {
      if (busy || !selected.size || missing().length) return;
      const batch = [...selected].map((id) => byId.get(id));
      busy = true;
      controls();
      try {
        const sequential = checkbox("Wait for start", () => {});
        const targets = new Map();
        const monitor = ["trace", "restore", "read"].includes(action);
        // A known non-running flow has no readable live log level. Keep
        // unknown runtime data in the queue so it reports a real error.
        const skipRead = (row) => row.live !== undefined && row.live?.Status !== "STARTED";
        const work = action === "read" ? batch.filter((row) => !skipRead(row)) : batch;
        const skipped = batch.length - work.length;
        const loadLevels = () => chrome.storage.local.get(work.map(traceKey));
        if (action === "restore") {
          const saved = await loadLevels();
          if (closed) return;
          for (const row of batch) targets.set(row.id, restoreLevel(row, saved[traceKey(row)]));
        }
        if (action !== "read" && !(await confirmScope(action, batch, sequential, targets))) return;
        if (closed) return;
        feedback.textContent = actions[action] + " · Preparing " + batch.length + " iFlows…";
        await navigator.locks.request(storageKey("batch"), { ifAvailable: true }, async (lock) => {
          requireValue(lock, "Another batch is running on this tenant.");
          const [, savedLevels] = await Promise.all([checkActive(), monitor && work.length && loadLevels()]);
          if (closed) return;
          const startedAt = performance.now();
          running = true;
          stopping = false;
          cancellation = new AbortController();
          meter.max = batch.length;
          meter.value = skipped;
          meter.hidden = false;
          issues.checked = false;
          issueLabel.hidden = true;
          for (const row of rows) {
            if (!selected.has(row.id) && !row.result) continue;
            row.result = selected.has(row.id) ? "Queued" : "";
            if (skipped && row.result && skipRead(row)) {
              row.level = null;
              row.result = "Skipped · " + status(row);
            }
            row.tone = "";
            row.timing = "";
            row.preparation = "";
            paint(row);
          }
          render();
          let ok = 0,
            failed = 0,
            pending = 0,
            stopped = 0;

          // Bound the number of SAP pages and keep dependent operations in selection order.
          const monitoring = monitor && monitorBatch(savedLevels);
          const readDesigns = batchDesignReader();
          let token;
          const csrf = () => (token ??= request("", { token: "Fetch" }));
          const ordered = action === "deploy" && sequential.checked;
          const { parallel: parallelDeploy, limit, queues } = planBatch(work, action, ordered);
          const active = new Set();
          const remaining = new Set(work);
          const skippedText = skipped ? " · " + skipped + " skipped" : "";
          let next = 0;
          function report(detail) {
            const count = meter.value + " / " + batch.length + " complete";
            const queue = stopping ? stopped + " stopped · " + (batch.length - meter.value) + " still in progress" : remaining.size + " queued";
            feedback.textContent = actions[action] + " · " + count + skippedText + " · " + queue + (detail ? " · " + detail : "");
          }
          // A stopped queue is final even when SAP needs minutes to finish
          // earlier submissions. Only active rows will still call finish().
          cancellation.signal.addEventListener(
            "abort",
            () => {
              stop.disabled = true;
              for (const row of remaining) {
                row.result = cancellation.signal.reason;
                row.tone = "stopped";
                stopped++;
                paint(row);
              }
              remaining.clear();
              meter.value = ok + failed + pending + stopped + skipped;
              report();
            },
            { once: true }
          );
          function finish(row, result, error) {
            if (error?.stopped) {
              row.tone = "stopped";
              row.result = error.message;
              stopped++;
            } else if (error) {
              row.tone = error.uncertain ? "pending" : "fail";
              row.result = (error.uncertain ? "Unconfirmed — " : "Failed — ") + error.message;
              if (error.uncertain) {
                pending++;
                if (action !== "read") uncertain.set(row.id, actions[action]);
              }
              else failed++;
            } else {
              if (action !== "read" && uncertain.get(row.id) === actions[action]) uncertain.delete(row.id);
              row.result = result;
              row.tone = "ok";
              ok++;
            }
            paint(row);
            meter.value = ok + failed + pending + stopped + skipped;
            report();
          }
          async function processRow(row, channel) {
            const reason = unavailable(row, action, targets);
            if (reason) throw new Error(reason);
            const begin = performance.now();
            let submittedAt;
            const seconds = (ms) => (ms / 1000).toFixed(2) + " s";
            // Use the manager's monotonic clock for all pages. These are
            // observed intervals including delivery time, not SAP server times.
            const phases = {};
            const progress = (message, submitting, phase) => {
              if (phase) phases[phase] = performance.now();
              if (submitting && action === "deploy") submittedAt = performance.now();
              row.result = message;
              paint(row);
              report(row.id + " · " + message);
            };
            if (action !== "read") progress("Checking…");
            await checkActive();
            // The monitor checks the latest deployment after the controls load.
            if (monitor) return monitorAction(row, action, checkActive, progress, monitoring, targets.get(row.id), cancellation.signal, sameRuntime);
            row.component = null;
            if (action === "deploy" && row.pkg.workspace) {
              // The agent re-reads both design and runtime immediately before submission.
              let submitted;
              if (!channel?.port && packageReady(row) && packageButton(row)) {
                progress("Checking current package…", false, "page");
                // The manager is already on this exact package. Do not navigate or
                // open another page. Never fall through after touching SAP controls.
                const signal = cancellation.signal;
                const result = await navigator.locks
                  .request(storageKey("deploy:" + row.pkg.Id), { signal }, () => submitFromPackage({ ...row }, checkActive, progress, signal))
                  .catch((error) => {
                    if (signal.aborted && error === signal.reason) throw stoppedBeforeSubmission();
                    throw error;
                  });
                submitted = { result };
              } else {
                if (!channel?.port) channel?.beforeOpen?.();
                progress(channel?.port ? "Checking package…" : "Opening package…");
                submitted = await backgroundStep(row, action, progress, channel, cancellation.signal, sameRuntime);
              }
              const detected = performance.now();
              const current = validateRuntime(submitted.result, row.id);
              const stamp = current.DeployedOn;
              requireValue(valid(stamp) && stamp !== row.live?.DeployedOn && current.Version === row.design.Version && Number.isFinite(submittedAt), "Missing deployment identity.");
              row.live = current;
              row.level = null;
              const verify = async () => {
                try {
                  // If SAP already returned STARTED for the new version, no extra poll is needed.
                  if (current.Status === "STARTED") return "Started";
                  return await verifyStart(row, stamp, checkActive, progress);
                } finally {
                  if (phases.dialog != null) {
                    row.preparation = [
                      "Page access " + seconds(phases.page - begin),
                      "Find row " + seconds(phases.row - phases.page),
                      "Open controls " + seconds(phases.dialog - phases.row),
                      "Final check " + seconds(submittedAt - phases.dialog),
                    ].join(" · ");
                  }
                  row.timing = "Prepare " + seconds(submittedAt - begin) + " · Deploy " + seconds(detected - submittedAt) + " · Start " + seconds(performance.now() - detected);
                }
              };
              // The package can advance once SAP exposes a fresh deployment.
              // The batch slot remains occupied until startup is verified.
              return parallelDeploy ? { verification: verify() } : verify();
            }
            await preflight(row, action, readDesigns, cancellation.signal);
            return deploy(row, action, checkActive, progress, csrf);
          }
          async function runGroup(group, channel) {
            for (const row of group) {
              // Overlap page loading with STARTING, even when SAP left the
              // previous page unsafe to reuse. Preparation carries no deployment.
              if (!stopping && parallelDeploy && active.size >= limit && channel && !channel.port && row.pkg.workspace && sameRuntime() && !unavailable(row, action, targets)) {
                preparePackage(row, channel);
              }
              // Several package queues may wake on the same completion. Recheck
              // before reserving a slot, including work still being submitted.
              while (!stopping && parallelDeploy && active.size >= limit) await Promise.race(active);
              if (stopping) break;
              remaining.delete(row);
              const submission = processRow(row, channel);
              const done = submission
                .then((result) => result.verification ?? result)
                .then(
                  (result) => finish(row, result),
                  (error) => {
                    const reason = stopReason(error);
                    if (reason) cancelPending(reason);
                    else if (ordered) cancelPending("Stopped · previous start not verified");
                    finish(row, null, error);
                  }
                )
                .finally(() => active.delete(done));
              active.add(done);
              // All outcomes are handled by done, including submission failures.
              if (parallelDeploy) await submission.catch(() => done);
              else await done;
            }
          }
          function preparePackage(row, channel = {}) {
            if (!row || location.pathname === new URL(packagePath(row), location.origin).pathname) return null;
            try {
              const port = managerPort(channel);
              port.postMessage({ action: "prepare", path: packagePath(row), row: { pkg: { Id: row.pkg.Id } } });
              parkPackage(channel, cancellation.signal);
              return channel;
            } catch {
              // Navigation only. No deployment was sent or can be replayed.
              closePackage(channel);
              return null;
            }
          }
          async function consume() {
            while (next < queues.length && !stopping) {
              const group = queues[next++];
              const warm = parallelDeploy && group[0].pkg.workspace && active.size >= limit;
              const channel = warm || group.length > 1 ? {} : null;
              try {
                await runGroup(group, channel);
              } finally {
                closePackage(channel);
              }
            }
          }
          async function orderedDeploy() {
            // Reserve two inactive pages. A group on the manager's own page
            // normally needs neither, so look past it when choosing what to keep.
            const pages = new Map();
            function drop(id) {
              closePackage(pages.get(id));
              pages.delete(id);
            }
            try {
              for (const [i, group] of queues.entries()) {
                if (stopping) break;
                const current = group[0].pkg.Id;
                const remote = new Map();
                for (let j = i; j < queues.length && remote.size < 2; j++) {
                  const row = queues[j][0];
                  // Stop looking ahead on a repeated remote package. Even a
                  // long local/remote alternation only scans a few groups.
                  if (remote.has(row.pkg.Id) || unavailable(row, action, targets)) break;
                  if (location.pathname !== new URL(packagePath(row), location.origin).pathname) remote.set(row.pkg.Id, row);
                }
                for (const id of pages.keys()) if (!remote.has(id)) drop(id);
                const nextId = [...remote.keys()].find((id) => id !== current);
                if (nextId && !pages.has(nextId)) pages.set(nextId, preparePackage(remote.get(nextId)) || {});
                const channel = pages.get(current) || {};
                // A busy or changed local page may still require a tab.
                // Give up the more distant page only on that fallback.
                if (!remote.has(current) && pages.size === 2) {
                  const spare = [...pages.keys()].find((id) => id !== nextId);
                  channel.beforeOpen = () => drop(spare);
                }
                pages.set(current, channel);
                await runGroup(group, channel);
                channel.beforeOpen = null;
              }
            } finally {
              for (const channel of pages.values()) closePackage(channel);
            }
          }
          if (ordered && queues.length > 1 && batch.every((row) => row.pkg.workspace)) await orderedDeploy();
          else {
            const workers = Array.from({ length: Math.min(queues.length, limit) }, consume);
            // Only direct reads can use the two extra slots. Share the same list
            // with the initial workers, and never multiply fallback monitor tabs.
            if (action === "read" && work.length > limit && isChinaSuite() && work.some((row) => row.live?.Status === "STARTED")) {
              const direct = await monitoring.lookup().catch(() => null);
              if (direct) while (workers.length < Math.min(concurrency.directReads, queues.length)) workers.push(consume());
            }
            await Promise.all(workers);
          }
          await Promise.all(active);
          issueLabel.hidden = !(failed + pending + stopped);
          feedback.textContent = actions[action] + " · " + ok + " succeeded · " + failed + " failed · " + pending + " unconfirmed · " + stopped + " stopped" + skippedText + " · " + ((performance.now() - startedAt) / 1000).toFixed(2) + " s";
          options(
            state,
            "All statuses",
            [...new Set(rows.map(status))].map((s) => [s, s])
          );
        });
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        running = busy = false;
        cancellation = null;
        meter.hidden = true;
        render();
      }
    }

    tbody.addEventListener("click", (event) => {
      if (busy || event.target.closest("input") || !window.getSelection()?.isCollapsed) return;
      event.target.closest("tr")?.querySelector("input")?.click();
    });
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
    onSearch(search, render);
    pkg.onchange = state.onchange = render;
    group.onchange = choose;
    // Another tab can revoke activation, including by removing the setting.
    // Cancel queued work and dismiss only prompts owned by this instance.
    function deactivate(changes, area) {
      const change = changes[plugin.id + "---isActive"];
      if (area !== "sync" || !change || change.newValue === true || closed) return;
      disabled = true;
      if (running) {
        cancelPending("Plugin disabled");
        showToast("Queue stopped. Check SAP for operations already submitted before retrying.", plugin.name, "warning");
      }
      if (removalPrompt) cpihModal.hide(removalPrompt);
      if (!reviewPanel.hidden) reviewPanel.querySelector(".deny")?.click();
      cpihModal.hide(modal);
    }
    // The UI Kit handles Escape on document capture. Only intercept a nonempty
    // search in this topmost dialog. A second Escape keeps the standard close.
    function clearSearch(event) {
      const field = event.target;
      if (event.key !== "Escape" || cpihModal.top() !== modal || !modal.contains(field)) return;
      if (reviewPanel.contains(field)) {
        event.stopPropagation();
        if (!event.isComposing && event.keyCode !== 229) reviewPanel.onkeydown?.(event);
        return;
      }
      if (field.type !== "search") return;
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
      const visible = (el) => el.getClientRects().length && !el.disabled;
      const controls = [...modal.querySelectorAll("button, input, select, a[href], [tabindex='0']")];
      const first = controls.find(visible);
      const last = controls.findLast(visible);
      if (first && (event.target === modal || event.target === (event.shiftKey ? first : last))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const stopWatching = watchAnnouncements(modal, header, search);
    cpihModal.show(modal, {
      onHide: () => {
        if (!reviewPanel.hidden) {
          reviewPanel.querySelector(".deny").click();
          return false;
        }
        return disabled || !running;
      },
      onHidden: () => {
        window.removeEventListener("keydown", clearSearch, true);
        closed = true;
        chrome.storage.onChanged.removeListener(deactivate);
        inventoryController?.abort();
        stopWatching();
        modal.remove();
      },
    });
    chrome.storage.onChanged.addListener(deactivate);
    load();
  }

  const plugin = {
    metadataVersion: "1.0.0",
    id: "multiIflowManager",
    name: "Multi iFlow Manager",
    version: "0.3.39",
    author: "Zefeng Yuan",
    website: "https://github.com/yzf121",
    email: "1669590624@qq.com",
    description:
      "Group iFlows across packages, deploy, undeploy and manage Trace on Cloud Integration. Groups and previous log levels stay on this device. Uses your current SAP login and temporary background tabs. Keep the manager open until verification finishes.",
    settings: {},
    heartbeat: offerTab,
    toolbarButton: {
      globalToolbar: true,
      // Active toolbar discovery can precede the first three-second heartbeat.
      condition: () => {
        offerTab();
        return true;
      },
      title: "Multi iFlow Manager",
      icon: { type: "text", text: "MF" },
      onClick: openManager,
    },
  };
  pluginList.push(plugin);
})();
