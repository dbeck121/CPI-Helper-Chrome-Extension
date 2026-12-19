// Opt-in only. Reuse an already logged-in official e2e browser and a single
// matching editor tab. No installation, navigation or settings changes.
import { chromium } from "@playwright/test";
import { env } from "../e2e/env.mjs";
import { inspectHistory, inspectDeployment } from "./acceptance.mjs";
let browser;
let stage = "Set CPI_IFLOW_URL and E2E_CDP_PORT for the approved local test browser.";
try {
  const tenant = new URL(env.iflowUrl);
  if (!/^\/(?:itspaces\/)?shell\/design\/contentpackage\/[^/]+\/integrationflows\/[^/]+\/?$/.test(tenant.pathname)) throw Error();
  if (
    tenant.protocol !== "https:" ||
    !/(?:\.hana\.ondemand\.com|\.platform\.sapcloud\.cn)$/.test(tenant.hostname) ||
    tenant.username ||
    tenant.password ||
    !Number.isInteger(env.cdpPort) ||
    env.cdpPort <= 0 ||
    env.cdpPort > 65535
  )
    throw Error();
  stage = "The configured local test browser is unavailable.";
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + env.cdpPort, { timeout: 8000 });
  stage = "Expected exactly one open iFlow editor for the configured tenant.";
  const pages = browser
    .contexts()
    .flatMap((c) => c.pages())
    .filter((page) => {
      const url = new URL(page.url());
      return url.origin === tenant.origin && url.pathname === tenant.pathname;
    });
  if (pages.length !== 1) throw Error();
  const page = pages[0];
  stage = "Enable the installed Diff Viewer and leave the viewer closed.";
  if ((await page.locator("#cpiHelperToolbarPlugin--iflowDiffViewer").count()) !== 1) throw Error();
  let errors = 0;
  page.on("pageerror", (error) => {
    if (error.stack?.includes("iflowDiffViewer.js")) errors++;
  });
  page.on("console", (message) => {
    if (message.type() === "error" && message.location().url?.includes("iflowDiffViewer.js")) errors++;
  });
  page.on("popup", () => errors++);
  const start = page.url();
  const history = process.env.DIFF_LIVE === "history";
  stage = history ? "Expected a matching build and an editor with three saved versions." : "Expected a started cloud deployment and a verifiable saved design. Check the viewer and Monitor.";
  const summary = history ? await inspectHistory(page) : await inspectDeployment(page, process.env.DIFF_LIVE);
  if (errors || page.url() !== start) throw Error();
  if (history && summary.outcome !== "files") {
    stage = {
      discovery: "Unable to verify SAP design access. Check service discovery.",
      records: "Revision records only. Historical content unverified.",
      rejected: "Historical downloads unavailable or rejected.",
      "no-sample": "No changed script or configuration sample.",
    }[summary.outcome];
    throw Error();
  }
  console.log("Live UI smoke passed", summary);
} catch {
  console.error("Live acceptance incomplete.", stage);
  process.exitCode = 1;
} finally {
  // On a connected browser close() disconnects this Playwright client only.
  await browser?.close();
}
