// Repeatable non-layered graphs: irregular widths, joins, back edges and self-loops.
export function* variedGraphs() {
  let seed = 47;
  const random = (limit) => (seed = (seed * 16807) % 2147483647) % limit;
  for (let k = 0; k < 100; k++) {
    const nodes = Array.from({ length: 50 }, (_, index) => ({ id: index, parent: null, index, width: 30 + random(100), height: 30 + random(80) }));
    const edges = nodes.slice(1).map((n) => ({ id: n.id + 50, from: random(n.id), to: n.id }));
    for (let i = 0; i < 15; i++) edges.push({ id: 100 + i, from: random(50), to: random(50) });
    yield { nodes, edges };
  }
}

// Synthetic Galilei surface. No SAP resources, code or business payloads.
export function fixture() {
  const list = (rows) => ({ toArray: () => rows });
  class Points {
    constructor(p) {
      this.values = p;
    }
    toArray() {
      return this.values.map((q) => q.slice());
    }
    clone() {
      return new Points(this.toArray());
    }
    set(p) {
      this.values = p;
    }
  }
  const symbols = [];
  function shape(id, type, parent = null) {
    const node = {
      objectId: id,
      object: { name: id, __fullClassName__: type },
      parent,
      x: 50 + symbols.length * 48,
      y: 90,
      width: 100,
      height: 60,
      moveTo(x, y) {
        this.x = x;
        this.y = y;
        if (window.failNext === id) {
          window.failNext = null;
          throw Error("rejected");
        }
      },
      resize(w, h) {
        this.width = w;
        this.height = h;
      },
      symbols: { toArray: () => symbols.filter((x) => x.parent === node) },
    };
    if (/Event/.test(type)) node.width = node.height = 32;
    symbols.push(node);
    return node;
  }
  function edge(id, a, b, p = null) {
    symbols.push({
      objectId: id,
      parent: p,
      sourceSymbol: a,
      targetSymbol: b,
      points: new Points([
        [0, 10],
        [90, 10],
      ]),
    });
  }
  const sender = shape("Sender", "Participant"),
    pool = shape("Integration Process", "Participant"),
    recv = shape("Receiver", "Participant");
  const start = shape("Start", "StartEvent", pool),
    router = shape("Route", "ExclusiveGateway", pool),
    join = shape("Merge", "Gateway", pool),
    end = shape("End", "EndEvent", pool);
  edge("input", sender, start);
  edge("a", start, router, pool);
  edge("b", join, end, pool);
  for (const name of ["Purchase", "Return", "Invoice"]) {
    const n = shape(name, "CallActivity", pool);
    edge("to-" + name, router, n, pool);
    edge("from-" + name, n, join, pool);
    if (name === "Invoice") edge("output", n, recv);
  }
  const sub = shape("Exception", "SubProcess", pool),
    err = shape("Error", "StartEvent", sub),
    handler = shape("Report", "CallActivity", sub);
  edge("catch", err, handler, sub);
  const local = shape("Local Process", "Participant"),
    nested = shape("Nested", "SubProcess", local),
    loop = shape("Loop", "CallActivity", nested),
    retry = shape("Retry", "CallActivity", nested);
  edge("again", loop, retry, nested);
  edge("back", retry, loop, nested);
  // Install many unequal arms, cross-pool traffic and a retry path without
  // changing the small fixture used by the original UI tests.
  window.expandFixture = (count = 12) => {
    const partner = shape("Audit receiver", "Participant");
    const audit = shape("Audit process", "Participant");
    const inner = shape("Audit exception", "SubProcess", audit);
    const inner2 = shape("Local recovery", "SubProcess", inner);
    const first = shape("Recovery start", "StartEvent", inner2);
    const last = shape("Recovery end", "EndEvent", inner2);
    edge("recover", first, last, inner2);
    for (let i = 0; i < count; i++) {
      let a = router;
      for (let j = 0; j < 1 + ((i * 5) % 9); j++) {
        const name = "Branch " + (i + 1) + " step " + (j + 1);
        const b = shape(name, "CallActivity", pool);
        b.width = 88 + j * 7;
        b.height = 46 + (i % 4) * 8;
        edge("into " + name, a, b, pool);
        a = b;
      }
      edge("join " + i, a, join, pool);
      if (!(i % 3)) edge("audit " + i, a, partner);
    }
    edge("retry-to-router", join, router, pool);
    window.model.diagram.symbols = list(symbols.filter((x) => !x.parent));
  };
  // Rebuild the synthetic editor, preserving the same APIs used for normal drafts.
  window.loadPools = ({ nodes, edges }) => {
    symbols.length = 0;
    const refs = new Map();
    for (const { id, type, parent, x, y, width, height } of nodes) {
      const node = shape(id, type, refs.get(parent));
      Object.assign(node, { x, y, width, height });
      refs.set(id, node);
    }
    for (const { id, from, to, message } of edges) {
      const source = refs.get(from);
      edge(id, source, refs.get(to), message ? null : source.parent);
      symbols.at(-1).object = { __fullClassName__: message ? "MessageFlow" : "SequenceFlow" };
    }
    window.model.diagram.symbols = list(symbols.filter((x) => !x.parent));
  };
  const editor = {
    resource: {
      isAlive: true,
      isTransactionOpened: false,
      applyUndoableAction(f) {
        window.transactions = (window.transactions || 0) + 1;
        f();
      },
    },
    isReadOnly: false,
    drawAllSymbols() {},
    diagram: { symbols: list(symbols.filter((x) => !x.parent)) },
  };
  function snapshot() {
    const contents = {};
    for (const s of symbols)
      contents[s.objectId] = s.points
        ? { classDefinition: "Flow", points: JSON.stringify(s.points.toArray()), source: s.sourceSymbol.objectId, target: s.targetSymbol.objectId }
        : { classDefinition: s.object.__fullClassName__, parent: s.parent?.objectId, x: s.x, y: s.y, width: s.width, height: s.height, config: window.config };
    return JSON.stringify({ contents });
  }
  window.config = "private-fixture";
  window.snapshot = snapshot;
  window.model = editor;
  window.sap = {
    galilei: {
      model: {
        JSONWriter: class {
          save() {
            return snapshot();
          }
        },
      },
      ui: { editor: { DiagramEditor: { diagramEditors: [editor] } } },
    },
  };
}

// Several processes share receivers. Each process also owns a disconnected
// event subprocess and variable-length branches, optionally feeding back.
export function multiPool(senders, receivers, groups, branches, depth, cycles) {
  const nodes = [], edges = [];
  function add(type, parent = null, width = 105, height = 60) {
    const index = nodes.length, id = "n" + index;
    nodes.push({ type, parent, index, id, width, height, x: index * 10, y: index * 10 });
    return id;
  }
  function edge(from, to, message = false) {
    edges.push({ id: "e" + edges.length, from, to, message });
  }
  const pool = add("Participant"), start = add("CallActivity", pool);
  for (let i = 0; i < senders; i++) {
    const source = add("Participant", null, 110, 80 + i * 3), event = add("StartEvent", pool, 32, 32);
    edge(source, event, true);
    edge(event, start);
  }
  const targets = Array.from({ length: receivers }, () => add("Participant"));
  for (let k = 0; k < groups; k++) {
    const root = k ? add("Participant") : pool;
    let prev = k ? add("StartEvent", root, 32, 32) : start;
    for (let stage = 0; stage < (k ? 1 : 3); stage++) {
      const gateway = add("ExclusiveGateway", root, 42, 42), join = add("ParallelGateway", root, 44, 44);
      edge(prev, gateway);
      for (let i = 0; i < branches; i++) {
        let tail = gateway;
        for (let j = 0; j < 1 + (i * 5 + stage) % depth; j++) {
          const step = add("CallActivity", root, 90 + ((i + j) % 3) * 28, 52 + ((stage + j) % 4) * 9);
          edge(tail, step);
          tail = step;
        }
        edge(tail, join);
        if (i < receivers && k < 2 && !stage) edge(tail, targets[i], true);
      }
      if (cycles) edge(join, gateway);
      prev = join;
    }
    edge(prev, add("EndEvent", root, 32, 32));
    const sub = add("SubProcess", root);
    let last = add("StartEvent", sub, 32, 32);
    for (let i = 0; i < 5; i++) {
      const task = add("CallActivity", sub);
      edge(last, task);
      last = task;
    }
    edge(last, add("EndEvent", sub, 32, 32));
  }
  const parents = new Set(nodes.map((n) => n.parent));
  for (const n of nodes) n.group = parents.has(n.id);
  return { nodes, edges };
}

export function* routingCases() {
  for (let i = 1; i <= 52; i++) {
    const graph = multiPool(i % 7 + 1, i % 11 + 1, i % 5 + 2, 3 + i % 14, 3 + i % 12, i % 2);
    for (const mode of ["horizontal", "vertical", "compact", "layered"]) {
      for (const prefs of [{}, { gapX: 40, gapY: 36, padding: 28, nodeWidth: 64 }, { gapX: 300, gapY: 240, padding: 120, nodeWidth: 240 }]) {
        yield [graph, { mode, ...prefs }];
      }
    }
  }
}
