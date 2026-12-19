// Compare two local planner sources on identical synthetic data. Run in the combined tree.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fixture, variedGraphs, multiPool, routingCases } from "./model.mjs";
import assert from "node:assert/strict";
const paths = [process.argv[2], "plugins/iflowLayoutStudio-inject.js"];
if (!paths[0]) throw Error("Pass the previous bridge extracted from the previous candidate as the first argument");
const planners = paths.map((file) => {
  const source = readFileSync(file, "utf8"),
    ctx = { location: { href: "https://example.test/integrationflows/Sample" } };
  ctx.window = ctx;
  runInNewContext(source.slice(0, source.indexOf("const historyKey")) + "Object.assign(window,{capture,plan});})();", ctx);
  return ctx;
});
const cases = [[multiPool(8, 16, 9, 18, 16, 1), { mode: "vertical" }]];
for (const [index, ctx] of planners.entries()) {
  let blocked = 0, total = 0;
  for (const [graph, options] of routingCases()) {
    total++;
    if (ctx.plan(graph, options).crossings) blocked++;
  }
  console.log(index ? "new" : "old", "blocked multi-pool layouts", blocked, "of", total);
  if (index) assert.equal(blocked, 0);
}
for (const n of [12, 36, 72]) {
  const ctx = planners[1];
  runInNewContext("(" + fixture.toString() + ")()", ctx);
  ctx.expandFixture(n);
  const g = ctx.capture(ctx.model).graph;
  cases.push([g, { mode: "vertical" }]);
  for (const spacing of [{}, { gapX: 40, gapY: 36, padding: 28, nodeWidth: 64 }, { gapX: 300, gapY: 240, padding: 120, nodeWidth: 240 }]) {
    const results = planners.map((ctx) => ["horizontal", "vertical", "compact", "layered"].map((mode) => ctx.plan(g, { mode, ...spacing }).crossings));
    console.log(g.nodes.length, spacing.gapX || "default", "old vs new unresolved", JSON.stringify(results));
    assert(results[1].every((c) => !c));
  }
}
for (const ctx of planners) {
  const modes = ["horizontal", "vertical", "compact", "layered"];
  const failures = modes.map(() => 0);
  for (const graph of variedGraphs())
    modes.forEach((mode, i) => {
      if (ctx.plan(graph, { mode }).crossings) failures[i]++;
    });
  console.log(ctx === planners[0] ? "old" : "new", "blocked graphs per 100, horizontal vertical compact layered", failures.join(" "));
}
const nodes = Array.from({ length: 2500 }, (_, index) => ({ id: index, index, parent: null, width: 100, height: 60 }));
cases.push([{ nodes, edges: nodes.slice(1).map(({ id }) => ({ id: id + 3000, from: id - 1, to: id })) }, { mode: "compact" }]);
for (const [g, opts] of cases) {
  const samples = [[], []];
  for (let i = 0; i < 26; i++)
    for (const k of [i % 2, 1 - (i % 2)]) {
      const start = performance.now(),
        p = planners[k].plan(g, opts);
      const ms = performance.now() - start;
      assert.equal(p.paths.size, g.edges.length);
      if (i >= 5) samples[k].push(ms);
    }
  const [old, now] = samples.map((v) => v.sort((a, b) => a - b)[10]);
  console.log(g.nodes.length, opts.mode, "median ms of 21 alternating runs after 5 warmups", old.toFixed(2), now.toFixed(2), ((now / old - 1) * 100).toFixed(1) + "%");
}
