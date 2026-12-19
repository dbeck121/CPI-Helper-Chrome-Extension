// Node 22+. Temporary Firefox profile only. Use a baseline to identify upstream diagnostics.
import { firefox, expect } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function install(profile, path) {
  const server = JSON.parse(await readFile(join(profile, "WebDriverBiDiServer.json"), "utf8"));
  expect(server.ws_host).toBe("127.0.0.1");
  const socket = new WebSocket("ws://127.0.0.1:" + server.ws_port + "/session");
  const timeout = setTimeout(() => socket.close(), 20000);
  let id = 0;
  function command(method, params) {
    return new Promise((resolve, reject) => {
      socket.onclose = () => reject(Error("Firefox test connection closed"));
      socket.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id !== id) return;
        if (reply.type === "error") reject(Error(reply.message));
        else resolve(reply.result);
      };
      socket.send(JSON.stringify({ id: ++id, method, params }));
    });
  }
  try {
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(Error("Unable to start Firefox test session"));
    });
    await command("session.new", { capabilities: {} });
    const installed = await command("webExtension.install", { extensionData: { type: "path", path } });
    expect(installed.extension).toBe("cpi_helper@dbeck121");
    console.log("Local CPI Helper installed");
  } finally {
    clearTimeout(timeout);
    socket.close();
  }
}

export async function launchFirefox(path, viewport, baseline = false) {
  const profile = await mkdtemp(join(tmpdir(), "dependency-firefox-"));
  let context;
  const close = async () => {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  };
  const errors = new Set();
  const normalize = (s) => s.replace(/(moz|chrome)-extension:\/\/[a-f0-9-]+\//g, "$1-extension://test/");
  try {
    if (baseline) {
      path = join(profile, "upstream.xpi");
      execFileSync("git", ["archive", "--format=zip", "--output=" + path, "2778ea9", "manifest.json", "common", "css", "images", "lib", "plugins", "popup", "scripts", "whatsNew", "docs/LICENSE"]);
    }
    context = await firefox.launchPersistentContext(profile, { headless: true, viewport, args: ["--remote-debugging-port=0"] });
    context.on("weberror", (e) => errors.add(normalize(e.error().message)));
    context.on("console", (m) => {
      if (m.type() === "error") errors.add(normalize(m.text()));
    });
    await install(profile, path);
    return { context, close, errors, normalize };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function baselineErrors(origin, overview, viewport) {
  const base = await launchFirefox(null, viewport, true);
  try {
    await base.context.route(/^https?:/, (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      return url.pathname === overview ? route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><body>Test shell</body>" }) : route.fulfill({ body: "0" });
    });
    const page = base.context.pages()[0];
    await page.goto(origin + overview);
    await page.locator("#__more_plugins").click({ timeout: 15000 });
    await expect(page.locator("#cpiHelper_popup_plugins")).toBeVisible();
    // The dialog can be visible before Firefox tries the first icon URL.
    // Finish the real upstream font load before comparing complete diagnostics.
    const loaded = await page.evaluate(async () => {
      const faces = await document.fonts.load('16px "cpih-icons"');
      await document.fonts.ready;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return faces.some((face) => face.status === "loaded");
    });
    expect(loaded).toBe(true);
    console.log("Firefox baseline", [...base.errors]);
    return base.errors;
  } finally {
    await base.close();
  }
}
