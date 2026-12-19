// Load the real release artifact, never an independently rewritten manifest.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import JSZip from "../../lib/jszip/jszip.min.js";
import { build, names } from "../../.github/scripts/build-extension.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

export async function inspectPackage(directory, target, unpack) {
  const zip = await JSZip.loadAsync(readFileSync(join(directory, names[target])), { checkCRC32: true });
  const manifest = JSON.parse(await zip.file("manifest.json").async("string"));
  const source = JSON.parse(readFileSync(join(root, "manifest.json")));
  const worker = "plugins/multiIflowManager/worker.js";
  assert.deepEqual(source.background, { service_worker: worker });
  if (target === "firefox") source.background = { scripts: [worker] };
  assert.deepEqual(manifest, source);
  const files = Object.keys(zip.files);
  for (const file of files) {
    const entry = zip.files[file];
    assert.equal(entry.unsafeOriginalName, file);
    assert.match(file, /^(?:(?:common|css|images|lib|plugins|popup|scripts|whatsNew)\/[^\\:]+|README\.md|SECURITY\.md|manifest\.json|docs\/LICENSE)$/);
    assert(!file.split("/").some((part) => part.startsWith(".")));
    const content = await entry.async("nodebuffer");
    if (file !== "manifest.json") assert(content.equals(readFileSync(join(root, file))), "Stale file " + file);
    if (unpack) {
      mkdirSync(dirname(join(unpack, file)), { recursive: true });
      writeFileSync(join(unpack, file), content);
    }
  }
  for (const file of [worker, "docs/LICENSE", "plugins/multiIflowManager/ready.js", "plugins/multiIflowManager/ready.html", manifest.action.default_popup, ...Object.values(manifest.icons)]) assert(zip.file(file), "Missing " + file);
  for (const entry of manifest.content_scripts) {
    for (const file of [...(entry.js || []), ...(entry.css || [])]) assert(zip.file(file.replace(/^\//, "")), "Missing " + file);
  }
  for (const item of manifest.web_accessible_resources) {
    for (const path of item.resources) {
      const parts = path.split("*");
      assert(
        files.some((file) => (parts.length === 1 ? file === path : file.startsWith(parts[0]) && file.endsWith(parts[1]))),
        "Missing resource " + path
      );
    }
  }
  return files.sort();
}

export async function extensionDirectory(firefox = false) {
  const release = process.argv.includes("--release-layout") || process.argv.includes("--split-manifest") || process.env.MIM_RELEASE === "1";
  if (!release && !firefox) return root;
  const tmp = mkdtempSync(join(tmpdir(), "mim-distribution-"));
  process.once("exit", () => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const directory = release ? join(root, "dist") : tmp;
  const target = firefox ? "firefox" : "chromium";
  if (!release) await build(directory);
  assert(existsSync(join(directory, names[target])), "Run npm run build:extension before testing release ZIPs.");
  const unpack = join(tmp, "unpacked");
  await inspectPackage(directory, target, unpack);
  console.log("Verified and unpacked", names[target]);
  return unpack;
}
