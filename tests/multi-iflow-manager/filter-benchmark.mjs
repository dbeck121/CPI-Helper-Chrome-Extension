// Repeated broad searches on a long list, including synchronous layout.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { east, overview } from "./tenant.mjs";

const { context, page, state, id, errors } = await launch();
try {
  for (let i = 0; i < 500; i++) state.designs.push({ Id: "Sample-" + i, Name: "Interface " + i, PackageId: "Sales", Version: "1.0.0" });
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(east + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  await expect(modal.locator("tbody tr")).toHaveCount(505);
  const selected = modal.getByLabel("Select Sample-17", { exact: true });
  await selected.check();
  const before = state.requests.length;
  const result = await modal.evaluate((root) => {
    const search = root.querySelector('input[type="search"]');
    const body = root.querySelector("tbody");
    const order = () => [...body.rows].map((r) => r.cells[1].textContent).join("|");
    const original = order();
    const times = [];
    let removed = 0;
    const observer = new MutationObserver(() => {});
    observer.observe(body, { childList: true });
    for (let i = 0; i < 44; i++) {
      const start = performance.now();
      search.value = i % 2 ? "" : "sample-";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      if (!body.offsetHeight || body.rows.length !== (i % 2 ? 505 : 500)) throw new Error("Incorrect filter");
      if (i >= 4) times.push(performance.now() - start);
      for (const change of observer.takeRecords()) removed += change.removedNodes.length;
    }
    observer.disconnect();
    times.sort((a, b) => a - b);
    return { medianMs: (times[19] + times[20]) / 2, p95Ms: times[37], removed, sameOrder: original === order() };
  });
  console.log(process.env.MIM_BROWSER, result);
  expect(result.sameOrder).toBe(true);
  expect(result.removed).toBe(22 * 5);
  await expect(selected).toBeChecked();
  // Exercise sparse, overlapping and completely disjoint result sets outside
  // of the timed loop. A merge error can otherwise leave rows out of order.
  const rows = modal.locator("tbody tr");
  const readIds = () => rows.evaluateAll((list) => list.map((row) => row.querySelector("input").getAttribute("aria-label")));
  const initial = await readIds();
  const search = modal.getByLabel("Search iFlows");
  for (const query of ["sample-1", "sample-17", "sample-4", "sample-49", "sample-499", "sample-999", "sample-", "sample-0", ""]) {
    await search.fill(query);
    expect(await readIds()).toEqual(initial.filter((id) => id.toLowerCase().includes(query)));
  }
  await expect(selected).toBeChecked();
  await expect(modal.getByLabel("Selected only", { exact: true })).not.toBeChecked();
  expect(state.requests.length).toBe(before);
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
} finally {
  await context.close();
}
