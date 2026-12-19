import { readFileSync } from "node:fs";
const version = /version: "([\d.]+)"/.exec(readFileSync(new URL("../../plugins/iflowDependencyViewer.js", import.meta.url), "utf8"))[1];
// The same UI smoke runs against the packaged fixture and an opt-in logged-in tenant.
// Keep the result numeric. Never collect models, addresses, screenshots or request bodies.
export async function inspectViewer(page) {
  const root = page.locator(".iflowDependencyViewer");
  const button = (name) => root.getByRole("button", { name, exact: true });
  const tab = (name) => root.locator(".iflowDependencyViewer-tab").filter({ hasText: name });
  const check = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  check((await root.count()) === 0, "A viewer is already open.");
  const open = page.locator("#cpiHelperToolbarPlugin--iflowDependencyViewer");
  await open.click({ timeout: 15000 });
  try {
    await root.waitFor();
    check((await root.getAttribute("data-version")) === version, "Unexpected viewer version.");
    const started = performance.now();
    await button("Scan tenant").click({ timeout: 5000 });
    await button("Rescan").waitFor({ state: "visible", timeout: 300000 });
    const ms = Math.round(performance.now() - started);
    const status = await root.getByRole("status").innerText();
    const counts = /^Scan complete · (\d+) \/ (\d+) designs? read · 0 read errors/.exec(status);
    check(counts && Number(counts[1]) > 0 && counts[1] === counts[2], "Expected a full scan of a nonempty tenant.");
    const links = Number(/· (\d+) links?\b/.exec(status)?.[1]);
    check(Number.isInteger(links), "Total links missing.");
    const current = root.locator('.iflowDependencyViewer-node[aria-pressed="true"]');
    check((await current.count()) === 1, "Map selection missing.");
    const jump = await root.locator(".iflowDependencyViewer-jump").getAttribute("href");
    check(jump && new URL(jump, page.url()).origin === new URL(page.url()).origin, "Editor link must be local.");
    await tab("List").click();
    await root.getByLabel("Depth", { exact: true }).selectOption("all");
    const count = async (name) => Number((await tab(name).innerText()).split("·")[1]);
    const reachable = await count("List");
    check(Number.isInteger(reachable) && reachable >= 0 && reachable <= links, "Unexpected reachable count.");
    const listing = root.locator(".iflowDependencyViewer-results .iflowDependencyViewer-item");
    check((await listing.count()) === Math.min(60, reachable), "Incorrect first page size.");
    if (reachable > 60) {
      const field = root.getByLabel("Link page", { exact: true });
      await field.fill(String(Math.ceil(reachable / 60)));
      await field.press("Enter");
      check((await listing.count()) === (reachable % 60 || 60) && (await button("Next").isDisabled()), "Incorrect final page.");
    }
    await root.getByLabel("Cross-package only").check();
    check((await listing.count()) <= Math.min(60, reachable), "Cross-package filter expanded the list.");
    await tab("Impact").click();
    const metrics = (await root.locator(".iflowDependencyViewer-metric strong").allTextContents()).map(Number);
    check(metrics.length === 4 && metrics.every(Number.isInteger) && metrics[0] === metrics[2] + metrics[3] && metrics[0] < Number(counts[1]) && metrics[1] <= metrics[0], "Inconsistent upstream impact.");
    await root.getByLabel("Impact direction", { exact: true }).selectOption("down");
    const destinations = (await root.locator(".iflowDependencyViewer-metric strong").allTextContents()).map(Number);
    check(destinations.length === 4 && destinations.every(Number.isInteger) && destinations[0] === destinations[2] + destinations[3] && destinations[0] < Number(counts[1]) && destinations[1] <= destinations[0], "Inconsistent downstream impact.");
    await tab("Resources").click();
    await root.getByLabel("Result scope").selectOption("all");
    const resources = await count("Resources");
    await tab("Review").click();
    await root.getByLabel("Result scope").selectOption("all");
    const review = await count("Review");
    check([resources, review].every(Number.isInteger), "Incomplete totals.");
    // Validate the two cycle categories without retaining tenant identities.
    const catalog = root.getByLabel("Filter iFlows", { exact: true });
    const countGroup = async (key) => {
      await catalog.selectOption(key);
      return Number((await root.locator(".iflowDependencyViewer-count").innerText()).split(" / ")[0]);
    };
    const cycles = await countGroup("cycle");
    const staticCycles = await countGroup("staticCycle");
    const possibleCycles = await countGroup("possibleCycle");
    check(cycles === staticCycles + possibleCycles && cycles <= Number(counts[1]), "Cycle classification is incomplete.");
    if (cycles) {
      if (!possibleCycles) await catalog.selectOption("staticCycle");
      await root.locator(".iflowDependencyViewer-entry").first().click();
      await root.locator(".iflowDependencyViewer-meta").getByRole("button", { name: /Cycle/ }).click();
      await root.getByText(possibleCycles ? "Show possible cycle path via JMS" : "Show static cycle path", { exact: true }).click();
      const route = root.locator(".iflowDependencyViewer-route");
      await route.waitFor({ state: "visible", timeout: 5000 });
      const hops = Number((await route.locator("p").innerText()).split(" ")[0]);
      check(hops >= 1 && hops <= cycles && (await route.locator(".iflowDependencyViewer-item").count()) === Math.min(12, hops), "Cycle path incomplete.");
    }
    return { designs: Number(counts[1]), links, reachable, upstream: metrics[0], resources, review, cycles, staticCycles, possibleCycles, ms };
  } finally {
    if (await button("Close").isVisible()) await button("Close").click();
  }
}
