// Accept the caller's already-authorized Playwright page. This test never launches,
// reconnects, closes a browser, reads credentials, changes the selection or writes to SAP.
// Select the intended started iFlows in MF before invoking this check.
import { readFileSync } from "node:fs";
const version = /version: "([\d.]+)"/.exec(readFileSync(new URL("../../plugins/multiIflowManager.js", import.meta.url), "utf8"))[1];

export async function checkSession(page, { samples = 5 } = {}) {
  if (!Number.isInteger(samples) || samples < 1 || samples > 10) throw Error("Choose 1–10 samples.");
  const url = new URL(page.url());
  if (url.protocol !== "https:" || !/\.(hana\.ondemand\.com|platform\.sapcloud\.cn)$/.test(url.hostname)) throw Error("Expected the SAP tenant page.");
  const modal = page.locator(".multiIflowManager:visible");
  if ((await modal.count()) !== 1 || (await modal.getAttribute("data-version")) !== version) throw Error("Open the matching Manager build.");
  const read = modal.getByRole("button", { name: "Read log levels", exact: true });
  const refresh = modal.getByRole("button", { name: "Refresh", exact: true });
  const summary = modal.locator('[role="status"]');
  const selected = modal.locator("tbody tr:has(input:checked)");
  const scope = async () => selected.evaluateAll((rows) => rows.map((row) => row.querySelector("input").getAttribute("aria-label")));
  const original = await scope();
  if (!original.length || original.length > 10) throw Error("Select 1–10 visible test flows.");
  if (!(await selected.evaluateAll((rows) => rows.every((row) => row.cells[3].querySelector("strong")?.textContent === "STARTED")))) throw Error("Select started flows only.");
  const results = [];
  for (let index = 0; index < samples; index++) {
    if (new URL(page.url()).origin !== url.origin || !(await read.isEnabled()) || !(await refresh.isEnabled())) throw Error("Manager unavailable or busy.");
    if (JSON.stringify(await scope()) !== JSON.stringify(original) || (await modal.locator(".actions strong").textContent()) !== original.length + " selected") throw Error("Selection changed or hidden.");
    const start = performance.now();
    // Require a complete busy -> idle transition. Background timer polling can
    // otherwise add close to a second to the measurement or sample stale text.
    const uiMs = await read.evaluate(
      (button) =>
        new Promise((resolve, reject) => {
          const root = button.closest(".multiIflowManager");
          const started = performance.now();
          const observer = new MutationObserver(() => {
            if (root.getAttribute("aria-busy") === "false") finish();
          });
          const timer = setTimeout(() => finish("Read timed out."), 90000);
          function finish(error) {
            observer.disconnect();
            clearTimeout(timer);
            if (error) reject(new Error(error));
            else resolve(Math.round(performance.now() - started));
          }
          observer.observe(root, { attributes: true, attributeFilter: ["aria-busy"] });
          button.click();
          if (root.getAttribute("aria-busy") !== "true") finish("Read did not start.");
        })
    );
    const roundTripMs = Math.round(performance.now() - start);
    const text = await summary.textContent();
    const match = text.match(/^Read log levels · (\d+) succeeded · 0 failed · 0 unconfirmed · 0 stopped · ([\d.]+) s$/);
    if (!match || Number(match[1]) !== original.length) throw Error("Incomplete read. Check the per-row result in the manager.");
    const verified = await selected.evaluateAll((rows) =>
      rows.every((row) => {
        const level = row.cells[5].textContent;
        return row.cells[3].querySelector("strong")?.textContent === "STARTED" && /^(NONE|ERROR|INFO|DEBUG|TRACE)$/.test(level) && row.cells[4].textContent.startsWith(level);
      })
    );
    if (!verified || JSON.stringify(await scope()) !== JSON.stringify(original)) throw Error("Unverified result or selection change.");
    results.push({ batchMs: Math.round(Number(match[2]) * 1000), uiMs, roundTripMs });
  }
  return { flows: original.length, results };
}
