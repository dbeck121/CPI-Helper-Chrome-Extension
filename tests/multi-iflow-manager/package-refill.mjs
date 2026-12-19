// Six independent packages. Page preparation may overlap startup, but a
// prepared page must not receive a deployment before a slot is released.
import { expect } from "@playwright/test";
import { launch } from "./browser.mjs";
import { china } from "./china.mjs";
import { overview } from "./tenant.mjs";

const { context, page, state, errors, id } = await launch();
try {
  const keys = Array.from({ length: 6 }, (_, i) => "Wave" + i);
  for (const key of keys) {
    state.packages.push({ Id: key, Name: key });
    state.designs.push({ Id: key, Name: key, PackageId: key, Version: "1.0.0" });
  }
  await page.goto("chrome-extension://" + id + "/popup/popup.html");
  await page.evaluate(() => chrome.storage.sync.set({ "multiIflowManager---isActive": true }));
  await page.goto(china + overview);
  await page.locator("#cpiHelperToolbarPlugin--multiIflowManager").click({ timeout: 15000 });
  const modal = page.locator(".multiIflowManager");
  const button = (name) => modal.getByRole("button", { name, exact: true });
  const status = modal.getByRole("status");
  for (const key of keys) await modal.getByLabel("Select " + key, { exact: true }).check();
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/multiIflowManager/worker.js"));
  await worker.evaluate(() => {
    globalThis.audit = { ready: 0, interruptions: 0 };
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name === "multiIflowManager:agent") audit.ready++;
    });
    chrome.tabs.onActivated.addListener(() => audit.interruptions++);
    chrome.windows.onCreated.addListener(() => audit.interruptions++);
  });
  const audit = () => worker.evaluate(() => globalThis.audit);
  const starts = modal.locator("tbody tr").filter({ hasText: "Waiting for start…" });
  const submitted = [];
  state.onSubmit = () => submitted.push(Date.now());
  state.holdStarts = true;
  async function holdFirstWave(expected) {
    state.serial = [];
    await button("Deploy").click();
    await modal.locator(".approve").click();
    await expect(starts).toHaveCount(3, { timeout: 15000 });
    await expect.poll(async () => (await audit()).ready, { timeout: 8500 }).toBe(expected);
    expect([...state.serial].sort()).toEqual(keys.slice(0, 3));
    await expect(status).toContainText(expected <= 12 ? "3 queued" : "1 queued");
  }
  const release = () => {
    for (const key of state.serial) state.runtime.get(key).Status = "STARTED";
  };
  await holdFirstWave(6);
  let verified;
  const first = state.serial[0];
  context.on("response", (response) => {
    if (!verified && state.runtime.get(first).Status === "STARTED" && decodeURIComponent(response.url()).includes("IntegrationRuntimeArtifacts('" + first + "')")) verified = Date.now();
  });
  state.runtime.get(first).Status = "STARTED";
  await expect.poll(() => state.serial.length, { timeout: 10000 }).toBe(4);
  await expect(status).toContainText("2 queued");
  expect(verified).toBeDefined();
  console.log("First STARTED response to next submission (ms)", submitted[3] - verified);
  await button("Stop queue").click();
  // The two prepared tabs should disappear before we release the pending starts.
  await expect.poll(() => context.pages().length).toBe(1);
  release();
  await expect(status).toContainText("4 succeeded · 0 failed · 0 unconfirmed · 2 stopped", { timeout: 10000 });
  await expect.poll(() => context.pages().length).toBe(1);
  expect(state.serial).toHaveLength(4);
  expect(new Set(state.serial).size).toBe(4);

  await holdFirstWave(12);
  // Change only the server's design version after the second wave's DOM loaded.
  state.designs.find((d) => d.Id === keys[4]).Version = "2.0.0";
  state.holdStarts = false;
  release();
  await expect(status).toContainText("5 succeeded · 1 failed · 0 unconfirmed · 0 stopped", { timeout: 10000 });
  await expect(modal.locator("tbody tr").filter({ hasText: keys[4] })).toContainText("Design changed");
  await expect.poll(() => context.pages().length).toBe(1);
  expect([...state.serial].sort()).toEqual(keys.filter((key) => key !== keys[4]));
  expect(await audit()).toEqual({ ready: 12, interruptions: 0 });
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
  console.log("Two waves, stop, changed version and cleanup verified.");

  // Keep a confirmation open on a successful deployment. Its page must be
  // discarded. A fresh page may load, but must not submit the next row yet.
  await button("Clear").click();
  const repeat = keys.slice(0, 4);
  state.designs.find((d) => d.Id === repeat[3]).PackageId = repeat[1];
  state.linger = repeat[1];
  await button("Refresh").click();
  for (const key of repeat) await modal.getByLabel("Select " + key, { exact: true }).check();
  state.holdStarts = true;
  await holdFirstWave(16);
  await button("Stop queue").click();
  await expect.poll(() => context.pages().length).toBe(1);
  release();
  await expect(status).toContainText("3 succeeded · 0 failed · 0 unconfirmed · 1 stopped", { timeout: 10000 });
  expect(state.serial).toHaveLength(3);
  await holdFirstWave(20);
  state.holdStarts = false;
  release();
  await expect(status).toContainText("4 succeeded · 0 failed · 0 unconfirmed · 0 stopped", { timeout: 10000 });
  await expect.poll(() => context.pages().length).toBe(1);
  expect(state.serial[3]).toBe(repeat[3]);
  expect(await audit()).toEqual({ ready: 20, interruptions: 0 });
  expect(errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
  console.log("Same-package replacement prepared before STARTED. Stop and release verified.");
} finally {
  await context.close();
}
