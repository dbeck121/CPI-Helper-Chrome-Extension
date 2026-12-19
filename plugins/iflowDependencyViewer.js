// GPL-3.0. Read-only design analysis. See docs/development/IFLOW_DEPENDENCY_VIEWER.md.
(() => {
  const prefix = "iflowDependencyViewer";
  const direct = "ProcessDirect",
    queue = "JMS",
    script = "Script Collection";
  const ScanError = class extends Error {};
  function requireData(ok, message = "Unexpected SAP response") {
    if (!ok) throw new ScanError(message);
  }
  function valid(value) {
    return typeof value === "string" && !!value.trim() && value !== "." && value !== "..";
  }
  function segment(value) {
    requireData(valid(value), "Missing SAP identifier");
    return encodeURIComponent(value);
  }
  function reason(e) {
    return e instanceof ScanError ? e.message : "Connection interrupted";
  }
  // Keep configuration data transient. Never log response bodies or retain a model.
  function signInError() {
    return Object.assign(new ScanError("SAP returned a web page. Check your sign-in and rescan"), { stop: true });
  }
  function stopScan(error) {
    return error.stop || error.status === 401 || error.status === 429;
  }
  async function get(path, signal) {
    signal.throwIfAborted();
    const ctrl = new AbortController();
    const stop = () => ctrl.abort();
    const timer = setTimeout(stop, 30000);
    signal.addEventListener("abort", stop, { once: true });
    try {
      const res = await fetch(path, { method: "GET", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "manual", signal: ctrl.signal, headers: { Accept: "application/json" } });
      // Manual mode keeps the redirect target private and never follows it.
      // With redirect: "error", fetch would report a retryable network TypeError.
      if (res.type === "opaqueredirect") throw Object.assign(new ScanError("SAP redirected the request. Check your sign-in and rescan"), { stop: true });
      const msg = { 401: "Sign in again", 403: "Access denied", 404: "Design or service unavailable", 429: "SAP rate limit reached" };
      if (!res.ok) {
        res.body?.cancel().catch(() => {});
        const e = new ScanError((msg[res.status] || "SAP read failed") + " (HTTP " + res.status + ")");
        e.status = res.status;
        throw e;
      }
      const max = 24 * 1024 * 1024;
      const html = /^(?:text\/html|application\/xhtml\+xml)\b/i.test(res.headers.get("content-type"));
      if (html || !res.body || Number(res.headers.get("content-length")) > max) {
        res.body?.cancel().catch(() => {});
        if (html) throw signInError();
        throw new ScanError("Empty or oversized SAP response");
      }
      const reader = res.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > max) {
          reader.cancel().catch(() => {});
          throw new ScanError("Response exceeds 24 MiB");
        }
        chunks.push(value);
      }
      const bytes = chunks.length === 1 ? chunks[0] : await new Blob(chunks).arrayBuffer();
      signal.throwIfAborted();
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (/^\s*<(?:!doctype\s+html|html)\b/i.test(text)) throw signInError();
        return JSON.parse(text);
      } catch (e) {
        if (e instanceof ScanError) throw e;
        throw new ScanError("Invalid JSON from SAP");
      }
    } catch (e) {
      if (ctrl.signal.aborted && !signal.aborted) {
        const timeout = new ScanError("SAP timed out after 30 seconds");
        timeout.temporary = true;
        throw timeout;
      }
      throw e;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  }
  async function runtimes(signal, state) {
    const path = "/api/v1/IntegrationRuntimeArtifacts";
    const rows = new Map(),
      seen = new Set();
    let page = path;
    while (page) {
      if (state.stop) return;
      requireData(!seen.has(page) && seen.size < 1000, "Invalid runtime pagination");
      seen.add(page);
      const d = (await get(page, signal))?.d;
      requireData(Array.isArray(d?.results), "Invalid deployment list");
      for (const r of d.results) {
        requireData(valid(r?.Type) && valid(r.Id), "Unknown runtime identity");
        if (r.Type !== "INTEGRATION_FLOW" && r.Type !== "SCRIPT_COLLECTION") continue;
        const key = (r.Type === "INTEGRATION_FLOW" ? "IFlow" : "ScriptCollection") + "/" + r.Id;
        requireData(valid(r.Status) && !rows.has(key), "Missing or ambiguous runtime status");
        rows.set(key, { status: r.Status, version: valid(r.Version) ? r.Version : "" });
      }
      if (d.__next == null) break;
      requireData(valid(d.__next), "Invalid runtime pagination");
      const next = new URL(d.__next, location.origin + page);
      requireData(next.origin === location.origin && !next.username && !next.password && next.pathname === path && !next.hash, "Invalid continuation link");
      page = path + next.search;
    }
    return rows;
  }

  // Keep exact case, punctuation and leading slash. No inference from names,
  // script contents or unrelated parameters with similar values.
  function sensitive(key) {
    return /secret|password|credential|token|private.?key|api.?key|access.?key|passphrase|authorization|pwd/i.test(key);
  }
  function endpoint(raw, params, hiddenValues) {
    if (typeof raw !== "string" || !raw.trim()) return { problem: "Missing address" };
    if (raw.length > 1024) return { problem: "Dynamic or unsupported address" };
    const keys = [];
    let invalid = false;
    const value = raw.replace(/\{\{([^{}]+)\}\}/g, (_, key) => {
      keys.push(key);
      const entry = params.get(key);
      if (!entry || sensitive(key) || sensitive(entry.dataType) || keys.length > 32) {
        invalid = true;
        return "";
      }
      const val = entry.value;
      if (!valid(val) || val.length > 512 || hiddenValues?.has(val)) {
        invalid = true;
        return "";
      }
      return val;
    });
    if (invalid) return { problem: "Unresolved parameter" };
    if (!valid(value) || value.length > 512 || !/^[\p{L}\p{N}._/+-]+$/u.test(value)) return { problem: "Dynamic or unsupported address" };
    return { value, source: keys.length ? "Externalized · " + keys.join(", ") : "Channel value" };
  }
  function readDesign(response, flow) {
    const model = response?.iFlowModelTO,
      view = model?.propertyViewModel,
      header = view?.manifestContent;
    // The OSGi symbolic name may have directives after a semicolon.
    requireData(valid(header?.["Bundle-SymbolicName"]) && header["Bundle-SymbolicName"].split(";")[0].trim() === flow.id, "Design ID mismatch");
    requireData(!flow.version || /^draft$/i.test(flow.version) || header["Bundle-Version"] === flow.version, "Design version changed");
    const channels = view.listOfDefaultChannelModel,
      steps = view.listOfDefaultFlowElementModel;
    requireData(Array.isArray(channels) && Array.isArray(steps) && Array.isArray(model.listOfExternalizedPropertiesModel), "Incomplete design model");
    const params = new Map(),
      refs = new Map(),
      hiddenValues = new Set();
    for (const item of model.listOfExternalizedPropertiesModel) {
      const p = item?.propertyObj;
      // Already-resolved channel values can survive a missing parameter key.
      if (sensitive(p?.key) || sensitive(p?.dataType)) {
        for (const value of [p.value, p.defaultValue]) if (valid(value)) hiddenValues.add(value);
      }
      if (!valid(p?.key)) continue;
      params.set(p.key, params.has(p.key) ? null : p);
      for (const r of Array.isArray(item.listOfReferences) ? item.listOfReferences : []) {
        if (!valid(r?.id)) continue;
        if (!refs.has(r.id)) refs.set(r.id, new Set());
        refs.get(r.id).add(p.value);
      }
    }
    const scope = response.runtimeLocationId;
    const ports = [],
      problems = [];
    for (const c of channels) {
      const kind = c?.adapterType?.value;
      if (!valid(kind)) {
        problems.push({ kind: "Channel", problem: "Adapter type missing" });
        continue;
      }
      if (kind !== direct && kind !== queue) continue;
      const dir = c.direction?.value;
      if (dir !== "Receiver" && dir !== "Sender") {
        problems.push({ kind, problem: "Unknown channel direction" });
        continue;
      }
      // A Receiver sends to the other iFlow. A Sender listens for incoming messages.
      const output = dir === "Receiver";
      const key = kind === direct ? "address" : output ? "QueueName_outbound" : "QueueName_inbound";
      const raw = c.allAttributes?.[key]?.value;
      const matches = refs.get(c.id)?.has(raw);
      const role = output ? "Outbound" : "Inbound";
      const port = endpoint(raw, params, hiddenValues);
      if (hiddenValues.has(raw) || hiddenValues.has(port.value)) {
        problems.push({ kind, role, problem: "Sensitive parameter hidden" });
        continue;
      }
      if (port.problem) {
        problems.push({ kind, role, problem: port.problem });
        continue;
      }
      if (!valid(scope)) {
        problems.push({ kind, role, problem: "Unknown runtime location" });
        continue;
      }
      // Configure may already have replaced the placeholder. A matching
      // parameter alone does not prove that it supplied this exact field.
      if (port.source === "Channel value" && matches) port.source = "Channel value · matching parameter";
      ports.push({ ...port, kind, output, role, scope });
    }
    for (const step of steps) {
      if (!step || typeof step !== "object") {
        problems.push({ kind: script, problem: "Unreadable flow step" });
        continue;
      }
      const id = step.allAttributes?.scriptBundleId?.value;
      if (id == null || id === "") continue;
      if (hiddenValues.has(id)) problems.push({ kind: script, problem: "Sensitive parameter hidden" });
      else if (!valid(id) || id.length > 512 || /[{}$?&#\s]/.test(id)) problems.push({ kind: script, problem: "Dynamic or unsupported reference" });
      else ports.push({ kind: script, value: id, role: "Uses", output: true, source: "Script bundle ID", scope: "" });
    }
    return { ports, problems };
  }

  function searchKey(node) {
    return [node.name, node.id, node.packageName, node.pkg].join(" ").toLowerCase();
  }
  function markDuplicates(nodes) {
    const ids = new Map(), paths = new Map();
    for (const n of nodes) {
      // Never bind two different design names to the same workspace entity.
      if (n.type === "IFlow" && valid(n.artifact) && valid(n.entity)) {
        const path = JSON.stringify([n.path, n.artifact, n.entity]);
        const other = paths.get(path);
        if (other && other.id !== n.id) other.alias = n.alias = true;
        else paths.set(path, n);
      }
      if (ids.has(n.id)) {
        n.duplicate = true;
        ids.get(n.id).duplicate = true;
      } else ids.set(n.id, n);
    }
  }
  async function scan(state, signal, progress, retryItems, resume) {
    const fail = (item, e, flow, runtime = false) => {
      state.failures.push({ label: item, message: reason(e), flow, runtime });
      if (stopScan(e)) state.stop ||= reason(e);
    };
    async function pool(list, task, concurrency = 5) {
      let cursor = 0;
      const worker = async () => {
        while (cursor < list.length && !state.stop) {
          signal.throwIfAborted();
          const item = list[cursor++];
          await task(item);
          signal.throwIfAborted();
          progress(++state.done, state.total);
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
      signal.throwIfAborted();
    }

    let monitoring;
    if (!retryItems) {
      // Cancellation can leave a partial catalog. Resolve duplicate identities
      // before displaying even those rows whose designs were never requested.
      try {
        await loadCatalog();
      } finally {
        for (const nodes of [state.flows, state.collections]) {
          nodes.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id) || a.pkg.localeCompare(b.pkg));
          markDuplicates(nodes);
        }
      }
    }
    const jobs = retryItems || state.flows;
    state.phase = retryItems && !resume ? "failed designs" : "iFlows";
    state.total = jobs.length;
    state.done = 0;
    progress(0, state.total);
    await pool(
      jobs,
      async (flow) => {
        try {
          requireData(!flow.duplicate, "Duplicate iFlow ID");
          requireData(!flow.alias, "Ambiguous workspace entity");
          requireData(valid(flow.artifact) && valid(flow.entity), "Incomplete workspace identity");
          const path = flow.path + segment(flow.artifact) + "/entities/" + segment(flow.entity) + "/iflows/" + segment(flow.id);
          const response = await get(path + "?action=iPkgConfigure&isConfigureRead=true&type=Flow&filterByRuntimeProfileType=", signal);
          signal.throwIfAborted();
          flow.design = readDesign(response, flow);
          flow.failed = null;
          flow.retryable = false;
          state.read++;
        } catch (e) {
          if (!signal.aborted) {
            flow.failed = reason(e);
            flow.checkListing = e.status === 404;
            flow.retryable = [408, 500, 502, 503, 504].includes(e.status) || e instanceof TypeError || !!e.temporary;
            if (!retryItems || resume) fail(flow.pkg + " / " + flow.id, e, flow);
            else if (stopScan(e)) state.stop ||= reason(e);
          }
        }
      },
      retryItems && !resume ? 2 : 5
    );
    await monitoring;
    signal.throwIfAborted();

    async function loadCatalog() {
      const root = cpihTenantBase() + "/api/1.0/workspace/";
      const packages = await get(root, signal);
      requireData(Array.isArray(packages), "Invalid package catalog");
      // Repeated workspace IDs or technical names cannot identify a unique
      // package for navigation. Never scan the same path under two names.
      const ids = new Set(), names = new Set();
      for (const p of packages) {
        if (!valid(p?.technicalName) || !valid(p.id)) continue;
        requireData(!ids.has(p.id) && !names.has(p.technicalName), "Ambiguous package catalog");
        ids.add(p.id);
        names.add(p.technicalName);
      }
      state.total = packages.length;
      monitoring = runtimes(signal, state)
        .then((rows) => {
          state.runtime = rows;
        })
        .catch((e) => {
          if (!signal.aborted) fail("Deployment status", e, undefined, true);
        });
      await pool(packages, async (p) => {
        try {
          requireData(valid(p?.technicalName) && valid(p.id), "Invalid package ID");
          const path = root + segment(p.id) + "/artifacts/";
          const list = await get(path, signal);
          requireData(Array.isArray(list), "Invalid artifact list");
          signal.throwIfAborted();
          for (const a of list) {
            if (!valid(a?.type)) {
              fail(p.technicalName, new ScanError("Missing artifact type"));
              continue;
            }
            if (a.type !== "IFlow" && a.type !== "ScriptCollection") continue;
            const id = a.tooltip;
            if (!valid(id)) {
              fail(p.technicalName, new ScanError("Missing artifact ID"));
              continue;
            }
            const node = {
              id,
              name: valid(a.name) ? a.name : id,
              pkg: p.technicalName,
              packageName: valid(p.title) ? p.title : p.technicalName,
              type: a.type,
              version: valid(a.semanticVersion) ? a.semanticVersion : "",
              path,
              artifact: a.id,
              entity: a.entityID,
            };
            node.search = searchKey(node);
            if (a.type === "IFlow") state.flows.push(node);
            else state.collections.push(node);
          }
        } catch (e) {
          if (!signal.aborted) fail(p?.technicalName || "Package", e);
        }
      });
    }
  }

  // A missing Configure response alone cannot establish that a flow was removed.
  // Compare the original identifiers against one fresh package listing only.
  function compareListing(list, flow) {
    requireData(Array.isArray(list) && list.every((a) => valid(a?.type) && (a.type !== "IFlow" || valid(a.tooltip))), "Invalid artifact list");
    const matches = list.filter((a) => a.type === "IFlow" && a.tooltip === flow.id);
    if (!matches.length) return "No longer visible in this package. Check access or rescan.";
    if (matches.length > 1) return "Multiple entries share this iFlow ID. Check the package.";
    const [entry] = matches;
    if (!valid(entry.id) || !valid(entry.entityID)) return "Incomplete identifiers. Rescan to refresh the catalog.";
    if (entry.id !== flow.artifact || entry.entityID !== flow.entity) return "Artifact or entity ID changed. Rescan before using this graph.";
    if (!flow.version || !valid(entry.semanticVersion) || /^draft$/i.test(flow.version)) return "IDs match. A saved version could not be verified.";
    if (entry.semanticVersion !== flow.version) return "Design version changed. Rescan before using this graph.";
    return "Still listed with the same IDs and version. The 404 remains unexplained.";
  }

  function indexDesigns(state) {
    const resources = new Map(),
      scripts = new Map(),
      issues = [];
    let linkCount = 0;
    const nodes = [...state.flows, ...state.collections];
    const names = new Map();
    for (const n of nodes) names.set(n.name, (names.get(n.name) || 0) + 1);
    for (const [i, node] of nodes.entries()) {
      node.sameName = names.get(node.name) > 1;
      node.index = i;
      node.cycle = node.staticCycle = undefined;
      node.cross = false;
      node.inCount = node.outCount = 0;
      node.incoming = [];
      node.outgoing = [];
      node.resources = new Set();
      node.issues = [];
      const deployment = state.runtime?.get(node.type + "/" + node.id);
      node.status = !state.runtime || node.duplicate || node.alias ? "Unknown" : deployment?.status || "Not listed";
      node.deployed = !node.duplicate && !node.alias && deployment?.version;
      node.search ??= searchKey(node);
    }
    for (const s of state.collections) scripts.set(s.id, scripts.has(s.id) ? null : s);
    function issue(node, detail) {
      const row = { node, ...detail };
      node.issues.push(row);
      issues.push(row);
    }
    // Each matched resource is one intermediate vertex. A queue with M
    // producers and N listeners costs M + N references instead of M × N.
    function attach(users, peers, outgoing, resource) {
      const first = peers[0].pkg;
      const mixed = peers.some((n) => n.pkg !== first);
      for (const n of users) {
        if (mixed || first !== n.pkg) n.cross = true;
        if (outgoing) {
          n.outgoing.push(resource);
          n.outCount += peers.length;
        } else {
          n.incoming.push(resource);
          n.inCount += peers.length;
        }
      }
    }
    for (const flow of state.flows) {
      if (!flow.design) {
        issue(flow, { kind: flow.failed ? "Read error" : "Design", problem: flow.failed || "Not scanned" });
        continue;
      }
      for (const problem of flow.design.problems) issue(flow, problem);
      for (const port of flow.design.ports) {
        const key = JSON.stringify([port.kind, port.scope, port.value]);
        if (!resources.has(key)) resources.set(key, { key, kind: port.kind, value: port.value, scope: port.scope, senders: new Map(), listeners: new Map() });
        const r = resources.get(key);
        flow.resources.add(r);
        const endpoints = port.output ? r.senders : r.listeners;
        if (!endpoints.has(flow)) endpoints.set(flow, new Set());
        endpoints.get(flow).add(port.source);
      }
    }
    for (const r of resources.values()) {
      if (r.kind === script) {
        const target = scripts.get(r.value);
        if (target) {
          r.listeners.set(target, new Set(["Catalog ID"]));
          target.resources.add(r);
        }
      }
      const ambiguous = (r.kind === direct && r.listeners.size > 1) || (r.kind === script && scripts.get(r.value) === null);
      // A shared queue is an association, never evidence of a delivery.
      if (ambiguous || !r.listeners.size || !r.senders.size) {
        const problem = ambiguous ? "Ambiguous target" : !r.listeners.size ? "No matching target in scan" : "No producer in scan";
        r.problem = problem;
        for (const node of new Set([...r.senders.keys(), ...r.listeners.keys()])) issue(node, { kind: r.kind, value: r.value, resource: r, problem });
        continue;
      }
      r.incoming = [...r.senders.keys()];
      r.outgoing = [...r.listeners.keys()];
      attach(r.incoming, r.outgoing, true, r);
      attach(r.outgoing, r.incoming, false, r);
      linkCount += r.incoming.length * r.outgoing.length;
    }
    markCycles(nodes);
    const review = state.failures
      .filter((f) => !f.flow)
      .map((f) => ({ kind: "Read error", value: f.label, problem: f.message }))
      .concat(issues);
    return { nodes, linkCount, review, resources };
  }

  // Iterative Kosaraju traversal keeps long integration chains off the call stack.
  function markCycles(nodes, staticOnly = false) {
    // For mixed groups, keep only the internal non-JMS edges on both walks.
    function eligible(node, next) {
      return !staticOnly || (node.cycle === next.cycle && next.kind !== queue);
    }
    const seen = new Set(),
      order = [],
      mixed = [];
    for (const node of nodes) {
      if (seen.has(node)) continue;
      seen.add(node);
      const stack = [{ node, next: 0 }];
      while (stack.length) {
        const frame = stack.at(-1);
        const next = frame.node.outgoing[frame.next++];
        if (!next) {
          order.push(frame.node);
          stack.pop();
        } else if (!seen.has(next) && eligible(frame.node, next)) {
          seen.add(next);
          stack.push({ node: next, next: 0 });
        }
      }
    }
    seen.clear();
    for (const node of order.reverse()) {
      if (seen.has(node)) continue;
      const members = [node];
      seen.add(node);
      for (const n of members)
        for (const from of n.incoming) {
          if (!seen.has(from) && eligible(n, from)) {
            seen.add(from);
            members.push(from);
          }
        }
      if (members.length > 1) {
        // Even a self-call visits two vertices. Count only artifacts in the badge.
        const artifacts = members.filter((n) => n.index !== undefined);
        // JMS may join several independent static cycles into one component.
        // Revisit only mixed components, keeping the full group for list filters.
        const hasQueue = !staticOnly && members.some((n) => n.kind === queue);
        if (hasQueue && members.some((n) => n.kind === direct)) {
          for (const node of artifacts) mixed.push(node);
        }
        for (const n of members) {
          if (!staticOnly) n.cycle = artifacts;
          if (!hasQueue && n.index !== undefined) n.staticCycle = artifacts;
        }
      }
    }
    if (mixed.length) markCycles(mixed, true);
  }

  // Traverse resources breadth first when a user expands the route.
  // The first return to the start is a shortest witness in the preferred graph.
  function cyclePath(focus) {
    if (!focus.cycle) return [];
    const group = focus.staticCycle || focus.cycle;
    const parent = new Map([[focus, null]]);
    const expanded = new Set();
    for (const from of parent.keys()) {
      for (const r of from.outgoing) {
        if (r.cycle !== focus.cycle || (focus.staticCycle && r.kind === queue) || expanded.has(r)) continue;
        expanded.add(r);
        for (const to of r.outgoing) {
          if ((focus.staticCycle ? to.staticCycle : to.cycle) !== group) continue;
          if (to === focus) {
            const path = [connection(from, to, r)];
            for (let prev = parent.get(from); prev; prev = parent.get(prev.from)) path.push(prev);
            return path.reverse();
          }
          if (!parent.has(to)) parent.set(to, connection(from, to, r));
        }
      }
    }
    return [];
  }

  function cycleBadge(node) {
    const badge = el("span", "cycle", node.staticCycle ? "↻ Static" : "↻ Possible");
    badge.title = node.staticCycle ? "Static ProcessDirect cycle" : "Possible cycle via JMS";
    badge.setAttribute("aria-label", badge.title);
    return badge;
  }

  function connection(from, to, resource) {
    return { from, to, resource, cross: from.pkg !== to.pkg, cycle: !!from.cycle && from.cycle === to.cycle };
  }

  // Traverse each direction separately so siblings sharing a target stay
  // out of the selected caller's upstream set. One resource counts as one hop.
  function neighborhood(focus, direction, depth, kind) {
    const levels = new Map([[focus, 0]]);
    const groups = [],
      single = new Set();
    let linkCount = 0;
    function visit(reverse) {
      const reached = new Map(),
        seen = new Set([focus]);
      const todo = [{ node: focus, level: 0 }];
      for (const { node, level } of todo) {
        if (level >= depth) continue;
        for (const r of reverse ? node.incoming : node.outgoing) {
          if (kind && kind !== r.kind) continue;
          if (r.incoming.length === 1 && r.outgoing.length === 1) {
            // Each direction sees this resource once. Count it once across both.
            if (!single.has(r)) {
              single.add(r);
              add(r, r.incoming, r.outgoing);
            }
          } else {
            // Only shared resources need a subset of the visited endpoints.
            const visited = reached.get(r);
            if (visited) {
              visited.push(node);
              continue;
            }
            reached.set(r, [node]);
          }
          for (const other of reverse ? r.incoming : r.outgoing) {
            if (seen.has(other)) continue;
            seen.add(other);
            if (!levels.has(other) || Math.abs(levels.get(other)) > level + 1) levels.set(other, reverse ? -level - 1 : level + 1);
            todo.push({ node: other, level: level + 1 });
          }
        }
      }
      return reached;
    }
    const down = direction === "up" ? new Map() : visit(false);
    function add(resource, sources, targets) {
      if (!sources.length) return;
      groups.push({ resource, sources, targets });
      linkCount += sources.length * targets.length;
    }
    for (const [r, sources] of down) add(r, sources, r.outgoing);
    if (direction !== "down") {
      for (const [r, targets] of visit(true)) {
        // All pairs for a downstream source were already included.
        const used = down.get(r);
        if (used?.length === r.incoming.length) continue;
        if (!used) add(r, r.incoming, targets);
        else {
          const included = new Set(used);
          add(
            r,
            r.incoming.filter((n) => !included.has(n)),
            targets
          );
        }
      }
    }
    return { levels, groups, linkCount };
  }

  // Keep contiguous rows per producer. Reuse up to three target lists per
  // resource for text, cycle and package filters. Only materialize one page.
  function linkRows(scope, { term = "", cross = false, cycle, visible } = {}) {
    const rows = [];
    let length = 0;
    for (const { resource: r, sources, targets } of scope.groups) {
      if (cycle && cycle !== r.cycle) continue;
      const all = !term || [r.kind, r.value, r.scope].some((value) => value.toLowerCase().includes(term));
      // Singleton destinations need no allocation for filter indexes.
      const variants = targets.length > 1 ? new Map() : null;
      for (const from of sources) {
        if ((visible && !visible.has(from)) || (cycle && from.cycle !== cycle)) continue;
        const match = all || from.search.includes(term);
        const includeCycle = !match && !!from.cycle && from.cycle === r.cycle && "cycle".includes(term);
        if (!variants) {
          const to = targets[0];
          if ((visible && !visible.has(to)) || (cycle && cycle !== to.cycle) || (cross && from.pkg === to.pkg)) continue;
          if (!match && !to.search.includes(term) && !(includeCycle && to.cycle === r.cycle)) continue;
          rows.push({ from, resource: r, list: targets, end: ++length, size: 1 });
          continue;
        }
        const key = match ? "all" : includeCycle ? "cycle" : "text";
        if (!variants.has(key)) {
          const list = match && !visible && !cycle ? targets : targets.filter((to) => (!visible || visible.has(to)) && (!cycle || cycle === to.cycle) && (match || to.search.includes(term) || (includeCycle && to.cycle === r.cycle)));
          const byPackage = cross ? new Map() : null;
          if (cross) for (const to of list) byPackage.set(to.pkg, (byPackage.get(to.pkg) || 0) + 1);
          variants.set(key, { list, byPackage });
        }
        const { list, byPackage } = variants.get(key);
        const size = list.length - (byPackage?.get(from.pkg) || 0);
        if (!size) continue;
        length += size;
        rows.push({ from, resource: r, list, end: length, size });
      }
    }
    function page(offset, limit) {
      const links = [];
      // Cumulative offsets let deep page jumps skip whole producer groups.
      let low = 0,
        high = rows.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (rows[mid].end <= offset) low = mid + 1;
        else high = mid;
      }
      for (let pos = low; pos < rows.length; pos++) {
        const row = rows[pos];
        let skip = Math.max(0, offset - (row.end - row.size));
        for (let i = cross ? 0 : skip; i < row.list.length; i++) {
          const to = row.list[i];
          if (cross && row.from.pkg === to.pkg) continue;
          if (cross && skip > 0) {
            skip--;
            continue;
          }
          links.push(connection(row.from, to, row.resource));
          if (links.length === limit) return links;
        }
      }
      return links;
    }
    return { length, page };
  }

  // Each reachable iFlow appears once. Collections are endpoints in Resources.
  // Prefer a queue-free witness when one exists, even if a shorter JMS
  // route is available. Store suffixes by reference, not a path per caller.
  function impactRoutes(focus, downstream = false) {
    const routes = new Map();
    let hasQueues = false;
    function collect(includeQueues) {
      const seen = new Set([focus]),
        expanded = new Set(),
        pending = [{ node: focus, hops: 0 }];
      for (const next of pending) {
        for (const r of downstream ? next.node.outgoing : next.node.incoming) {
          if (expanded.has(r) || (downstream && r.kind === script)) continue;
          if (!includeQueues && r.kind === queue) {
            hasQueues = true;
            continue;
          }
          expanded.add(r);
          for (const node of downstream ? r.outgoing : r.incoming) {
            if (seen.has(node)) continue;
            seen.add(node);
            const route = { node, edge: downstream ? connection(next.node, node, r) : connection(node, next.node, r), next, hops: next.hops + 1, possible: includeQueues };
            pending.push(route);
            if (!routes.has(node)) routes.set(node, route);
          }
        }
      }
    }
    collect(false);
    if (hasQueues) collect(true);
    return [...routes.values()];
  }
  // Materialize a forward path only on demand. The search tree shares
  // prefixes downstream and suffixes upstream, even on very long chains.
  function* routeEdges(route) {
    const downstream = route.edge.to === route.node;
    const prefix = [];
    for (let step = route; step.edge; step = step.next) {
      if (downstream) prefix.push(step.edge);
      else yield step.edge;
    }
    while (prefix.length) yield prefix.pop();
  }
  function impactItem(route, choose) {
    const node = route.node;
    const evidence = el("span", route.possible ? "warn" : "muted", route.possible ? "Possible via JMS" : "Static reference");
    const identity = box("relation", nodeButton(node, choose), badge(node), evidence);
    if (node.deployed && node.version && node.deployed !== node.version) identity.append(el("span", "warn", "Version differs"));
    const meta = el("span", "muted", node.packageName + " · " + node.id);
    const path = el("div", "route");
    path.hidden = true;
    const toggle = button(
      "Show path",
      () => {
        path.hidden = !path.hidden;
        toggle.textContent = path.hidden ? "Show path" : "Hide path";
        toggle.setAttribute("aria-expanded", String(!path.hidden));
        if (!path.hidden && !path.childElementCount) {
          const edges = routeEdges(route);
          let remaining = route.hops;
          const more = button("Continue path", add);
          function add() {
            more.remove();
            for (let i = 0; i < 12 && remaining; i++, remaining--) path.append(relationship(edges.next().value, choose));
            if (remaining) path.append(more);
          }
          add();
        }
      },
      "name"
    );
    toggle.setAttribute("aria-expanded", "false");
    const label = route.hops === 1 ? "1 hop" : route.hops + " hops";
    return box("item", identity, box("evidence", meta, el("span", "muted", label), toggle), path);
  }

  function resourceItem(r, choose, restore) {
    const item = box("item", box("relation", tag(r.kind), el("code", "address", r.value), el("span", "muted", r.scope)));
    if (r.problem) item.append(el("small", "warn", r.problem));
    for (const [label, users, side] of [
      [r.kind === script ? "Used by" : "Produces", r.senders, "senders"],
      [r.kind === script ? "Collection" : "Listens", r.listeners, "listeners"],
    ]) {
      const members = [...users.keys()];
      const heading = el("strong", "muted", label + " · " + members.length);
      const group = box("users", heading);
      if (members.length > 10) {
        const find = search("Find a user of this resource");
        find.setAttribute("aria-label", label + " · " + r.value);
        const saved = restore?.resource;
        const returning = saved?.key === r.key && saved.side === side;
        if (returning) find.value = saved.query;
        group.append(find);
        const results = el("div", "users");
        function update(loaded) {
          const term = find.value.trim().toLowerCase();
          const matching = members.filter((n) => n.search.includes(term));
          results.replaceChildren();
          heading.textContent = label + " · " + matching.length + " / " + members.length;
          const follow = (n) => choose(n, undefined, { key: r.key, side, query: find.value, loaded: Number(results.dataset.loaded) });
          pager(results, matching, (n) => nodeButton(n, follow), "No matches.", 10, loaded);
        }
        onSearch(find, () => update());
        update(returning ? saved.loaded : 0);
        item.append(group, results);
      } else {
        for (const n of members) group.append(nodeButton(n, choose));
        item.append(group);
      }
    }
    return item;
  }

  function renderImpact(host, routes, focus, filter, term, choose, partial, downstream, loaded) {
    const direction = downstream ? "Downstream" : "Upstream";
    const matches = routes.filter((r) => {
      if (!r.node.search.includes(term)) return false;
      switch (filter) {
        case "static":
          return !r.possible;
        case "queue":
          return r.possible;
        case "remote":
          return r.node.pkg !== focus.pkg;
        case "started":
          return r.node.status === "STARTED";
        default:
          return true;
      }
    });
    let possible = 0;
    const packages = new Set();
    for (const r of matches) {
      if (r.possible) possible++;
      packages.add(r.node.pkg);
    }
    const summary = box("impactSummary");
    if (partial && !matches.length) {
      host.append(el("p", "warn", "Coverage is incomplete. No matching " + direction.toLowerCase() + " iFlows in the designs read. Check filters and Review before assessing impact."));
      return;
    }
    for (const [count, label] of [
      [matches.length, direction + " iFlows"],
      [packages.size, "Packages"],
      [matches.length - possible, "Static references"],
      [possible, "Possible via JMS"],
    ]) {
      summary.append(box("metric", el("strong", "", String(count)), el("span", "muted", label)));
    }
    host.append(summary);
    if (partial) host.append(el("p", "warn", "Coverage is incomplete. Check Review before assessing impact."));
    host.append(
      el("p", "muted", (downstream ? "Destinations at all levels. See Resources for scripts." : "Callers at all levels.") + " Each iFlow appears once. Static paths take priority. Dynamic addresses are excluded. JMS delivery depends on the runtime.")
    );
    pager(host, matches, (r) => impactItem(r, choose), "No matching " + direction.toLowerCase() + " iFlows. Check filters and Review for missing or unresolved designs.", 30, loaded);
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = prefix + "-" + cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function box(cls, ...children) {
    const n = el("div", cls);
    n.append(...children);
    return n;
  }
  function button(text, fn, cls = "button") {
    const n = el("button", cls, text);
    n.type = "button";
    n.onclick = fn;
    return n;
  }
  function select(label, items, fn) {
    const n = el("select", "field");
    n.setAttribute("aria-label", label);
    for (const [key, text] of items) n.add(new Option(text, key));
    n.onchange = fn;
    return n;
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
    const n = el("input", "field");
    n.type = "search";
    n.setAttribute("aria-keyshortcuts", "Escape");
    n.title = "Esc clears the search";
    n.spellcheck = false;
    n.placeholder = label;
    n.setAttribute("aria-label", label);
    n.autocomplete = "off";
    return n;
  }
  function quantity(count, noun) {
    return count + " " + noun + (count === 1 ? "" : "s");
  }
  function badge(node) {
    const n = el("span", "badge", node.status);
    if (node.status === "Not listed") n.title = "No match in your runtime list. Visibility depends on your permissions.";
    if (node.status === "STARTED") n.dataset.tone = "good";
    if (["ERROR", "FAILED"].includes(node.status)) n.dataset.tone = "bad";
    return n;
  }
  function tag(kind) {
    const n = el("span", "tag", kind);
    n.dataset.kind = kind;
    return n;
  }
  function pager(host, rows, make, empty, limit = 60, loaded = 0) {
    if (!rows.length) {
      host.append(el("p", "empty", empty));
      return;
    }
    let count = 0;
    const more = button("", add);
    function add() {
      const list = document.createDocumentFragment();
      const end = Math.min(rows.length, Math.max(count + limit, loaded));
      while (count < end) list.append(make(rows[count++]));
      host.dataset.loaded = String(count);
      more.remove();
      host.append(list);
      if (count < rows.length) {
        more.textContent = "Show more · " + (rows.length - count) + " remaining";
        host.append(more);
      }
    }
    add();
  }
  function nodeButton(node, choose, cls = "name") {
    const btn = button(node.sameName ? node.name + " · " + node.id : node.name, () => choose(node), cls);
    btn.title = node.name + " · " + node.id + " · " + node.packageName;
    return btn;
  }
  function describe(edge) {
    const r = edge.resource;
    const a = [...r.senders.get(edge.from)].join(", "),
      b = [...r.listeners.get(edge.to)].join(", ");
    return r.kind === script ? "Script bundle ID · Used by " + quantity(r.senders.size, "iFlow") : a + " → " + b;
  }
  function relationship(edge, choose) {
    const { from, to, resource: r } = edge;
    const arrow = el("span", "arrow", "→");
    arrow.setAttribute("aria-label", r.kind === queue ? "Possible consumer" : r.kind === script ? "Uses" : "Calls");
    const row = box("relation", tag(r.kind), nodeButton(from, choose), arrow, nodeButton(to, choose));
    if (edge.cross) row.append(el("span", "muted", from.pkg + " → " + to.pkg));
    if (edge.cycle) {
      const directCycle = r.kind !== queue && from.staticCycle && from.staticCycle === to.staticCycle;
      row.append(el("strong", "cycle", directCycle ? "↻ Static cycle" : "↻ Possible cycle via JMS"));
    }
    return box("item", row, box("evidence", el("code", "address", r.value), el("span", "muted", describe(edge) + (r.scope ? " · " + r.scope : ""))));
  }

  function drawMap(host, scope, focus, choose, showList) {
    // Both traversals are breadth-first. Retain the nearest levels without sorting the full graph.
    const byDistance = [];
    for (const entry of scope.levels) {
      const distance = Math.abs(entry[1]);
      if (distance >= 60) continue;
      const group = (byDistance[distance] ??= []);
      if (group.length < 60) group.push(entry);
    }
    const shown = byDistance.flat().slice(0, 60),
      columns = new Map(),
      points = new Map();
    for (const [n, l] of shown) {
      if (!columns.has(l)) columns.set(l, []);
      columns.get(l).push(n);
    }
    const left = Math.min(...columns.keys()),
      right = Math.max(...columns.keys());
    const high = Math.max(...[...columns.values()].map((a) => a.length));
    const top = 76,
      rowHeight = 132;
    const height = high * rowHeight + top + 32;
    const headings = new Map();
    let step, card;
    const viewport = el("div", "viewport"),
      canvas = el("div", "canvas");
    viewport.tabIndex = 0;
    viewport.setAttribute("aria-label", "Dependency graph. Scroll to explore, select an iFlow to refocus.");
    canvas.style.height = height + "px";
    viewport.append(canvas);
    const ns = "http://www.w3.org/2000/svg";
    function svg(name, attrs) {
      const n = document.createElementNS(ns, name);
      for (const [key, v] of Object.entries(attrs)) n.setAttribute(key, v);
      return n;
    }
    const wires = svg("svg", { height, "aria-hidden": "true" });
    canvas.append(wires);
    for (const [level, group] of columns) {
      const heading = el("div", "column", level === 0 ? "Selected" : (level < 0 ? "Upstream" : "Downstream") + " · " + Math.abs(level));
      headings.set(level, heading);
      canvas.append(heading);
      group.forEach((n, i) => {
        const y = top + ((high - group.length) / 2 + i) * rowHeight;
        const btn = nodeButton(n, choose, "node");
        btn.setAttribute("aria-pressed", String(n === focus));
        points.set(n, { btn, y });
        btn.style.top = y + "px";
        btn.replaceChildren(el("span", "package", n.packageName), el("strong", "nodeName", n.name), box("badges", badge(n)));
        if (n.type === "ScriptCollection") btn.firstChild.textContent = script + " · " + n.packageName;
        if (n.cycle) btn.lastChild.append(cycleBadge(n));
        if (n.sameName) btn.firstChild.textContent = n.id + " · " + n.packageName;
        canvas.append(btn);
      });
    }
    const drawn = linkRows(scope, { visible: points }).page(0, 120);
    // Fit adjacent columns before requiring panning. Keep room for return
    // paths and arrowheads, and never scale text or recreate focused buttons.
    function arrange(available) {
      const span = right - left;
      const compact = available < span * 272 + 260;
      const gap = compact ? 36 : 76;
      const size = Math.min(196, Math.max(154, Math.floor((available - 64 - gap * span) / (span + 1))));
      if (size === card && step === size + gap) return;
      card = size;
      step = card + gap;
      const width = span * step + card + 64;
      canvas.style.width = width + "px";
      canvas.style.setProperty("--dep-card-width", card + "px");
      for (const [level, group] of columns) {
        const x = 32 + (level - left) * step;
        headings.get(level).style.left = x + "px";
        for (const n of group) {
          const p = points.get(n);
          p.x = x;
          p.btn.style.left = x + "px";
        }
      }
      wires.setAttribute("width", width);
      wires.replaceChildren();
      const pairs = new Map();
      for (const e of drawn) {
        const a = points.get(e.from),
          b = points.get(e.to);
        const key = e.from.index + "-" + e.to.index;
        const offset = pairs.get(key) || 0;
        pairs.set(key, offset + 1);
        const shift = (offset % 5) * 6;
        const color = e.resource.kind === direct ? "var(--cpih-link)" : e.resource.kind === queue ? "var(--dep-teal)" : "var(--dep-purple)";
        let x = a.x + card,
          y = a.y + 49 + shift,
          tx = b.x - 3,
          ty = b.y + 49 + shift;
        let d, tip;
        if (tx > x && b.x - a.x === step) {
          const mid = (x + tx) / 2;
          d = "M" + x + " " + y + " C" + mid + " " + y + " " + mid + " " + ty + " " + tx + " " + ty;
          tip = "M" + (tx - 8) + " " + (ty - 4) + " L" + tx + " " + ty + " l-8 4Z";
        } else {
          // Keep long, return and same-column links in the gutters.
          const lane = 12 + (pairs.size % 4) * 5;
          const route = top - lane;
          if (a === b) {
            x = a.x + card * 0.7;
            tx = b.x + card * 0.3;
            ty = b.y - 3;
            d = "M" + x + " " + a.y + " V" + (a.y - 18) + " H" + tx + " V" + ty;
            tip = "M" + (tx - 4) + " " + (ty - 8) + " L" + tx + " " + ty + " l4 -8Z";
          } else {
            const sign = b.x > a.x ? 1 : -1;
            if (sign < 0) {
              x = a.x;
              tx = b.x + card + 3;
            }
            d = "M" + x + " " + y + " h" + sign * lane + " V" + route + " H" + (tx - sign * lane) + " V" + ty + " H" + tx;
            tip = "M" + (tx - sign * 8) + " " + (ty - 4) + " L" + tx + " " + ty + " l" + -sign * 8 + " 4Z";
          }
        }
        const path = svg("path", { d, stroke: color, "stroke-width": 2, fill: "none", "stroke-dasharray": e.resource.kind === queue ? "5 4" : "none" });
        const title = svg("title", {});
        title.textContent = e.from.name + " → " + e.to.name + " · " + e.resource.kind + " · " + e.resource.value;
        path.append(title);
        wires.append(path, svg("path", { d: tip, fill: color }));
      }
    }
    const legend = box("legend", tag(direct), tag(queue), tag(script), el("small", "muted", "Arrows show design references. Dashed JMS links show possible delivery."));
    const fit = button("Center", center);
    fit.title = "Return to the selected iFlow";
    // Keep cards readable on narrow screens. Move one graph
    // column at a time, without changing selection or rebuilding the graph.
    const pan = (delta) => {
      viewport.scrollLeft += delta * step;
    };
    const prev = button("←", () => pan(-1));
    const next = button("→", () => pan(1));
    prev.title = "Scroll to previous column";
    next.title = "Scroll to next column";
    prev.setAttribute("aria-label", prev.title);
    next.setAttribute("aria-label", next.title);
    legend.append(box("pan", prev, fit, next));
    host.append(legend);
    if (shown.length < scope.levels.size || drawn.length < scope.linkCount) host.append(button("Map limited to " + shown.length + " nodes and " + drawn.length + " links · See full list", showList, "name"));
    host.append(viewport);
    function center() {
      if (!viewport.isConnected) return;
      arrange(viewport.clientWidth);
      const p = points.get(focus);
      prev.hidden = next.hidden = viewport.scrollWidth <= viewport.clientWidth;
      viewport.scrollLeft = p.x + card / 2 - viewport.clientWidth / 2;
      viewport.scrollTop = p.y + 49 - viewport.clientHeight / 2;
    }
    requestAnimationFrame(center);
    if (!drawn.length) host.append(el("p", "empty", "No links in this view. Check filters, Resources and Review for unresolved targets or incomplete coverage."));
    else {
      const summary = box("summary", el("strong", "", "Connections · " + scope.linkCount), button("View list", showList, "name"));
      host.append(summary);
      for (const e of drawn.slice(0, 4)) host.append(relationship(e, choose));
    }
    return center;
  }

  let announcementHint;
  function open(helper) {
    if (document.querySelector("." + prefix)) return;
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
    const modal = el("div");
    modal.dataset.version = plugin.version;
    modal.className = "cpiHelper ui modal " + prefix;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "iFlow Dependency Viewer");
    const header = el("div");
    header.className = "header";
    const close = button("Close", () => cpihModal.hide(modal));
    const start = button("Scan tenant", () => run(), "primary");
    const retry = button("Retry failed");
    const unread = (flow) => !flow.design && !flow.failed;
    retry.hidden = true;
    const cancel = button("Cancel", () => active?.abort());
    cancel.hidden = true;
    header.append(el("strong", "", "iFlow Dependency Viewer"), el("small", "tenant", location.host + " · Read only"), retry, start, cancel, close);
    const status = el("div", "status");
    status.setAttribute("role", "status");
    const meter = el("progress", "meter");
    meter.hidden = true;
    meter.setAttribute("aria-label", "Scan progress");
    const main = el("div", "main");
    modal.append(header, status, meter, main);
    const intro = box(
      "intro",
      el("strong", "", "Trace the impact of a change"),
      el("p", "", "Scan accessible packages to find callers, destinations and shared scripts. Choose an iFlow, follow the arrows or open Impact to inspect callers and destinations at all levels."),
      box("legend", tag(direct), tag(queue), tag(script)),
      el("p", "muted", "Reads the configuration of each accessible iFlow and deployment status. Results stay in this dialog. No saves or deployments.")
    );
    main.append(intro);
    status.textContent = "Choose Scan tenant to begin. You can cancel a scan and inspect partial results.";
    let active,
      listing,
      centerMap,
      closed = false,
      previous;
    const resize = new ResizeObserver(() => centerMap?.());
    resize.observe(main);
    function deactivate(changes, area) {
      const change = changes[prefix + "---isActive"];
      if (area === "sync" && change && change.newValue !== true) cpihModal.hide(modal);
    }
    chrome.storage.onChanged.addListener(deactivate);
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
    modal.onkeydown = (e) => {
      if (e.key !== "Tab") return;
      const controls = [...modal.querySelectorAll("button, a, input, select, summary, [tabindex='0']")];
      const visible = (n) => !n.disabled && n.getClientRects().length;
      const first = controls.find(visible),
        last = controls.findLast(visible);
      if (e.shiftKey && e.target === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && e.target === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    cpihModal.show(modal, {
      onVisible: () => {
        if (!closed && !active && start.isConnected) start.focus();
      },
      onHidden: () => {
        window.removeEventListener("keydown", clearSearch, true);
        closed = true;
        active?.abort();
        listing?.abort();
        resize.disconnect();
        centerMap = null;
        chrome.storage.onChanged.removeListener(deactivate);
        modal.remove();
      },
    });
    async function run(prior, view, single) {
      if (active || closed || (prior?.stop && prior.stop !== "Cancelled")) return;
      listing?.abort();
      listing = null;
      const ctrl = new AbortController();
      centerMap = null;
      const began = performance.now();
      active = ctrl;
      const state = prior || { flows: [], collections: [], failures: [], phase: "packages", read: 0, total: 0, done: 0 };
      // Resume never repeats completed reads, including failures. Retrying a
      // temporary failure is a separate, explicit action on the same snapshot.
      const resume = !!prior?.remaining;
      const jobs = single ? [single] : prior?.flows.filter(resume ? unread : (f) => f.retryable);
      state.stop = null;
      if (prior) {
        // Release the old graph before rebuilding. Reuse parsed designs, never old edges.
        for (const node of [...state.flows, ...state.collections]) {
          node.resources = node.issues = node.incoming = node.outgoing = node.staticCycle = node.cycle = undefined;
        }
      }
      const oldCount = state.read;
      // Release the previous explorer and its graph while waiting for SAP.
      retry.onclick = null;
      state.preferred = view?.node;
      retry.hidden = true;
      start.hidden = true;
      cancel.hidden = false;
      meter.hidden = false;
      status.removeAttribute("data-tone");
      status.textContent = resume ? "Continuing the previous scan…" : prior ? "Retrying temporary read failures…" : "Reading available packages…";
      meter.removeAttribute("value");
      main.replaceChildren(box("intro", el("strong", "", resume ? "Reading remaining designs" : prior ? "Retrying failed designs" : "Scanning accessible designs"), el("p", "muted", "You can cancel at any time. Completed reads will remain available for review.")));
      cancel.focus();
      let last = 0, progressTimer;
      const pending = search("Find an iFlow while scanning");
      const choices = el("div", "choices");
      const preview = el("p", "muted", "Choose a starting point now or wait for all results.");
      function suggest() {
        const term = pending.value.trim().toLowerCase();
        choices.replaceChildren();
        if (!term) return;
        for (const f of state.flows) {
          if (!f.search.includes(term)) continue;
          choices.append(
            button(
              f.name + " · " + f.pkg + " / " + f.id,
              () => {
                view = null;
                if (state.trail) state.trail.length = 0;
                state.preferred = f;
                preview.textContent = "Will open " + f.name + " in " + f.pkg + " when the scan finishes.";
                pending.value = "";
                choices.replaceChildren();
                pending.focus();
              },
              "name"
            )
          );
          if (choices.childElementCount === 5) break;
        }
        if (!choices.childElementCount) choices.append(el("span", "muted", "No matching iFlow."));
      }
      onSearch(pending, suggest);
      pending.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) choices.querySelector("button")?.click();
      };
      function paintProgress(done, total) {
        if (closed || ctrl.signal.aborted) return;
        last = performance.now();
        meter.max = total || 1;
        meter.value = done;
        status.textContent = "Reading " + state.phase + " · " + done + " / " + total + (prior && !resume ? " · " + (state.read - oldCount) + " recovered" : " · " + quantity(state.failures.length, "read error"));
      }
      function report(done, total) {
        if (closed || ctrl.signal.aborted) return;
        if (done === 0 && state.phase === "iFlows" && total > 0) main.firstChild.append(preview, pending, choices);
        // Flush the last update in a burst even if all remaining requests stall.
        clearTimeout(progressTimer);
        const delay = 80 - (performance.now() - last);
        if (done > 1 && done < total && delay > 0) progressTimer = setTimeout(() => paintProgress(done, total), delay);
        else paintProgress(done, total);
      }
      try {
        await scan(state, ctrl.signal, report, jobs, resume);
      } catch (e) {
        if (ctrl.signal.aborted) state.stop ||= "Cancelled";
        else {
          state.failures.push({ label: "Workspace", message: reason(e) });
          if (stopScan(e)) state.stop = reason(e);
        }
      } finally {
        clearTimeout(progressTimer);
        active = null;
        start.hidden = false;
        start.textContent = "Rescan";
        cancel.hidden = true;
        meter.hidden = true;
      }
      if (closed) return;
      if (prior) {
        // Keep unresolved failures (including jobs not reached after cancellation).
        state.failures = state.failures.filter((f) => !f.flow || !f.flow.design);
        for (const failure of state.failures) if (failure.flow) failure.message = failure.flow.failed;
      }
      // An interrupted catalog has no safe continuation point. A failed
      // sign-in or rate limit must also stop all follow-up work.
      const canContinue = state.stop === "Cancelled" && state.phase !== "packages" && !!state.runtime;
      const remaining = canContinue ? state.flows.filter(unread).length : 0;
      state.remaining = remaining;
      const retryCount = !remaining && (!state.stop || canContinue) ? state.flows.filter((f) => f.retryable).length : 0;
      if (remaining || retryCount) {
        retry.textContent = remaining ? "Resume · " + remaining : "Retry failed · " + retryCount;
        retry.title = remaining ? "Read only unfinished designs. Rescan refreshes all designs and deployments." : "Retry temporary iFlow read failures only. Rescan refreshes all designs and deployments.";
        retry.hidden = false;
      }
      state.incomplete = !!state.stop || state.failures.some((f) => !f.runtime) || state.read !== state.flows.length;
      const partial = state.incomplete || !state.runtime;
      const message = (state.stop ? state.stop + " · " : "") + (partial ? "Partial scan" : "Scan complete") + " · " + state.read + " / " + quantity(state.flows.length, "design") + " read · " + quantity(state.failures.length, "read error");
      if (partial) status.dataset.tone = "warning";
      status.textContent = message;
      main.replaceChildren();
      if (!state.flows.length && !state.collections.length) {
        const title = state.incomplete ? "Catalog unavailable or incomplete" : "No iFlows available";
        main.append(box("intro", el("strong", "", title), el("p", "muted", state.incomplete ? "Dependency counts are unknown. Check access and rescan." : "No visible designs in the packages read.")));
        if (state.failures.length) pager(main, state.failures, (f) => el("p", "empty", f.label + " · " + f.message));
        start.focus();
        return;
      }
      const graph = indexDesigns(state);
      const ms = Math.round(performance.now() - began);
      state.elapsed = (state.elapsed || 0) + ms;
      const duration = (value) => (value < 1000 ? value + " ms" : (value / 1000).toFixed(1) + " s");
      const links = quantity(graph.linkCount, "link");
      const coverage = !state.incomplete ? links : graph.linkCount ? links + " found so far" : "Link count unknown";
      status.textContent += " · " + coverage + " · " + duration(ms);
      if (prior) status.textContent += " (" + duration(state.elapsed) + " total)";
      if (state.incomplete) status.textContent += " · Incomplete coverage may hide links";
      if (!state.runtime) status.textContent += " · Deployment status unavailable";
      if (!partial) status.textContent += " · Design matches do not prove runtime delivery";
      if (prior) status.textContent += " · " + (state.read - oldCount) + (resume ? " more read" : " recovered") + " · Deployments from original scan.";
      const retryHint = document.createTextNode(retryCount ? " · Retry failed: " + quantity(retryCount, "design") : "");
      status.append(retryHint);
      explorer(state, graph, pending.value, view, retryHint);
    }
    function explorer(state, graph, query, view, retryHint) {
      // Build once per scan. Searching or paging the review must not walk the full graph again.
      const errors = state.failures.length ? graph.review.filter((r) => r.kind === "Read error") : [];
      const counts = new Map();
      for (const { problem } of errors) counts.set(problem, (counts.get(problem) || 0) + 1);
      const summary = [...counts].sort((a, b) => b[1] - a[1]).map(([problem, count]) => count + " × " + problem).join(" · ");
      const guidance = el("p", "muted");
      function updateGuidance() {
        const advice = state.stop && state.stop !== "Cancelled"
          ? "Reads stopped. Resolve the issue above before rescanning."
          : state.remaining ? "Use Resume to read unfinished designs only."
          : retry.hidden ? "Rescan to refresh the catalog and deployments."
          : "Use Retry failed for temporary errors only. Rescan refreshes the entire catalog.";
        guidance.textContent = advice + (summary ? " · " + summary : "");
      }
      updateGuidance();
      const shell = el("div", "shell"),
        side = el("aside", "side"),
        detail = el("section", "detail");
      const find = search("Find iFlow, ID or package"),
        catalog = el("div", "catalog"),
        count = el("strong", "count");
      const groups = [
        ["", "All iFlows"],
        ["scripts", "Script Collections"],
        ["cross", "Cross-package links"],
        ["drift", "Version differs"],
        ["linked", "Connected"],
        ["cycle", "In any cycle"],
        ["staticCycle", "Static cycle"],
        ["possibleCycle", "Cycle only via JMS"],
        ["review", "Needs review"],
        ["isolated", "No matched links"],
        ["unread", "Design not read"],
      ];
      const filter = select("Filter iFlows", groups, showCatalog);
      const reset = button(
        "Clear",
        () => {
          find.value = filter.value = "";
          showCatalog();
          find.focus();
        },
        "name"
      );
      side.append(box("toolbar", count, reset), find, filter, catalog);
      shell.append(side, detail);
      main.append(shell);
      let focus =
        state.preferred ||
        graph.nodes.find((f) => previous && previous.id === f.id && previous.pkg === f.pkg && previous.type === f.type) ||
        state.flows.find((f) => f.id === helper.currentIflowId && f.pkg === helper.currentPackageId) ||
        state.flows.find((f) => f.outgoing.length && f.incoming.length) ||
        state.flows.find((f) => f.outgoing.length) ||
        state.flows[0] ||
        state.collections[0];
      if (focus.type === "ScriptCollection") filter.value = "scripts";
      // Retry/resume re-index the same catalog. Keep navigation with that catalog,
      // using resource keys so old relationships and their models can be collected.
      const trail = state.trail ??= [];
      const back = button("← Back", () => {
        const last = trail.pop();
        if (last) choose(last.node, last);
      });
      const title = el("div", "identity"),
        tabs = el("div", "tabs"),
        body = el("div", "body");
      const direction = select(
        "Direction",
        [
          ["both", "Both directions"],
          ["up", "Upstream"],
          ["down", "Downstream"],
        ],
        render
      );
      const depth = select(
        "Depth",
        [
          ["1", "1 hop"],
          ["2", "2 hops"],
          ["3", "3 hops"],
          ["5", "5 hops"],
          ["all", "All levels"],
        ],
        render
      );
      const type = select(
        "Connection type",
        [
          ["", "All connections"],
          [direct, direct],
          [queue, "JMS queues"],
          [script, script],
        ],
        render
      );
      const tools = box("toolbar", direction, depth, type);
      const sub = search("Search within results");
      const local = select(
        "Result scope",
        [
          ["focus", "Selected only"],
          ["all", "Entire scan"],
        ],
        render
      );
      const impactDirection = select(
        "Impact direction",
        [
          ["up", "Upstream callers"],
          ["down", "Downstream destinations"],
        ],
        () => {
          sub.value = "";
          impactFilter.value = "";
          render();
        }
      );
      const impactFilter = select(
        "Impact filter",
        [
          ["", "All iFlows"],
          ["static", "Static references"],
          ["queue", "Possible via JMS"],
          ["remote", "Other packages"],
          ["started", "Started only"],
        ],
        render
      );
      const errorsOnly = el("input");
      errorsOnly.type = "checkbox";
      errorsOnly.onchange = () => {
        if (errorsOnly.checked) local.value = "all";
        render();
      };
      const errorsLabel = el("label", "toggle");
      errorsLabel.append(errorsOnly, "Read errors only");
      const page = box("toolbar", sub, local, impactDirection, impactFilter, errorsLabel);
      if (state.failures.length)
        status.append(
          " ",
          button(
            "Inspect read errors",
            () => {
              mode = "Review";
              sub.value = "";
              errorsOnly.checked = true;
              local.value = "all";
              render();
              errorsOnly.focus();
            },
            "name"
          )
        );
      detail.append(title, tabs, tools, page, body);
      let linkPage = 1;
      const impact = new Map();
      let mode = "Map",
        scope,
        scopeKey;
      const cycleOnly = el("input");
      cycleOnly.type = "checkbox";
      cycleOnly.onchange = render;
      const cycleLabel = el("label", "toggle");
      cycleLabel.append(cycleOnly, "Cycle links only");
      const crossOnly = el("input");
      crossOnly.type = "checkbox";
      crossOnly.onchange = render;
      const crossLabel = el("label", "toggle");
      crossLabel.append(crossOnly, "Cross-package only");
      tools.append(cycleLabel, crossLabel);
      const tabButtons = new Map();
      for (const name of ["Map", "Impact", "List", "Resources", "Review"]) {
        const btn = button(name, () => switchMode(name), "tab");
        if (name === "Impact") btn.title = "Find callers or destinations across all levels";
        tabButtons.set(name, btn);
        tabs.append(btn);
      }
      function switchMode(name) {
        mode = name;
        errorsOnly.checked = false;
        impactFilter.value = "";
        sub.value = "";
        local.value = name === "Review" && !focus.issues.length ? "all" : "focus";
        if (mode !== "List") {
          cycleOnly.checked = false;
          crossOnly.checked = false;
        }
        render();
      }
      onSearch(find, showCatalog);
      find.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) catalog.querySelector("button[data-index]")?.click();
      };
      onSearch(sub, render);
      function matchesGroup(n) {
        const linked = n.incoming.length + n.outgoing.length;
        switch (filter.value) {
          case "cross":
            return n.cross;
          case "drift":
            return !!n.deployed && !!n.version && n.deployed !== n.version;
          case "linked":
            return !!linked;
          case "cycle":
            return !!n.cycle;
          case "staticCycle":
            return !!n.staticCycle;
          case "possibleCycle":
            return !!n.cycle && !n.staticCycle;
          case "review":
            return !!n.issues.length;
          case "unread":
            return !n.design;
          case "isolated":
            return !!n.design && !linked;
          default:
            return true;
        }
      }
      function showCatalog(restore) {
        const term = find.value.trim().toLowerCase();
        const scripts = filter.value === "scripts";
        const source = scripts ? state.collections : state.flows;
        find.placeholder = scripts ? "Find collection, ID or package" : "Find iFlow, ID or package";
        find.setAttribute("aria-label", find.placeholder);
        const rows = source.filter((n) => n.search.includes(term) && matchesGroup(n));
        count.textContent = rows.length + " / " + quantity(source.length, scripts ? "collection" : "iFlow");
        catalog.replaceChildren();
        delete catalog.dataset.loaded;
        if (filter.value === "drift" && !state.runtime) {
          count.textContent = "Version unknown";
          catalog.append(el("p", "warn", "Deployment status unavailable. Rescan or choose another filter."));
          return;
        }
        // Keep an editor selection visible even beyond the first catalog page.
        const selected = rows.indexOf(focus);
        if (selected >= (restore?.catalogRows || 60)) rows.unshift(...rows.splice(selected, 1));
        pager(
          catalog,
          rows,
          (n) => {
            const b = nodeButton(n, choose, "entry");
            b.dataset.index = n.index;
            b.setAttribute("aria-pressed", String(n === focus));
            let hint = "Not read";
            if (scripts) {
              hint = n.duplicate ? "Ambiguous ID" : state.incomplete && !n.inCount ? "Usage unknown" : "Used by " + quantity(n.inCount, "iFlow") + (state.incomplete ? " · partial scan" : " in scan");
            } else if (n.design) {
              hint = "In " + n.inCount + "   ·   Out " + n.outCount;
              if (state.incomplete) hint = n.inCount || n.outCount ? hint + " · partial scan" : "No matches yet · partial scan";
            }
            b.replaceChildren(el("strong", "nodeName", n.name), el("small", "package", n.packageName + " · " + n.id), box("badges", el("span", "muted", hint)));
            if (n.cycle) b.lastChild.append(cycleBadge(n));
            if (n.issues.length) b.lastChild.append(el("span", "warn", n.issues.length + " to review"));
            return b;
          },
          scripts ? (source.length ? "No matching collections. Change the search." : "No Script Collections found in this scan.") : "No match. Clear the filters to see all iFlows.",
          60,
          restore?.catalogRows
        );
      }
      // Retry uses the original catalog. Preserve the exact node and filters,
      // never the old graph or detached DOM.
      function position(resource) {
        return {
          node: focus,
          query: find.value,
          filter: filter.value,
          mode,
          linkPage,
          resource,
          // Remember the reading position without retaining detached DOM or SAP models.
          catalogRows: Number(catalog.dataset.loaded) || 0,
          catalogTop: catalog.scrollTop,
          resultRows: Number(body.dataset.loaded) || 0,
          resultTop: body.scrollTop,
          detailTop: detail.scrollTop,
          direction: direction.value,
          depth: depth.value,
          type: type.value,
          sub: sub.value,
          local: local.value,
          impact: impactFilter.value,
          impactDirection: impactDirection.value,
          cycle: cycleOnly.checked,
          cross: crossOnly.checked,
          errors: errorsOnly.checked,
        };
      }
      if (!retry.hidden) retry.onclick = () => run(state, position());
      function choose(node, restore, resource) {
        if (!node) return;
        const following = node !== focus && !restore;
        if (following) {
          trail.push(position(resource));
          if (trail.length > 100) trail.shift();
        }
        focus = node;
        previous = { id: focus.id, pkg: focus.pkg, type: focus.type };
        impact.clear();
        impactDirection.value = restore?.impactDirection ?? "up";
        errorsOnly.checked = !!(restore?.errors && state.failures.length);
        crossOnly.checked = restore?.cross ?? false;
        cycleOnly.checked = !!(restore?.cycle && focus.cycle);
        direction.value = restore?.direction ?? "both";
        depth.value = restore?.depth ?? depth.value;
        type.value = restore?.type ?? "";
        sub.value = restore?.sub ?? "";
        local.value = restore?.local ?? "focus";
        impactFilter.value = restore?.impact ?? "";
        if (restore) mode = restore.mode;
        else if (node.type === "ScriptCollection") mode = "Resources";
        else if (mode !== "List") mode = "Map";
        // Follow the selected resource across catalogs. Preserve the former
        // search and filter in the trail so Back returns to the original list.
        if (restore) {
          filter.value = restore.filter === "unread" && !state.flows.some((f) => !f.design) ? "" : restore.filter;
          find.value = restore.query;
          showCatalog(restore);
        } else if ((node.type === "ScriptCollection") !== (filter.value === "scripts")) {
          filter.value = node.type === "ScriptCollection" ? "scripts" : "";
          find.value = "";
          showCatalog();
        }
        // Reveal targets on later pages. Only relax filters that actually
        // hide the destination. Back restores the original search and group.
        if (following && !catalog.querySelector('[data-index="' + focus.index + '"]')) {
          if (!focus.search.includes(find.value.trim().toLowerCase())) find.value = "";
          if (!matchesGroup(focus)) filter.value = "";
          showCatalog();
        }
        const old = catalog.querySelector('[aria-pressed="true"]');
        old?.setAttribute("aria-pressed", "false");
        const selected = catalog.querySelector('[data-index="' + focus.index + '"]');
        selected?.setAttribute("aria-pressed", "true");
        if (restore) catalog.scrollTop = restore.catalogTop;
        else selected?.scrollIntoView({ block: "nearest" });
        render(restore);
        if (restore) body.scrollTop = restore.resultTop;
        detail.scrollTop = restore?.detailTop ?? 0;
        if (!modal.contains(document.activeElement)) (following && !back.hidden ? back : tabButtons.get(mode)).focus({ preventScroll: true });
      }
      function showLinks(matches, initialPage) {
        const size = 60,
          pages = Math.ceil(matches.length / size);
        const summary = el("span", "muted");
        summary.setAttribute("aria-live", "polite");
        const controls = box("toolbar", summary);
        const results = el("div", "results");
        if (cycleOnly.checked && focus.cycle) {
          const evidence = el("details", "disclosure");
          const heading = el("summary", "", focus.staticCycle ? "Show static cycle path" : "Show possible cycle path via JMS");
          evidence.append(heading);
          evidence.ontoggle = () => {
            if (!evidence.open || evidence.childElementCount > 1) return;
            if (!evidence.isConnected) return;
            const path = cyclePath(focus);
            const route = el("div", "route");
            route.append(
              el("p", "muted", quantity(path.length, "hop") + (state.incomplete ? " · Partial scan. " : " · ") + "Independent of list filters. " + (focus.staticCycle ? "ProcessDirect references only." : "JMS delivery depends on the runtime."))
            );
            pager(route, path, (edge) => relationship(edge, choose), "Path unavailable. Rescan to confirm.", 12);
            evidence.append(route);
          };
          body.append(evidence);
        }
        body.append(controls);
        if (focus.cycle) body.append(el("p", "muted", "Cycle labels use all scanned links. JMS delivery depends on the runtime."));
        body.append(results);
        const prev = button("Previous", () => go(linkPage - 1)),
          next = button("Next", () => go(linkPage + 1));
        const jump = el("input", "field");
        jump.type = "number";
        jump.min = "1";
        jump.max = String(pages);
        jump.setAttribute("aria-label", "Link page");
        jump.onchange = () => go(jump.valueAsNumber);
        jump.onkeydown = (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            go(jump.valueAsNumber);
          }
        };
        if (pages > 1) {
          controls.classList.add(prefix + "-pagination");
          controls.append(prev, box("pageNumber", "Page", jump, "of " + pages), next);
        }
        function go(value) {
          linkPage = Number.isInteger(value) ? Math.max(1, Math.min(pages, value)) : 1;
          const start = (linkPage - 1) * size;
          summary.textContent = pages > 1 ? start + 1 + "–" + Math.min(start + size, matches.length) + " of " + matches.length + " links" : quantity(matches.length, "link");
          jump.value = String(linkPage);
          prev.disabled = linkPage === 1;
          next.disabled = linkPage >= pages;
          results.replaceChildren(...matches.page(start, size).map((e) => relationship(e, choose)));
          if (!matches.length) results.append(el("p", state.incomplete ? "warn" : "empty", state.incomplete ? "No links match in the designs read. Coverage is incomplete. Check Review or rescan." : "No links match. Check filters or review unresolved endpoints."));
          body.scrollTop = 0;
        }
        go(initialPage);
      }
      // Review may target a different design from the current analysis. Preserve both identities.
      function retryDesign(flow, inline = false) {
        if (!flow?.retryable || retry.hidden || state.remaining) return null;
        const action = button("Retry this design", () => {
          if (action.isConnected && !retry.hidden && flow.retryable) run(state, position(), flow);
        }, inline ? "name" : "button");
        if (inline) {
          action.dataset.retryDesign = "";
          action.setAttribute("aria-label", "Retry this design · " + flow.pkg + " / " + flow.id);
        }
        return action;
      }
      function listingCheck(flow) {
        const result = el("span", "muted");
        result.setAttribute("aria-live", "polite");
        const check = button("Check package listing", async () => {
          if (state.stop || listing || closed || active || !check.isConnected) return;
          const request = new AbortController();
          listing = request;
          for (const b of body.querySelectorAll("[data-check-listing]")) b.disabled = true;
          result.textContent = "Checking package…";
          try {
            const list = await get(flow.path, request.signal);
            if (!request.signal.aborted) result.textContent = compareListing(list, flow);
          } catch (e) {
            if (request.signal.aborted) return;
            result.textContent = reason(e);
            if (stopScan(e)) {
              state.stop = reason(e);
              retry.hidden = true;
              retry.onclick = null;
              retryHint.remove();
              for (const b of body.querySelectorAll("[data-retry-design]")) b.remove();
              updateGuidance();
              status.prepend(state.stop + " · ");
            }
          } finally {
            if (listing === request) {
              listing = null;
              if (!state.stop) for (const b of body.querySelectorAll("[data-check-listing]")) b.disabled = false;
            }
          }
        });
        check.disabled = !!listing;
        check.dataset.checkListing = "";
        return box("toolbar", check, result);
      }
      function render(restore) {
        listing?.abort();
        listing = null;
        const key = [focus.index, direction.value, depth.value, type.value].join("|");
        if (scopeKey !== key && (mode === "Map" || mode === "List")) {
          scope = neighborhood(focus, direction.value, depth.value === "all" ? Infinity : Number(depth.value), type.value);
          scopeKey = key;
        }
        const term = sub.value.trim().toLowerCase();
        const link = focus.duplicate || focus.alias || (focus.type === "IFlow" && (!valid(focus.artifact) || !valid(focus.entity))) ? null : el("a", "jump", focus.type === "IFlow" ? "Open iFlow ↗" : "Open collection ↗");
        if (link) {
          link.href = cpihTenantBase() + cpihArtifactPath(focus.pkg, focus.type, focus.id);
          link.onclick = (e) => {
            if (cpihNavigate(link.href, e)) cpihModal.hide(modal);
          };
        }
        back.hidden = !trail.length;
        const headline = box("headline", back, el("strong", "title", focus.name), badge(focus));
        if (link) headline.append(link);
        const meta = box("meta", el("span", "", focus.packageName + " · " + focus.pkg), el("code", "", focus.id), el("span", "", "Design " + (focus.version || "—")));
        if (focus.type === "ScriptCollection") {
          meta.prepend(tag(script));
        }
        if (focus.alias) meta.append(el("span", "warn", "Ambiguous workspace entity · editor link unavailable"));
        else if (!link && !focus.duplicate) meta.append(el("span", "warn", "Incomplete ID · editor link unavailable"));
        if (focus.duplicate) meta.append(el("span", "warn", "Ambiguous ID · editor link unavailable"));
        if (focus.deployed) meta.append(el("span", focus.deployed === focus.version ? "" : "warn", "Deployed " + focus.deployed + (focus.version && focus.deployed !== focus.version ? " · Version differs" : "")));
        if (focus.cycle)
          meta.append(
            button(
              focus.staticCycle
                ? "↻ Cycle · Static · " + quantity(focus.staticCycle.length, "iFlow") + (focus.cycle.length === focus.staticCycle.length ? "" : " · " + focus.cycle.length + " including JMS")
                : "↻ Cycle · Possible via JMS · " + quantity(focus.cycle.length, "iFlow"),
              () => {
                depth.value = "all";
                type.value = "";
                direction.value = "both";
                cycleOnly.checked = true;
                crossOnly.checked = false;
                switchMode("List");
              },
              "cycle"
            )
          );
        const unread = focus.type === "IFlow" && !focus.design;
        if (unread) meta.append(button("Design not read · Review", () => switchMode("Review"), "warn"));
        else if (focus.issues.length) meta.append(button(focus.issues.length + " to review", () => switchMode("Review"), "warn"));
        title.replaceChildren(headline, meta);
        const warnings = graph.review.length;
        const entire = local.value === "all";
        const ambiguous = focus.type === "ScriptCollection" && focus.duplicate;
        const unknown = unread || ambiguous;
        const totals = {
          Map: scopeKey === key ? scope.levels.size : null,
          List: scopeKey === key ? scope.linkCount : null,
          Resources: mode === "Resources" && entire ? graph.resources.size : focus.resources.size,
          Review: mode === "Review" && errorsOnly.checked ? state.failures.length : mode === "Review" && !entire ? focus.issues.length : warnings,
        };
        cycleLabel.hidden = mode !== "List" || !focus.cycle;
        crossLabel.hidden = mode !== "List";
        for (const [name, b] of tabButtons) {
          b.textContent = totals[name] == null || (unknown && name !== "Review" && !(name === "Resources" && mode === "Resources" && entire)) ? name : name + " · " + totals[name];
          b.setAttribute("aria-pressed", String(name === mode));
        }
        tools.hidden = unknown || (mode !== "Map" && mode !== "List");
        page.hidden = mode === "Map" || (unknown && (mode === "Impact" || mode === "List"));
        local.hidden = mode === "List" || mode === "Impact";
        impactDirection.hidden = mode !== "Impact" || focus.type !== "IFlow" || unknown;
        impactFilter.hidden = mode !== "Impact" || unknown;
        errorsLabel.hidden = mode !== "Review" || !state.failures.length;
        if (mode === "Review" && errorsOnly.checked) local.hidden = true;
        body.replaceChildren();
        delete body.dataset.loaded;
        body.scrollTop = 0;
        centerMap = null;
        if (unread && mode !== "Review" && !(mode === "Resources" && entire)) {
          const next = retryDesign(focus) || button("Review this iFlow", () => switchMode("Review"));
          body.append(
            box(
              "intro",
              el("strong", "warn", "Dependencies and impact unknown"),
              el("p", "", focus.failed || "Scan stopped before this design was read."),
              el("p", "muted", state.remaining ? "Resume to read the remaining designs. Rescan refreshes all designs and deployments." : "Coverage is incomplete. Rescan to refresh the catalog and runtime status."),
              next
            )
          );
          return;
        }
        if (ambiguous && mode !== "Review" && !(mode === "Resources" && entire)) {
          body.append(el("p", "warn", "Multiple collections share this ID. Usage and impact are unknown. Check Review across all packages."));
          return;
        }
        if (mode === "Map") {
          centerMap = drawMap(body, scope, focus, choose, () => switchMode("List"));
        } else if (mode === "Impact") {
          const downstream = impactDirection.value === "down";
          if (!state.runtime && impactFilter.value === "started") {
            body.append(el("p", "warn", "Deployment status unavailable. Choose another filter to see design links."));
            return;
          }
          if (!impact.has(downstream)) impact.set(downstream, impactRoutes(focus, downstream));
          renderImpact(body, impact.get(downstream), focus, impactFilter.value, term, choose, state.incomplete, downstream, restore?.resultRows);
        } else if (mode === "List") {
          showLinks(linkRows(scope, { term, cross: crossOnly.checked, cycle: cycleOnly.checked ? focus.cycle : undefined }), restore?.linkPage);
        } else if (mode === "Resources") {
          const rows = [...(entire ? graph.resources.values() : focus.resources)].filter((r) => !term || r.kind.toLowerCase().includes(term) || r.value.toLowerCase().includes(term) || r.scope.toLowerCase().includes(term));
          const collection = !entire && focus.type === "ScriptCollection";
          if (collection && state.incomplete) body.append(el("p", "warn", "Coverage is incomplete. Unread designs may also use this collection."));
          const empty = state.incomplete ? "No matching resources in the designs read. Coverage is incomplete." : term ? "No matching resources. Change the search." : collection ? "No direct references found in the designs read. Dynamic references are excluded." : "No static resources here. Review dynamic or missing targets.";
          pager(body, rows, (r) => resourceItem(r, choose, restore), empty, 60, restore?.resultRows);
        } else {
          const rows = errorsOnly.checked ? errors : entire ? graph.review : focus.issues;
          const matched = term ? rows.filter((r) => [r.node?.search, r.kind, r.value, r.problem].join(" ").toLowerCase().includes(term)) : rows;
          body.append(errorsOnly.checked ? guidance : el("p", "muted", "Only exact, supported addresses are linked. Unmatched endpoints may belong to other packages or unreadable designs."));
          if (term && rows.length && !matched.length) {
            const hidden = quantity(rows.length, errorsOnly.checked ? "read error" : "review item");
            const clear = button("Clear result search", () => {
              sub.value = "";
              render();
              sub.focus();
            }, "name");
            body.append(box("toolbar", el("span", "muted", hidden + " outside this search."), clear));
            return;
          }
          pager(
            body,
            matched,
            (r) => {
              const item = box("item", box("relation", tag(r.kind), el("strong", "", r.problem)));
              if (r.node) item.append(nodeButton(r.node, choose));
              if (r.role || r.value) item.append(el("div", "muted", [r.role, r.value, r.resource?.scope].filter(Boolean).join(" · ")));
              if (r.kind === "Read error" && r.node) {
                if (r.node.checkListing && !state.stop) item.append(listingCheck(r.node));
                const action = retryDesign(r.node, true);
                if (action) item.firstChild.append(action);
              }
              if (r.resource) {
                const detail = el("details", "disclosure");
                detail.append(el("summary", "", "Inspect resource users"));
                detail.ontoggle = () => {
                  if (detail.open && detail.childElementCount === 1) detail.append(resourceItem(r.resource, choose));
                };
                item.append(detail);
              }
              return item;
            },
            "No review items in this selection.",
            60,
            restore?.resultRows
          );
        }
      }
      if (view) {
        if (query) view.query = query;
        choose(focus, view);
      } else {
        find.value = query;
        showCatalog();
        choose(focus);
      }
      find.focus({ preventScroll: true });
    }
  }
  const plugin = {
    metadataVersion: "1.0.0",
    id: "iflowDependencyViewer",
    name: "iFlow Dependency Viewer",
    version: "0.4.13",
    author: "Zefeng Yuan",
    email: "1669590624@qq.com",
    website: "https://github.com/yzf121",
    description: "Trace callers and destinations across packages through ProcessDirect, JMS and Script Collections. Scan reads accessible designs and deployment status on this tenant. Results stay in memory.",
    settings: {},
    toolbarButton: { globalToolbar: true, title: "iFlow Dependency Viewer", icon: { type: "text", text: "⇄" }, onClick: open },
  };
  pluginList.push(plugin);
})();
