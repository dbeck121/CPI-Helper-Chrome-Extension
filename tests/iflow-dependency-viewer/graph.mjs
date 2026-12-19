// Exercise the production parser and graph in isolation without adding a runtime test API.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { fixture, port, artifacts } from "./fixtures.mjs";
const source = readFileSync("plugins/iflowDependencyViewer.js", "utf8");
const api = {};
const harness = { api, AbortController, TextDecoder, Blob, setTimeout, clearTimeout };
runInNewContext(source.replace("pluginList.push(plugin);", "Object.assign(api,{readDesign,indexDesigns,neighborhood,endpoint,get,impactRoutes,routeEdges,linkRows,cyclePath,compareListing});"), harness);
const signal = new AbortController().signal;
harness.fetch = async () => new Response("{}", { headers: { "Content-Length": String(25 * 1024 * 1024) } });
await assert.rejects(api.get("/test", signal), /oversized/);
harness.fetch = async () => new Response(new Uint8Array([0xff, 0xc0]));
await assert.rejects(api.get("/test", signal), /Invalid JSON/);
harness.fetch = async () => new Response(new Uint8Array(24 * 1024 * 1024 + 1));
await assert.rejects(api.get("/test", signal), /exceeds 24 MiB/);
for (const status of [401, 429]) {
  harness.fetch = async () => ({ ok: false, status, body: { cancel: async () => { throw Error("stream closed"); } } });
  await assert.rejects(api.get("/test", signal), { status });
}
harness.fetch = (_, options) => new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(Error("abort"))));
harness.setTimeout = (fn, delay) => {
  assert.equal(delay, 30000);
  return setTimeout(fn, 1);
};
await assert.rejects(api.get("/test", signal), /timed out/);
const { readDesign, indexDesigns, neighborhood, endpoint } = api;
const { impactRoutes, routeEdges, linkRows, cyclePath } = api;
const node = (id, type = "IFlow") => ({ name: id, id, type, version: "1.2.0", pkg: "pkg" });
function index(flows, collections = []) {
  return indexDesigns({ flows, collections, failures: [] });
}
const flows = artifacts
  .flat()
  .filter((a) => a.type === "IFlow")
  .map((a) => {
    const n = node(a.tooltip);
    n.design = readDesign(fixture(n.id), n);
    return n;
  });
const record = artifacts[0][0];
const original = { id: record.tooltip, artifact: record.id, entity: record.entityID, version: record.semanticVersion };
assert.match(api.compareListing([record, record], original), /Multiple/);
assert.match(api.compareListing([record], { ...original, version: "Draft" }), /could not be verified/);
assert.match(api.compareListing([record], { ...original, version: "0.1" }), /version changed/);
assert.match(api.compareListing([{ ...record, id: "" }], original), /Incomplete/);
assert.throws(() => api.compareListing([null], original), /Invalid artifact list/);
const bundle = () => node("SharedLib", "ScriptCollection");
const { linkCount, review } = index(flows, [bundle()]);
const get = (id) => flows.find((n) => n.id === id);
assert.equal(linkCount, 6);
assert.equal(get("Orders").cycle.length, 3);
assert.equal(get("Orders").staticCycle, undefined);
assert.deepEqual(
  Array.from(cyclePath(get("Orders")), (e) => e.resource.kind),
  ["ProcessDirect", "JMS", "ProcessDirect"]
);
assert.equal(cyclePath(get("Entry")).length, 0);
assert.equal(get("Entry").cycle, undefined);
assert.equal(get("Review").outgoing.length, 0);
assert.equal(linkRows(neighborhood(get("Orders"), "both", Infinity, ""), { cycle: get("Orders").cycle }).length, 3);
assert.equal(neighborhood(get("Orders"), "down", Infinity, "").levels.has(get("Entry")), false);
assert.equal(neighborhood(get("Orders"), "up", Infinity, "").levels.size, 4);
assert.equal(neighborhood(get("Orders"), "both", Infinity, "ProcessDirect").linkCount, 3);
assert.equal(
  review.some((r) => r.value === "HIDDEN"),
  false
);
assert.equal(get("Remote").incoming.length, 0);
assert.equal(index([], []).linkCount, 0);
const design = (id, channels) => {
  const n = node(id),
    m = fixture("Other");
  m.iFlowModelTO.propertyViewModel.manifestContent["Bundle-SymbolicName"] = id;
  m.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = channels;
  n.design = readDesign(m, n);
  return n;
};
const loop = design("loop", [port("/self"), port("/self", false)]);
assert.equal(index([loop]).linkCount, 1);
assert.equal(loop.cycle.length, 1);
assert(linkRows(neighborhood(loop, "both", 1, "")).page(0, 1)[0].cycle);
assert.equal(impactRoutes(loop).length, 0);
assert.equal(loop.staticCycle.length, 1);
assert.equal(cyclePath(loop)[0].to, loop);

// One queue joins two disjoint static cycles and a queue-only caller.
// The shortest path overall is a JMS self-link, but a static witness wins.
const mixed = ["a", "b", "c", "d", "e"].map((id, i) => design(id, [port("common", true, true), port("common", false, true), port("/" + id, false), port("/" + ["b", "a", "d", "c", "a"][i])]));
index(mixed);
for (const [i, n] of mixed.entries()) {
  assert.equal(n.cycle.length, 5);
  assert.equal(n.staticCycle?.length, i < 4 ? 2 : undefined);
  const path = cyclePath(n);
  assert.equal(path.length, i < 4 ? 2 : 1);
  assert.equal(path[0].from, n);
  assert.equal(path.at(-1).to, n);
  assert.equal(
    path.some((e) => e.resource.kind === "JMS"),
    i === 4
  );
  if (i < 4) assert.equal(path[0].to, mixed[i ^ 1]);
}
// A partial retry rebuilds existing nodes and must remove stale static marks.
mixed[0].design = design("a", [port("common", true, true), port("common", false, true)]).design;
index(mixed);
assert.equal(mixed[1].staticCycle, undefined);
assert.equal(cyclePath(mixed[1])[0].resource.kind, "JMS");
const target = design("target", [port("async", false, true), port("/target", false)]);
const middle = design("middle", [port("/via", false), port("/target")]);
const sourceFlow = design("source", [port("async", true, true), port("/via")]);
const fan = design("fan", [port("async", true, true)]);
index([target, middle, sourceFlow, fan]);
const impact = impactRoutes(target);
assert.equal(impact.length, 3);
const strongest = impact.find((r) => r.node === sourceFlow);
assert.equal(strongest.hops, 2);
assert.equal(strongest.possible, false);
assert.equal(strongest.next.node, middle);
assert.equal(strongest.next.next.node, target);
assert(impact.find((r) => r.node === fan).possible);
const via = impactRoutes(sourceFlow, true).find((r) => r.node === target);
assert.equal(via.possible, false);
assert.deepEqual(
  Array.from(routeEdges(via), (edge) => edge.from),
  [sourceFlow, middle]
);
assert.deepEqual(
  Array.from(routeEdges(strongest), (edge) => edge.to),
  [middle, target]
);
assert(impactRoutes(fan, true).every((r) => r.possible));
assert.deepEqual(
  Array.from(impactRoutes(get("Orders"), true), (r) => r.node.id),
  ["Billing", "Ledger"]
);
const hidden = fixture("Billing");
hidden.iFlowModelTO.listOfExternalizedPropertiesModel.push({ propertyObj: { key: "ordinary", dataType: "Password", value: "SharedLib" }, listOfReferences: [] });
assert(!readDesign(hidden, node("Billing")).ports.some((p) => p.value === "SharedLib"));
const scriptUser = node("Orders");
scriptUser.design = readDesign(fixture("Orders"), scriptUser);
assert.equal(index([scriptUser], [bundle(), bundle()]).linkCount, 0);
assert(scriptUser.issues.some((r) => r.problem === "Ambiguous target"));
const q = index([design("a", [port("Q", true, true)]), design("b", [port("Q", false, true)]), design("c", [port("Q", false, true)])]);
assert.equal(q.linkCount, 2);
for (const raw of ["", false, null, ".", "..", "/a?b", "/a#b", "{{token}}", "{{nested}}", "{{x}}".repeat(50), "a".repeat(1025), "{{default}}"]) {
  const params = new Map([
    ["token", { value: "tokenVal" }],
    ["nested", { value: "{{x}}" }],
    ["x", { value: "x" }],
    ["default", { defaultValue: "old" }],
  ]);
  assert(endpoint(raw, params).problem, raw);
}
for (const fault of ["params", "identity", "version", "adapter", "direction", "scope", "duplicate", "step"]) {
  const m = fixture("Orders"),
    v = m.iFlowModelTO.propertyViewModel;
  if (fault === "params") delete m.iFlowModelTO.listOfExternalizedPropertiesModel;
  if (fault === "identity") v.manifestContent["Bundle-SymbolicName"] = "other";
  if (fault === "version") v.manifestContent["Bundle-Version"] = "1.2.3";
  if (fault === "adapter") delete v.listOfDefaultChannelModel[0].adapterType;
  if (fault === "direction") v.listOfDefaultChannelModel[0].direction.value = "invalid";
  if (fault === "scope") delete m.runtimeLocationId;
  if (fault === "duplicate") m.iFlowModelTO.listOfExternalizedPropertiesModel.push(m.iFlowModelTO.listOfExternalizedPropertiesModel[0]);
  if (fault === "step") v.listOfDefaultFlowElementModel.push(null);
  if (["params", "identity", "version"].includes(fault)) assert.throws(() => readDesign(m, node("Orders")));
  else assert(readDesign(m, node("Orders")).problems.length > 0, fault);
}

// A resolved alias can have the same value as a protected field.
const alias = fixture("Other");
alias.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = [port("{{ordinary}}")];
alias.iFlowModelTO.listOfExternalizedPropertiesModel.push({ propertyObj: { key: "ordinary", value: "HIDDEN" } });
assert.equal(readDesign(alias, node("Other")).ports.length, 0);
alias.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = [port("/prefix/{{ordinary}}"), port("MASKED"), port("/prefix/{{plain}}")];
alias.iFlowModelTO.listOfExternalizedPropertiesModel.push({ propertyObj: { key: "protected", dataType: "Password", defaultValue: "MASKED" } }, { propertyObj: { key: "plain", value: "MASKED" } });
const protectedDesign = readDesign(alias, node("Other"));
assert.equal(protectedDesign.ports.length, 0);
assert.doesNotMatch(JSON.stringify(protectedDesign), /MASKED|HIDDEN/);

for (const prop of [{ dataType: "Password" }, { key: "db_pwd" }, { key: "dbPwd" }]) {
  const redacted = fixture("Other");
  redacted.iFlowModelTO.propertyViewModel.listOfDefaultChannelModel = [port("PROTECTED"), port("DEFAULT_PROTECTED")];
  redacted.iFlowModelTO.listOfExternalizedPropertiesModel.push({ propertyObj: { ...prop, value: "PROTECTED", defaultValue: "DEFAULT_PROTECTED" } });
  const model = readDesign(redacted, node("Other"));
  assert.equal(model.ports.length, 0, JSON.stringify(prop));
  assert.doesNotMatch(JSON.stringify(model), /PROTECTED/);
}

// Compare compressed views with a small independently expanded adjacency matrix.
// Include one-way shared resources, repeated ports, self-links and overlapping cycles.
const mesh = Array.from({ length: 18 }, (_, i) => {
  const channels = [];
  for (let k = 0; k < 6; k++) {
    if ((i + 2 * k) % 7 < 2) channels.push(port("Q" + k, true, true), port("Q" + k, true, true));
    if ((i + 3 * k) % 11 < 3) channels.push(port("Q" + k, false, true));
  }
  return { ...design("id" + i, channels), pkg: "P" + (i % 3) };
});
const pairs = [];
for (const from of mesh)
  for (const to of mesh)
    for (let k = 0; k < 6; k++) {
      if ((mesh.indexOf(from) + 2 * k) % 7 < 2 && (mesh.indexOf(to) + 3 * k) % 11 < 3) pairs.push({ from, to, key: "Q" + k });
    }
assert.equal(index(mesh).linkCount, pairs.length);
function walk(start, reverse, limit) {
  const found = new Set([start]),
    links = new Set();
  for (let i = 0; i < limit; i++) {
    const current = new Set(found);
    for (const e of pairs)
      if (current.has(reverse ? e.to : e.from)) {
        links.add(e);
        found.add(reverse ? e.from : e.to);
      }
    if (found.size === current.size) break;
  }
  return { found, links };
}
for (const n of mesh) {
  const up = walk(n, true, Infinity).found;
  up.delete(n);
  assert.deepEqual(new Set(impactRoutes(n).map((r) => r.node)), up);
  const down = walk(n, false, Infinity).found;
  down.delete(n);
  const targets = impactRoutes(n, true);
  assert.deepEqual(new Set(targets.map((r) => r.node)), down);
  assert.equal(targets.length, down.size);
  for (const route of targets) {
    let from = n;
    for (const edge of routeEdges(route)) {
      assert.equal(edge.from, from);
      assert(pairs.some((pair) => pair.from === from && pair.to === edge.to && pair.key === edge.resource.value));
      from = edge.to;
    }
    assert.equal(from, route.node);
  }
  assert.equal(n.inCount, pairs.filter((e) => e.to === n).length);
  assert.equal(n.outCount, pairs.filter((e) => e.from === n).length);
  const component = [...up].filter((m) => walk(n, false, Infinity).found.has(m));
  if (component.length || pairs.some((e) => e.to === n && e.from === n)) component.push(n);
  assert.deepEqual(new Set(n.cycle), new Set(component));
  const loopPath = cyclePath(n);
  assert.equal(!!loopPath.length, !!n.cycle);
  if (loopPath.length) {
    assert.equal(loopPath[0].from, n);
    assert.equal(loopPath.at(-1).to, n);
    const distance = pairs
      .filter((e) => e.to === n)
      .map((e) => {
        let hops = 0;
        while (hops < mesh.length && !walk(n, false, hops).found.has(e.from)) hops++;
        return hops + 1;
      });
    assert.equal(loopPath.length, Math.min(...distance));
  }
  for (const dir of ["up", "down", "both"])
    for (const depth of [1, 2, Infinity]) {
      const expected = new Set([...(dir === "down" ? [] : walk(n, true, depth).links), ...(dir === "up" ? [] : walk(n, false, depth).links)]);
      const scope = neighborhood(n, dir, depth, "JMS");
      assert.equal(scope.linkCount, expected.size);
      for (const cross of [false, true])
        for (const term of ["", "id1", "q2", "p0", "none"]) {
          const filter = linkRows(scope, { cross, term });
          const actual = [];
          for (let offset = 0; offset < filter.length; offset += 7) for (const e of filter.page(offset, 7)) actual.push(e.from.id + "/" + e.to.id + "/" + e.resource.value);
          const wanted = [...expected].filter((e) => (!cross || e.from.pkg !== e.to.pkg) && [e.from.search, e.to.search, e.key.toLowerCase()].some((v) => v.includes(term))).map((e) => e.from.id + "/" + e.to.id + "/" + e.key);
          assert.equal(filter.length, wanted.length);
          assert.deepEqual(actual.sort(), wanted.sort());
        }
    }
}

const dense = Array.from({ length: 1000 }, (_, i) => ({ ...design("flow" + i, [port("Queue", true, true), port("Queue", false, true)]), pkg: "pkg" + (i % 2) }));
const denseStart = performance.now();
const huge = index(dense);
const full = neighborhood(dense[0], "both", Infinity, "");
const affected = impactRoutes(dense[0]);
const filtered = linkRows(full, { cycle: dense[0].cycle, cross: true });
const lastPage = filtered.page(499980, 60);
const elapsed = performance.now() - denseStart;
assert.equal(huge.linkCount, 1000000);
assert.equal(full.linkCount, 1000000);
assert.equal(full.groups.length, 1);
assert.equal(huge.review.length, 0);
assert.equal(dense[0].cycle.length, 1000);
assert.equal(affected.length, 999);
assert.equal(impactRoutes(dense[0], true).length, 999);
assert(affected.every((r) => r.possible && r.hops === 1));
assert(dense.every((n) => n.cross && n.inCount === 1000 && n.outCount === 1000));
assert.equal(filtered.length, 500000);
assert.equal(lastPage.length, 20);
assert.equal(lastPage.at(-1).from.id, "flow999");
assert.equal(lastPage.at(-1).to.id, "flow998");
assert.equal(linkRows(full, { term: "flow999" }).length, 1999);
assert.equal(linkRows(full, { term: "cycle" }).length, 1000000);
assert.equal(linkRows(full, { visible: new Set(dense.slice(0, 5)) }).length, 25);
assert.equal(neighborhood(dense[0], "both", 1, "").linkCount, 1999);
console.log("1M JMS pairs, index + cycles + walk + impact + cross-package last page", elapsed.toFixed(1), "ms");
const count = 12000;
const chain = Array.from({ length: count }, (_, i) => design("node" + i, [port("/" + i, false), port("/" + ((i + 1) % count))]));
const start = performance.now();
const graph = index(chain);
const indexed = performance.now();
const scope = neighborhood(chain[0], "both", Infinity, "");
const end = performance.now();
assert.equal(graph.linkCount, count);
assert.equal(chain[0].cycle.length, count);
assert.equal(chain[0].staticCycle.length, count);

assert.equal(scope.levels.size, count);
assert.equal(scope.linkCount, count);
assert.equal(linkRows(scope).length, count);
assert.equal(linkRows(scope, { cycle: chain[0].cycle }).length, count);
assert.equal(linkRows(scope, { cross: true }).length, 0);
assert.equal(linkRows(scope, { term: "node11999" }).length, 2);
assert.equal(linkRows(scope, { visible: new Set(chain.slice(0, 60)) }).length, 59);
assert.equal(neighborhood(chain[0], "up", Infinity, "").linkCount, count);
assert.equal(chain[0].incoming[0].incoming.length, 1);
assert.equal(chain[0].outgoing[0].outgoing.length, 1);
const impactStart = performance.now();
const upstream = impactRoutes(chain[0]);
const impactMs = performance.now() - impactStart;
const pathStart = performance.now();
const longPath = cyclePath(chain[0]);
console.log("Shortest static cycle on 12000-node ring", (performance.now() - pathStart).toFixed(1), "ms");
assert.equal(longPath.length, count);
assert(longPath.every((e, i) => e.from === chain[i] && e.to === chain[(i + 1) % count]));
const downstream = impactRoutes(chain[0], true);
assert.equal(downstream.length, count - 1);
assert.equal(downstream.at(-1).hops, count - 1);
assert(Array.from(routeEdges(downstream.at(-1))).every((edge, i) => edge.from === chain[i] && edge.to === chain[i + 1]));
assert.equal(upstream.length, count - 1);
assert.equal(upstream.at(-1).hops, count - 1);
console.log("Impact report on 12000-node ring", impactMs.toFixed(1), "ms");
console.log("Parser, matching, traversal and fan-out checks passed.", count, "node ring, index + cycles", (indexed - start).toFixed(1), "ms, walk", (end - indexed).toFixed(1), "ms");
