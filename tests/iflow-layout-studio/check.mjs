import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { fixture, variedGraphs, multiPool, routingCases } from "./model.mjs";
import { checkPluginSource, createResults } from "../../.github/scripts/pr-check.mjs";
const file = "plugins/iflowLayoutStudio.js",
  inject = "plugins/iflowLayoutStudio-inject.js";
const source = readFileSync(file, "utf8"),
  bridge = readFileSync(inject, "utf8"),
  manifest = JSON.parse(readFileSync("manifest.json"));
for (const path of [file, inject]) execFileSync(process.execPath, ["--check", path]);
assert.ok(manifest.content_scripts.some((e) => e.js?.includes("/" + file) && e.css?.includes("/plugins/iflowLayoutStudio.css")));
assert.ok(manifest.web_accessible_resources.some((e) => e.resources.includes(inject)));
assert.doesNotMatch(bridge + source, /\bfetch\(|XMLHttpRequest|localStorage|\.clipboard|\.paste\(|\.innerHTML|\.saveFile\(/);
assert.match(bridge, /cpi-helper\.iflow-layout-plan\/1/);
const checks = createResults();
checkPluginSource(file, source, checks);
assert.deepEqual(checks.items, []);
const context = { location: { href: "https://example.test/integrationflows/fixture" }, pluginList: [] };
context.window = context;
const saveButton = { title: "保存", getClientRects: () => [{}], getAttribute: () => null, closest: (selector) => selector.includes("header") };
context.document = { querySelectorAll: () => [saveButton] };
runInNewContext(source, context);
assert.equal(context.pluginList[0].id, "iflowLayoutStudio");
assert.equal(context.pluginList[0].version, "0.4.20");
// Simulate a slow first write, quota failure and reopening during the last write.
const prefs = { pluginList: [], navigator: { language: "en" } };
runInNewContext(source.replace("pluginList.push(plugin);", "Object.assign(globalThis, {remember,readPreferences});"), prefs);
const note = {}, order = [];
let saved, resume;
prefs.chrome = { storage: { local: {
  get: async (key) => ({ [key]: saved }),
  set: async (changes) => {
    const value = Object.values(changes)[0];
    order.push(value.mode);
    if (value.mode === "horizontal") throw Error("quota");
    if (value.mode === "vertical") await new Promise((resolve) => { resume = resolve; });
    saved = value;
  },
} } };
prefs.remember({ mode: "horizontal" }, note, "ok");
await prefs.readPreferences();
assert.match(note.textContent, /not saved/);
prefs.remember({ mode: "vertical" }, note, "ok");
prefs.remember({ mode: "layered" }, note, "ok");
const reopening = prefs.readPreferences();
await new Promise(setImmediate);
assert.deepEqual(order, ["horizontal", "vertical"]);
resume();
assert.equal((await reopening).mode, "layered");
assert.equal(note.textContent, "ok");
console.log("PASS preferences failure, rapid writes and immediate reopen");
// Active plugin heartbeat can precede creation of the core toolbar.
let builds = 0, release;
context.getFloatingToolbar = () => null;
context.document.getElementById = () => { builds++; return null; };
context.chrome = { runtime: { id: "fixture" } };
context.floatingToolbarBuild = new Promise((resolve) => { release = resolve; });
const beat = () => context.pluginList[0].heartbeat({ currentArtifactType: "IFlow" });
beat();
beat();
release();
await context.floatingToolbarBuild;
assert.equal(builds, 3);
context.floatingToolbarBuild = Promise.resolve();
beat();
const designUrl = context.location.href;
context.location.href = "other";
await context.floatingToolbarBuild;
assert.equal(builds, 4);
context.location.href = designUrl;
console.log("PASS asynchronous toolbar build deduplication and navigation guard");
runInNewContext("(" + fixture.toString() + ")()", context);
runInNewContext(bridge.slice(0, bridge.indexOf("const historyKey")) + "Object.assign(window,{plan,commit,capture,settings});})();", context);
const { capture, commit, plan, settings, model: e, snapshot } = context;
const baseline = snapshot(),
  base = capture(e);
const modes = new Set();
for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
  const p = plan(base.graph, { mode });
  assert.equal(p.cycles, 1);
  assert.equal(p.crossings, 0, mode);
  assert.deepEqual(plan(base.graph, { mode }), p);
  modes.add(JSON.stringify([...p.boxes]));
  checkGeometry(base, p, mode);
  const after = commit(e, base, p);
  assert.notEqual(snapshot(), baseline);
  assert.equal(after.business, base.business);
  commit(e, after, base.geometry);
  assert.equal(snapshot(), baseline);
}
assert.equal(modes.size, 4);
// A gateway can bypass an entire branch and rejoin at its end event.
// Keep that connector out of the title strip and the caption below the gateway.
const bypass = {
  nodes: ["Participant", "StartEvent", "ExclusiveGateway", "CallActivity", "CallActivity", "EndEvent", "SubProcess"].map((type, index) => {
    const size = type.endsWith("Event") ? 32 : type.endsWith("Gateway") ? 40 : 0;
    return { id: index, index, type, group: !index, parent: index ? 0 : null, x: index * 150, y: index === 6 ? 250 : 0,
      width: size || (index === 6 ? 400 : 100), height: size || (index === 6 ? 140 : 60) };
  }),
  edges: [[1,2],[2,3],[3,4],[4,5],[2,5]].map(([from,to], id) => ({ id, from, to })),
};
for (const mode of ["layered", "vertical"]) {
  const result = plan(bypass, { mode, padding: 28, gapX: 40, gapY: 36 });
  checkGeometry({ graph: bypass }, result, mode);
  assert.equal(result.crossings, 0);
  assert(result.paths.get(4).every(([, y]) => y >= result.boxes.get(0).y + 32));
  if (mode === "vertical") assert.equal(result.paths.get(4)[0][1], result.boxes.get(2).y + 20);
}
console.log("PASS gateway bypass avoids the title and leaves beside the caption");
const fork = {
  nodes: [0, 240, 120].map((pos, index) => ({ id: index, index, parent: null, x: pos, y: pos, width: 80, height: 50 })),
  edges: [1, 2].map((to) => ({ id: to + 2, from: 0, to })),
};
for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
  const result = plan(fork, { mode });
  const axis = mode === "vertical" ? "x" : "y";
  assert(result.boxes.get(2)[axis] < result.boxes.get(1)[axis]);
  checkGeometry({ graph: fork }, result, mode);
}
console.log("PASS visual branch order independent of SAP collection order");
const p = plan(base.graph, {});
context.failNext = "Merge";
assert.throws(() => commit(e, base, p), /restored/);
assert.equal(snapshot(), baseline);
context.config = "another edit";
assert.throws(() => commit(e, base, p), /changed/);
context.config = "private-fixture";
context.location.href = "elsewhere";
assert.throws(() => commit(e, base, p), /changed|iFlow design/);
context.location.href = "https://example.test/integrationflows/fixture";
e.isReadOnly = true;
assert.throws(() => commit(e, base, p), /changed/);
e.isReadOnly = false;
e.resource.isTransactionOpened = true;
assert.throws(() => commit(e, base, p), /busy/);
e.resource.isTransactionOpened = false;
assert.throws(() => plan({ ...base.graph, edges: [{ from: "missing", to: "Start" }] }), /Unresolved/);
assert.equal(settings({ gapY: Infinity }).gapY, 64);
assert.equal(settings({ gapX: -2 }).gapX, 40);
assert.equal(settings({ mode: "constructor" }).mode, "horizontal");
saveButton.disabled = true;
assert.throws(() => commit(e, base, p), /SAP Save/);
saveButton.disabled = false;
const start = base.refs.get("Start");
for (const [field, bad] of [
  ["x", NaN],
  ["height", 0],
  ["moveTo", true],
  ["isBoundarySymbol", true],
  ["isHidden", true],
  ["objectId", "Route"],
]) {
  const old = start[field];
  start[field] = bad;
  assert.throws(() => capture(e));
  start[field] = old;
}
const es = context.sap.galilei.ui.editor.DiagramEditor.diagramEditors;
es.push(e);
assert.throws(() => capture(e), /one iFlow/);
es.pop();
const link = base.refs.get("input"),
  endpoint = link.targetSymbol;
link.targetSymbol = { objectId: endpoint.objectId };
assert.throws(() => capture(e), /outside/);
link.targetSymbol = endpoint;
link.isHidden = true;
assert.throws(() => capture(e), /Hidden/);
delete link.isHidden;
const originalRead = link.points.toArray,
  shared = originalRead.call(link.points);
for (const bad of [[[1, 2], [3, ,]], [[1, 2], , [3, 4]], [[1, 2], [3, 4, 5]]]) {
  link.points.toArray = () => bad;
  assert.throws(() => capture(e), /route/);
}
link.points.toArray = () => shared;
const detached = capture(e),
  oldX = shared[0][0];
shared[0][0]++;
assert.equal(detached.geometry.paths.get("input")[0][0], oldX);
assert.throws(() => commit(e, detached, p), /changed/);
link.points.toArray = originalRead;
assert.equal(snapshot(), baseline);
const self = plan({ nodes: [{ id: "one", parent: null, width: 80, height: 42, index: 0 }], edges: [{ id: "loop", from: "one", to: "one" }] }, {});
assert.equal(self.cycles, 1);
assert.equal(self.crossings, 0);
const parallel = {
  nodes: ["A", "B"].map((id, index) => ({ id, index, parent: null, type: "CallActivity", width: 100, height: 60 })),
  edges: Array.from({ length: 3 }, (_, id) => ({ id, from: "A", to: "B" })),
};
for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
  const layout = plan(parallel, { mode });
  checkGeometry({ graph: parallel }, layout, mode);
  assert.equal(new Set([...layout.paths.values()].map((path) => JSON.stringify(path))).size, 3);
  const tight = plan(parallel, { mode, gapX: 40, gapY: 36 });
  checkGeometry({ graph: parallel }, tight, mode);
  const axis = mode === "vertical" ? 1 : 0;
  for (const path of tight.paths.values()) assert.ok(path.every((p, i) => !i || path[i - 1][axis] <= p[axis]));
}
const writer = context.sap.galilei.model.JSONWriter.prototype;
const serialize = writer.save;
// The native Save may return the same diagnostics in reverse order.
let messages = ["B", "A", "A"], severityStatus = 1, recordType = "sap.bpm.modelling.MessageFlow";
writer.save = function (...args) {
  const doc = JSON.parse(serialize.apply(this, args));
  doc.contents.diagnostic = { classDefinition: recordType, state: { validationMessages: messages, severityStatus } };
  return JSON.stringify(doc);
};
const originalWithDiagnostics = capture(e);
const savedWithDiagnostics = commit(e, originalWithDiagnostics, p);
for (messages of [["A", "B"], ["A", "B", "C"], ["A", "A", 1]]) {
  assert.throws(() => commit(e, savedWithDiagnostics, base.geometry), /changed/);
}
messages = ["A", "A", "B"];
severityStatus = 2;
assert.throws(() => commit(e, savedWithDiagnostics, base.geometry), /changed/);
severityStatus = 1;
recordType = "sap.bpm.modelling.SequenceFlow";
const otherType = capture(e);
messages = ["B", "A", "A"];
assert.throws(() => commit(e, otherType, base.geometry), /changed/);
recordType = "sap.bpm.modelling.MessageFlow";
messages = ["A", "A", "B"];
commit(e, savedWithDiagnostics, originalWithDiagnostics.geometry);
writer.save = serialize;
assert.equal(snapshot(), baseline);
console.log("PASS SAP Save diagnostic order, multiplicity, type, severity and message changes");
writer.save = () => baseline;
link.targetSymbol = base.refs.get("Route");
assert.throws(() => commit(e, base, p), /changed/);
link.targetSymbol = endpoint;
writer.save = serialize;
assert.equal(snapshot(), baseline);
console.log("PASS parallel rectangular ports in four modes and endpoint changes omitted by the serializer");
// A sender and receiver on opposite sides of a process must not route
// through its title strip. Exercise real SAP event and participant sizes.
const ports = {
  nodes: [
    ...["sender", "pool", "receiver"].map((id) => ({ id, parent: null, type: "Participant", group: id === "pool", width: 100, height: 140 })),
    ...["StartEvent", "CallActivity", "EndEvent"].map((type) => ({ id: type, type, parent: "pool", width: type.endsWith("Event") ? 32 : 100, height: type.endsWith("Event") ? 32 : 60 })),
  ].map((n, index) => ({ ...n, index })),
  edges: ["sender", "StartEvent", "CallActivity", "EndEvent"].map((from, id) => ({ id, from, to: ["StartEvent", "CallActivity", "EndEvent", "receiver"][id] })),
};
for (const mode of ["horizontal", "vertical", "layered", "compact"]) {
  for (const prefs of [{}, { gapX: 40, padding: 28, nodeWidth: 64 }, { gapX: 300, padding: 120, nodeWidth: 240 }]) {
    const p = plan(ports, { mode, ...prefs });
    checkGeometry({ graph: ports }, p, mode);
    const pool = p.boxes.get("pool");
    for (const id of [0, 3]) {
      const path = p.paths.get(id);
      assert.equal(path.length, 2);
      const [[x, y], [u, v]] = path;
      assert(y === v && y >= pool.y + 36 && x < u);
      const mid = (x + u) / 2;
      assert(id ? mid >= pool.x + pool.width + 48 : mid <= pool.x - 48);
    }
    if (mode === "vertical") assert(p.boxes.get("StartEvent").y < p.boxes.get("EndEvent").y);
  }
}
console.log("PASS side connections avoid process headings and reserve caption space in all four modes");
const multiple = {
  nodes: [...ports.nodes, { ...ports.nodes[0], id: "sender2", index: 6 }, { ...ports.nodes[3], id: "start2", index: 7 }],
  edges: [...ports.edges, { id: 4, from: "sender2", to: "start2" }, { id: 5, from: "start2", to: "CallActivity" }],
};
for (const mode of ["vertical", "horizontal", "compact", "layered"]) {
  const p = plan(multiple, { mode });
  checkGeometry({ graph: multiple }, p, mode);
  for (const id of [0, 4]) {
    const pool = p.boxes.get("pool"), path = p.paths.get(id);
    assert(path.at(-1)[1] >= pool.y + 36);
    // Either enter directly or turn once above the event on the reserved strip.
    const inside = path.filter(([x]) => x >= pool.x);
    assert(inside.length === 1 || (mode === "vertical" && id === 4 && inside.length === 2 && inside[0][1] === pool.y + 44));
    assert(inside.every(([x, y]) => x === inside[0][0] && y >= pool.y + 36));
    assert(path.every(([, y]) => y <= pool.y + pool.height + 100));
  }
}
// Mirror a live diagram with two incoming adapters and an unused receiver.
for (const reverse of [true, false]) {
  for (const prefs of [{}, { gapX: 40, padding: 28 }, { gapX: 300, padding: 120 }]) {
    const graph = { nodes: multiple.nodes, edges: multiple.edges.filter((e) => e.id !== 3) };
    if (reverse) graph.edges.reverse();
    const p = plan(graph, { mode: "vertical", ...prefs });
    const near = p.paths.get(0), far = p.paths.get(4);
    assert(p.boxes.get("sender2").y < p.boxes.get("sender").y);
    assert(far.at(-2)[1] < near.at(-1)[1]);
    assert.equal(far.length, 4);
    assert(far[1][0] < near[1][0]);
    assert((far[1][0] + far[2][0]) / 2 + 48 <= p.boxes.get("pool").x);
    assert.equal(p.crossings, 0);
  }
}
console.log("PASS two inbound participants bend outside the process in four modes");
// Three live ProcessDirect labels previously occupied a single point.
for (const count of [3, 4, 8]) {
  const nodes = [...ports.nodes], edges = [...ports.edges];
  for (let i = 1; i < count; i++) {
    nodes.push({ ...nodes[0], index: nodes.length, id: 'p' + i, width: 90 + (i % 3) * 30 });
    nodes.push({ ...nodes[3], index: nodes.length, id: 's' + i });
    edges.push({ id: 'in' + i, from: 'p' + i, to: 's' + i }, { id: 'to' + i, from: 's' + i, to: 'CallActivity' });
  }
  for (const opts of [{}, { gapX: 40, gapY: 36, padding: 28 }, { gapX: 300, gapY: 240, padding: 120 }]) {
    const graph = { nodes, edges }, prefs = { mode: 'vertical', ...opts };
    const p = plan(graph, prefs), pool = p.boxes.get('pool');
    checkGeometry({ graph }, p, 'vertical');
    assert.equal(p.crossings, 0);
    assert.deepEqual(p.paths, plan({ nodes, edges: [...edges].reverse() }, prefs).paths);
    for (const mode of ['horizontal', 'compact', 'layered']) {
      const side = plan(graph, { mode, ...opts });
      checkGeometry({ graph }, side, mode);
      const elbows = [];
      for (const id of [0, ...Array.from({ length: count - 1 }, (_, i) => 'in' + (i + 1))]) {
        const route = side.paths.get(id);
        if (route.length === 2) continue;
        const [[, y], [x], [, end]] = route;
        assert(Math.abs(y - end) >= 20);
        for (const [lane, lo, hi] of elbows) {
          if (Math.min(y, end) <= hi && Math.max(y, end) >= lo) assert.notEqual(lane, x);
        }
        elbows.push([x, Math.min(y, end), Math.max(y, end)]);
      }
    }
    const tracks = new Set();
    for (let i = 1; i < count; i++) {
      const route = p.paths.get('in' + i);
      assert.equal(route.length, 4);
      const [a, b, c, d] = route;
      assert(a[0] === b[0] && b[1] === c[1] && c[0] === d[0]);
      assert(b[1] >= pool.y + 44 && b[1] + 20 <= d[1]);
      assert((b[0] + c[0]) / 2 + 48 <= pool.x);
      for (const [x, y] of tracks) assert(Math.abs(x - b[0]) >= 16 && Math.abs(y - b[1]) >= 28);
      tracks.add(b);
    }
  }
}
console.log('PASS 3, 4 and 8 incoming adapters, independent rails and captions');
// The SAP editor recalculates outer MessageFlows after a cold reload.
// Check raw persisted centers separately from the clipped preview geometry.
for (const count of [2, 3, 4, 8]) {
  const nodes = [...ports.nodes], edges = ports.edges.map((e) => ({ ...e, message: e.id === 0 || e.id === 3 }));
  for (let i = 1; i < count; i++) {
    nodes.push({ ...nodes[0], index: nodes.length, id: 'p' + i, height: 100 + 20 * (i % 4) });
    nodes.push({ ...nodes[3], index: nodes.length, id: 's' + i });
    edges.push({ id: 'in' + i, message: true, from: 'p' + i, to: 's' + i }, { id: 'to' + i, from: 's' + i, to: 'CallActivity' });
  }
  for (const mode of ['vertical', 'horizontal', 'compact', 'layered']) {
    for (const opts of [{}, { gapX: 40, gapY: 36, padding: 28 }, { gapX: 300, gapY: 240, padding: 120 }]) {
      const graph = { nodes, edges }, prefs = { mode, ...opts }, p = plan(graph, prefs);
      assert.equal(p.crossings, 0);
      const repeat = plan({ nodes: nodes.map((n) => ({ ...n, ...p.boxes.get(n.id) })), edges: [...edges].reverse() }, prefs);
      assert.deepEqual(p.boxes, repeat.boxes);
      assert.deepEqual(p.paths, repeat.paths);
      if (mode === 'vertical' && count <= 4) {
        const ports = edges.filter((e) => e.to === 'CallActivity').map(({ id }) => p.paths.get(id).at(-1)[0]);
        assert.equal(new Set(ports).size, count);
      }
      if (mode !== 'vertical') {
        // A three-inlet SAP export had two paths sharing 24 units of one rail.
        // Separate ports alone cannot guarantee distinguishable routes.
        const merges = edges.filter((e) => e.to === 'CallActivity').map((e) => p.paths.get(e.id));
        const lanes = [];
        for (const path of merges) {
          if (path.length === 2) continue;
          assert.equal(path.length, 4);
          const [[, y], [x], [endX, end]] = path;
          assert.equal(x, endX);
          const lo = Math.min(y, end), hi = Math.max(y, end);
          for (const other of lanes) {
            if (lo >= other.hi || hi <= other.lo) continue;
            assert(Math.abs(other.x - x) >= 4, 'Shared inbound track in ' + mode + ' with ' + count + ' starts');
            assert((x - other.x) * (y - other.y) * (end - y) < 0, 'Crossing inbound tracks');
          }
          lanes.push({ x, lo, hi, y });
        }
      }
      const paths = new Map(p.paths);
      for (const { id, from, to } of edges.filter((e) => e.message)) {
        const a = p.boxes.get(from), b = p.boxes.get(to), y = a.y + a.height / 2;
        assert.equal(y, b.y + b.height / 2, JSON.stringify({ mode, count, opts, id, a, b }));
        assert.deepEqual(Array.from(paths.get(id), (pt) => [...pt]), [[a.x + a.width / 2, y], [b.x + b.width / 2, y]]);
        paths.set(id, [[a.x + a.width, y], [b.x, y]]);
      }
      checkGeometry({ graph }, { ...p, paths }, mode);
    }
  }
}
console.log('PASS 48 aligned MessageFlow layouts, reload anchors, repeat and visible geometry');
const lab = {
  nodes: [
    { id: "loose", parent: null, width: 100, height: 140 },
    { id: "main", parent: null, width: 400, height: 180, group: true },
    ...Array.from({ length: 10 }, (_, i) => ({ id: "n" + i, parent: "main", width: i ? 100 : 36, height: i ? 60 : 36, type: i ? "Task" : "StartEvent" })),
    ...[1, 2].flatMap((i) => [
      { id: "local" + i, parent: null, width: 250, height: 120, group: true },
      { id: "child" + i, parent: "local" + i, width: 100, height: 60 },
    ]),
  ].map((n, index) => ({ ...n, index })),
  edges: Array.from({ length: 9 }, (_, i) => ({ id: "edge" + i, from: "n" + i, to: "n" + (i + 1) })),
};
for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
  const layout = plan(lab, { mode });
  checkGeometry({ graph: lab }, layout, mode);
  const main = layout.boxes.get("main");
  assert.equal(main.x, 40);
  assert.equal(main.y, 40);
  if (mode === "vertical") {
    assert(layout.boxes.get("loose").x > main.x + main.width);
    const startNode = layout.boxes.get("n0");
    const route = layout.paths.get("edge0");
    assert.equal(route[0][0], startNode.x + startNode.width);
    assert.equal(route[1][1], route[0][1]);
    assert(route.at(-1)[1] - route.at(-2)[1] >= 24);
  } else assert.equal(layout.boxes.get("local1").y, layout.boxes.get("local2").y);
}
console.log("PASS disconnected receiver, primary process, packed locals and vertical event label");
const draw = e.drawAllSymbols;
e.drawAllSymbols = () => {
  throw Error("redraw unavailable");
};
assert.throws(() => commit(e, base, p), /Do not save/);
e.drawAllSymbols = draw;
assert.throws(() => commit(e, base, p), /Do not save/);
assert.equal(snapshot(), baseline);
for (const count of [12, 36, 72]) {
  runInNewContext("(" + fixture.toString() + ")()", context);
  context.expandFixture(count);
  const model = context.model,
    initial = context.snapshot(),
    state = capture(model);
  for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
    for (const prefs of [{}, { gapX: 40, gapY: 36, padding: 28, nodeWidth: 64 }, { gapX: 300, gapY: 240, padding: 120, nodeWidth: 240 }]) {
      const layout = plan(state.graph, { mode, ...prefs });
      assert.equal(layout.crossings, 0);
      assert(layout.cycles >= 2);
      checkGeometry(state, layout, mode);
      const after = commit(model, state, layout);
      const repeat = plan(after.graph, { mode, ...prefs });
      assert.deepEqual(repeat.boxes, layout.boxes);
      assert.deepEqual(repeat.paths, layout.paths);
      assert.equal(after.business, state.business);
      commit(model, after, state.geometry);
      assert.equal(context.snapshot(), initial);
    }
  }
  console.log("PASS", state.graph.nodes.length, "shapes", state.graph.edges.length, "links, 4 modes x 3 spacings, independent geometry, apply & undo");
}
for (const graph of variedGraphs()) {
  for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
    const layout = plan(graph, { mode });
    assert.equal(layout.crossings, 0);
    assert.equal(layout.paths.size, graph.edges.length);
    checkGeometry({ graph }, layout, mode);
  }
}
console.log("PASS 100 seeded graphs x 4 modes, independent rectangle and endpoint checks");
// A straight SAP message stores center anchors. Clip only these two anchors
// for the independent outline and segment tests, leaving the plan untouched.
function checkPools(graph, options) {
  const result = plan(graph, options);
  assert.equal(result.crossings, 0);
  const moved = graph.nodes.map((n) => ({ ...n, ...result.boxes.get(n.id) }));
  const repeat = plan({ nodes: moved, edges: graph.edges }, options);
  assert.deepEqual(repeat.boxes, result.boxes);
  assert.deepEqual(repeat.paths, result.paths);
  const paths = new Map(result.paths);
  assert.equal(paths.size, graph.edges.length);
  for (const { id, from, to, message } of graph.edges) {
    if (!message || paths.get(id).length !== 2) continue;
    const a = result.boxes.get(from), b = result.boxes.get(to);
    const y = a.y + a.height / 2;
    if (paths.get(id)[0][0] !== a.x + a.width / 2) continue;
    assert.equal(y, b.y + b.height / 2);
    assert.deepEqual(Array.from(paths.get(id), (pt) => [...pt]), [[a.x + a.width / 2, y], [b.x + b.width / 2, y]]);
    paths.set(id, [[a.x + a.width, y], [b.x, y]]);
  }
  checkGeometry({ graph }, { ...result, paths }, options.mode);
}
// Several independent receivers may be supplied in the opposite order to
// the sending tasks. Neither vertical spans nor horizontal trunks should merge.
function receivers(parallel) {
  const nodes = [], edges = [];
  function add(type, parent = null) {
    const index = nodes.length, id = "r" + index, event = /Event/.test(type);
    nodes.push({ index, id, type, parent, group: index === 0, x: 60, y: index * 100,
      width: event ? 32 : 100, height: event ? 32 : parent ? 60 : 140 });
    return id;
  }
  function link(from, to, message = false) {
    edges.push({ id: "c" + edges.length, from, to, message });
  }
  const pool = add("Participant"), start = add("StartEvent", pool);
  link(add("Participant"), start, true);
  let last = start;
  const targets = Array.from({ length: 4 }, () => add("Participant"));
  if (parallel) {
    last = add("ExclusiveGateway", pool);
    link(start, last);
  }
  for (const receiver of targets.reverse()) {
    const step = add("ServiceTask", pool);
    link(last, step);
    link(step, receiver, true);
    if (parallel) link(step, add("EndEvent", pool));
    else last = step;
  }
  if (!parallel) link(last, add("EndEvent", pool));
  return { nodes, edges };
}
function checkMessagePaths(graph, label, prefs = {}) {
  for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
    checkPools(graph, { mode, ...prefs });
    const paths = plan(graph, { mode, ...prefs }).paths;
    const segments = [];
    for (const edge of graph.edges.filter((e) => e.message)) {
      const line = paths.get(edge.id);
      for (let i = 1; i < line.length; i++) {
        const [p, q] = line[i - 1], [r, s] = line[i];
        const x = Math.min(p, r), u = Math.max(p, r), y = Math.min(q, s), v = Math.max(q, s);
        for (const [a, b, c, d, id] of segments) {
          if (id === edge.id) continue;
          const shared = (a === c && x === u && x === a && Math.min(d, v) > Math.max(b, y)) ||
            (b === d && y === v && y === b && Math.min(c, u) > Math.max(a, x));
          const crossed = (a < x && x < c && y < b && b < v) || (x < a && a < u && b < y && y < d);
          assert(!shared && !crossed, JSON.stringify({ label, mode, line, other: paths.get(id) }));
        }
        segments.push([x, y, u, v, edge.id]);
      }
    }
  }
}
for (const parallel of [false, true]) checkMessagePaths(receivers(parallel), parallel);
console.log("PASS independent serial and parallel receiver paths in four modes");
// Independent timer pools and ten starts with one shared adapter.
function sharedAdapters() {
  const nodes = [], edges = [];
  function add(type, parent = null, group = false) {
    const index = nodes.length, id = "s" + index;
    nodes.push({ id, type, parent, group, index, x: 60, y: 40 + index * 85,
      width: parent ? 32 : 100, height: parent ? 32 : 140 });
    return id;
  }
  const sender = add("Participant"), receiver = add("Participant");
  for (let i = 0; i < 13; i++) {
    const pool = add("Participant", null, true), start = add("StartEvent", pool), end = add("EndEvent", pool);
    edges.push({ id: "flow" + i, from: start, to: end });
    if (i < 10) edges.push({ id: "in" + i, from: sender, to: start, message: true });
    edges.push({ id: "out" + i, from: end, to: receiver, message: true });
  }
  return { nodes, edges };
}
for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
  for (const gapX of [40, 85, 300]) {
    const graph = sharedAdapters();
    checkPools(graph, { mode, gapX });
    const { paths } = plan(graph, { mode, gapX });
    for (const [prefix, count, port] of [["in", 10, 0], ["out", 13, -1]]) {
      const anchors = Array.from({ length: count }, (_, i) => paths.get(prefix + i).at(port)[1]);
      assert.equal(new Set(anchors).size, count);
    }
  }
}
// Deliberately interleave pools with two different shared receivers.
const mixed = sharedAdapters();
mixed.nodes.push({ ...mixed.nodes[1], index: mixed.nodes.length, id: "second" });
for (let i = 1; i < 13; i += 2) mixed.edges.find((e) => e.id === "out" + i).to = "second";
for (const prefs of [{}, { gapX: 40, gapY: 36 }, { gapX: 300, gapY: 240 }]) {
  checkMessagePaths(mixed, "interleaved receivers", prefs);
}
console.log("PASS shared adapter ports, timer pools and repeat planning across 12 layouts");
for (const [graph, options] of routingCases()) checkPools(graph, options);
console.log("PASS 624 multi-pool layouts with shared receivers, back edges and nested scopes");
for (const args of [[1, 3, 2, 4, 5, 0], [3, 6, 4, 8, 8, 1], [2, 8, 5, 10, 10, 0], [4, 9, 6, 12, 13, 1], [8, 16, 9, 18, 16, 1]]) {
  const graph = multiPool(...args);
  for (const mode of ["horizontal", "vertical", "compact", "layered"]) checkPools(graph, { mode });
  console.log("PASS", graph.nodes.length, "shapes", graph.edges.length, "links, 4 modes, repeat and independent geometry");
}
const nodes = Array.from({ length: 2500 }, (_, i) => ({ id: i, parent: null, index: i, width: 100, height: 60 })),
  edges = nodes.slice(1).map(({ id }) => ({ id: id + 3000, from: id - 1, to: id }));
const ms = [];
for (let i = 0; i < 7; i++) {
  const t = performance.now(),
    p = plan({ nodes, edges }, { mode: "compact" });
  ms.push(performance.now() - t);
  assert.equal(p.boxes.size, 2500);
  assert.equal(p.paths.size, 2499);
}
console.log("PASS registration, nested processes, exception, receivers, split/join, cycles, transaction, rollback, stale edits, URL, read-only, malformed graph and preferences");
console.log("2500 nodes + 2499 connectors · plan only · 7 runs median", ms.sort((a, b) => a - b)[3].toFixed(1), "ms");

function checkGeometry(base, p, mode) {
  for (const [i, n] of base.graph.nodes.entries()) {
    const a = p.boxes.get(n.id),
      parent = p.boxes.get(n.parent);
    if (parent) assert(a.x > parent.x && a.y >= parent.y + 40 && a.x + a.width < parent.x + parent.width && a.y + a.height < parent.y + parent.height);
    for (const m of base.graph.nodes.slice(i + 1).filter((m) => m.parent === n.parent)) {
      const b = p.boxes.get(m.id);
      assert(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    }
  }
  for (const points of p.paths.values()) for (let i = 1; i < points.length; i++) assert(points[i][0] === points[i - 1][0] || points[i][1] === points[i - 1][1]);
  // Independent segment/rectangle intersection oracle.
  for (const [id, line] of p.paths) {
    const edge = base.graph.edges.find((l) => l.id === id);
    for (const [n, pt] of [
      [edge.from, line[0]],
      [edge.to, line.at(-1)],
    ]) {
      const a = p.boxes.get(n);
      assert((pt[0] === a.x || pt[0] === a.x + a.width || pt[1] === a.y || pt[1] === a.y + a.height) && pt[0] >= a.x && pt[0] <= a.x + a.width && pt[1] >= a.y && pt[1] <= a.y + a.height);
    }
    for (const node of base.graph.nodes.filter((n) => !n.group)) {
      const a = p.boxes.get(node.id);
      for (let j = 1; j < line.length; j++) {
        const [x, y] = line[j - 1],
          [u, v] = line[j];
        assert(Math.max(x, u) <= a.x || Math.min(x, u) >= a.x + a.width || Math.max(y, v) <= a.y || Math.min(y, v) >= a.y + a.height, mode + " " + id + " crosses " + node.id);
      }
    }
  }
}
