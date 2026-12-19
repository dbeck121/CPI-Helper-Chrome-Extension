// GPL-3.0. Rebuild the standalone extension from the exact upstream base.
// All Git operations are read-only. Do not pick up other worktrees or staged files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import JSZip from "../../lib/jszip/jszip.min.js";
import { checkManifest, createResults } from "../../.github/scripts/pr-check.mjs";
const base = "2778ea9";
const paths = ["manifest.json", "common", "css", "images", "lib", "plugins", "popup", "scripts", "whatsNew", "docs/LICENSE", "README.md", "SECURITY.md"];
const files = execFileSync("git", ["ls-tree", "-r", "--name-only", base, "--", ...paths], { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter((x) => !/^images\/v[1-4]\//.test(x));
const archive = await JSZip.loadAsync(execFileSync("git", ["archive", "--format=zip", base, "--", ...files], { maxBuffer: 40 * 1024 * 1024 }), { checkCRC32: true });
const assets = new Map();
for (const file of files) assets.set(file, await archive.file(file).async("nodebuffer"));
const original = assets.get("manifest.json").toString();
const manifest = JSON.parse(original),
  cs = manifest.content_scripts.find((s) => s.js?.includes("/plugins/enhancedPackageView.js"));
const entry = "plugins/iflowLayoutStudio";
cs.js.splice(cs.js.indexOf("/plugins/enhancedPackageView.js") + 1, 0, "/" + entry + ".js");
cs.css.push("/" + entry + ".css");
manifest.web_accessible_resources.find((e) => e.resources.includes("scripts/snippets-inject.js")).resources.push(entry + "-inject.js");
for (const ext of [".js", ".css", "-inject.js"]) assets.set(entry + ext, readFileSync(entry + ext));
assets.set("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n"));
for (const file of ["README.md", "whatsNew/whatsNewLog.js"]) {
  const text = assets.get(file).toString(),
    lines = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((x) => x.startsWith("- [Plugin] iFlow Layout Studio "));
  assert.equal(lines.length, 1);
  const first = text.indexOf("- [Info] Warning about look-alikes:");
  assert(first >= 0);
  assets.set(file, Buffer.from(text.slice(0, first) + lines[0] + "\n" + text.slice(first)));
}
execFileSync(process.execPath, ["--check"], { input: assets.get("whatsNew/whatsNewLog.js") });
const results = createResults();
checkManifest(original, assets.get("manifest.json").toString(), results);
console.log("Standalone manifest review", results.items);
assert.equal(results.items.length, 1);
assert.match(JSON.stringify(results.items), /web_accessible_resources/);
assert(!manifest.background);
assert.deepEqual(manifest.permissions, ["storage"]);
assert(!Array.from(assets.keys()).some((p) => /plugins\/(multiIflowManager|iflowDependencyViewer|iflowDiffViewer)/.test(p)));
mkdirSync("dist", { recursive: true });
async function pack() {
  const z = new JSZip();
  for (const [name, bytes] of [...assets].sort(([a], [b]) => (a < b ? -1 : 1))) z.file(name, bytes, { createFolders: false, date: new Date("2000-01-01T00:00:00Z") });
  return z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
const bytes = await pack();
assert(bytes.equals(await pack()));
const check = await JSZip.loadAsync(bytes, { checkCRC32: true });
assert.equal(Object.keys(check.files).length, assets.size);
for (const [name, expected] of assets) assert(expected.equals(await check.file(name).async("nodebuffer")), name);
for (const target of ["chromium", "firefox"]) {
  const file = "dist/iFlow-Layout-Studio-0.4.20-" + target + ".zip";
  writeFileSync(file, bytes);
  console.log(file, assets.size, "files", createHash("sha256").update(bytes).digest("hex"));
}
