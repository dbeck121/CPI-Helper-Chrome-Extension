// Shared by the installed-extension smoke and the synthetic editor suite.
// Do not collect flow names, version labels, file paths or contents.
import { readFileSync } from "node:fs";
const version = /version: "([\d.]+)"/.exec(readFileSync(new URL("../../plugins/iflowDiffViewer.js", import.meta.url), "utf8"))[1];

export async function inspectHistory(page) {
  const root = page.locator(".iflowDiffViewer");
  const btn = (name) => root.getByRole("button", { name, exact: true });
  const check = (ok) => {
    if (!ok) throw Error("Historical comparison could not be confirmed.");
  };
  check(!(await root.count()));
  await page.locator("#cpiHelperToolbarPlugin--iflowDiffViewer").click({ timeout: 15000 });
  try {
    await root.waitFor();
    check((await root.getAttribute("data-version")) === version);
    await btn("Version history").click();
    await btn("Previous pair").click({ timeout: 30000 });
    const selected = root.locator(".iflowDiffViewer-revision.iflowDiffViewer-selected");
    check((await selected.count()) === 2 && !(await selected.locator(".iflowDiffViewer-current").count()));
    const numbers = [];
    for (const side of ["Baseline", "Target"]) {
      const entry = selected.filter({ has: page.locator('button[aria-pressed="true"][aria-label^="' + side + ' "]') });
      const number = await entry.locator("strong").getAttribute("title");
      check(/^Revision \d+$/.test(number));
      numbers.push(number);
    }
    check(numbers[0] !== numbers[1]);
    await root.locator(".iflowDiffViewer-primary:enabled").or(btn("Review records")).first().waitFor({ timeout: 15000 });
    if (await btn("Review records").isVisible()) {
      check((await root.getByRole("status").innerText()).includes("File access unknown"));
      return { outcome: "discovery" };
    }
    await root.locator(".iflowDiffViewer-primary").click();
    await root.locator(".iflowDiffViewer-primary:enabled").waitFor({ timeout: 90000 });
    const status = await root.getByRole("status").innerText();
    if (!status.startsWith("Compared by path")) {
      check(!(await root.locator(".iflowDiffViewer-file").count()));
      if (status.startsWith("Version records only")) {
        check((await root.locator(".iflowDiffViewer-event").count()) === 2);
        return { outcome: "records" };
      }
      return { outcome: "rejected" };
    }
    await root.getByLabel("Comparison view", { exact: true }).selectOption("raw");
    await root.getByLabel("File status", { exact: true }).selectOption("changes");
    const files = root.locator(".iflowDiffViewer-file");
    const index = await files.evaluateAll((list) => list.findIndex((n) => /\.(groovy|js|xslt?|properties|propdef|iflw|mmap)$/i.test(n.title) && !n.querySelector(".iflowDiffViewer-warning")));
    if (index < 0) return { outcome: "no-sample" };
    await files.nth(index).click();
    const verified = await root.locator(".iflowDiffViewer-columns strong").evaluateAll((list, pair) => list.length === 2 && list.every((n, i) => n.textContent.endsWith(" · " + pair[i])), numbers);
    check(verified);
    const changed = await root.locator(".iflowDiffViewer-minus code,.iflowDiffViewer-plus code").evaluateAll((list) => list.some((n) => n.textContent.trim().length > 0));
    check(changed);
    return { outcome: "files", historicalRevisions: 2 };
  } finally {
    if (await btn("Close").isVisible()) await btn("Close").click();
  }
}

// Read-only UI check. Never print file contents, package names, parameters or URLs.
export async function inspectDeployment(page, expected = "review") {
  const root = page.locator(".iflowDiffViewer");
  const button = (name) => root.getByRole("button", { name, exact: true });
  function requireResult(pass) {
    if (!pass) throw Error("Deployment review could not be confirmed.");
  }
  requireResult(!(await root.count()));
  const start = Date.now();
  await page.locator("#cpiHelperToolbarPlugin--iflowDiffViewer").click({ timeout: 15000 });
  try {
    await root.waitFor();
    requireResult((await root.getAttribute("data-version")) === version);
    await root.locator(".iflowDiffViewer-summary, .iflowDiffViewer-status.iflowDiffViewer-warning").first().waitFor({ timeout: 150000 });
    const ms = Date.now() - start;
    const status = await root.locator(".iflowDiffViewer-status").innerText();
    const parts = status.match(/ · Deployed · (.+?) → Saved design · (.+?) · STARTED · deployed /);
    const counts = (await root.locator(".iflowDiffViewer-summary").textContent({ timeout: 1000 })).match(/^(\d+) source changes? · (\d+) to review(?: · configured override)?$/);
    requireResult(parts && counts && parts[1] && parts[2]);
    const sameLabel = parts[1] === parts[2];
    const files = root.locator(".iflowDiffViewer-file");
    const expectedId = decodeURIComponent(new URL(page.url()).pathname.split("/").filter(Boolean).at(-1));
    requireResult(status.startsWith(expectedId + " · ") && (await files.count()));
    await root.getByLabel("File status", { exact: true }).selectOption("all");
    const total = await files.count();
    requireResult(total > 0);
    if (expected === "clean") requireResult(counts[1] === "0" && counts[2] === "0");
    else if (["lab", "simulation"].includes(expected)) {
      const lab = expected === "lab";
      if (lab) requireResult(Number(counts[1]) === 4 && counts[2] === "0");
      requireResult(sameLabel);
      await root.getByLabel("Change category", { exact: true }).selectOption("Source");
      const file = (name) => files.filter({ hasText: name });
      const verify = async (name, status) => requireResult((await file(name).locator(".iflowDiffViewer-tag").innerText({ timeout: 2000 })) === status);
      await verify(lab ? "ReviewBefore.groovy" : "A.groovy", "Deleted");
      await verify(lab ? "ReviewAfter.groovy" : "B.groovy", "Added");
      const script = lab ? "Seed.groovy" : "Step.groovy";
      await verify(script, "Modified");
      if (lab) await verify("Lab.xsl", "Modified");
      await file(script).click();
      for (const [side, mark] of [
        ["minus", lab ? "seed-B" : "return 'A'"],
        ["plus", lab ? "seed-A" : "return 'B'"],
      ]) {
        requireResult((await root.locator(".iflowDiffViewer-" + side + " code").allTextContents()).some((line) => line.includes(mark)));
      }
    } else requireResult(expected === "review");
    return { outcome: "deployment", sameLabel, files: total, source: Number(counts[1]), review: Number(counts[2]), ms };
  } finally {
    if (await button("Close").isVisible()) await button("Close").click();
  }
}
