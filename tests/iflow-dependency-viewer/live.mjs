// Opt-in only. Reuse an already logged-in official e2e browser and a single
// matching monitoring tab. No installation, navigation or settings changes.
import { chromium } from "@playwright/test";
import { env } from "../e2e/env.mjs";
import { inspectViewer } from "./acceptance.mjs";
let browser;
let stage = "Set CPI_URL and E2E_CDP_PORT for the approved local test browser.";
try {
  const tenant = new URL(env.cpiUrl);
  if (tenant.protocol !== "https:" || !/(?:\.hana\.ondemand\.com|\.platform\.sapcloud\.cn)$/.test(tenant.hostname) || tenant.username || tenant.password || !Number.isInteger(env.cdpPort) || env.cdpPort <= 0 || env.cdpPort > 65535) throw Error();
  stage = "The configured local test browser is unavailable.";
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + env.cdpPort, { timeout: 8000 });
  stage = "Expected exactly one open monitoring Overview for the configured tenant.";
  const pages = browser
    .contexts()
    .flatMap((c) => c.pages())
    .filter((page) => {
      const url = new URL(page.url());
      return url.origin === tenant.origin && /^(?:\/itspaces)?\/shell\/monitoring\/Overview\/?$/.test(url.pathname);
    });
  if (pages.length !== 1) throw Error();
  const page = pages[0];
  stage = "Enable the installed Dependency Viewer and leave the viewer closed.";
  if ((await page.locator("#cpiHelperToolbarPlugin--iflowDependencyViewer").count()) !== 1) throw Error();
  let errors = 0;
  page.on("pageerror", (error) => {
    if (error.stack?.includes("iflowDependencyViewer.js")) errors++;
  });
  page.on("console", (message) => {
    if (message.type() === "error" && message.location().url?.includes("iflowDependencyViewer.js")) errors++;
  });
  page.on("popup", () => errors++);
  const start = page.url();
  stage = "The live UI check did not finish with a complete scan. Check access and the installed build.";
  const summary = await inspectViewer(page);
  if (errors || page.url() !== start) throw Error();
  console.log("Live UI smoke passed", summary);
} catch {
  console.error("Live acceptance incomplete.", stage);
  process.exitCode = 1;
} finally {
  // On a connected browser close() disconnects this Playwright client only.
  await browser?.close();
}
