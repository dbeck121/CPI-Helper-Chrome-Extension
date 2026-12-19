// Build a local unpacked preview and verify it against the actual ZIP.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import assert from "node:assert/strict";
import JSZip from "../../lib/jszip/jszip.min.js";

const source = readFileSync("plugins/iflowDependencyViewer.js", "utf8");
const version = source.match(/\bversion: "(\d+\.\d+\.\d+)"/)[1];
const name = "dist/CPI-Helper-iFlow-Dependency-Viewer-" + version;
const tracked = execFileSync("git", ["ls-files", "-z", "common", "css", "images", "lib", "plugins", "popup", "scripts", "whatsNew", "manifest.json", "docs/LICENSE", "README.md", "SECURITY.md"], { encoding: "utf8" })
  .split("\0")
  .filter((file) => file && !/^images\/v[1-4]\//.test(file));
const files = new Set([...tracked, "plugins/iflowDependencyViewer.js", "plugins/iflowDependencyViewer.css"]);
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
for (const group of manifest.content_scripts) {
  for (const path of [...group.js, ...group.css]) assert(files.has(path.replace(/^\//, "")), path);
}
const zip = new JSZip();
// Stable order and timestamp make the ZIP reproducible from the same bytes.
for (const file of [...files].sort()) zip.file(file, readFileSync(file), { createFolders: false, date: new Date("2000-01-01T00:00:00Z") });
mkdirSync("dist", { recursive: true });
writeFileSync(name + ".zip", await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
const packaged = await JSZip.loadAsync(readFileSync(name + ".zip"), { checkCRC32: true });
assert.equal(Object.keys(packaged.files).length, files.size);
for (const file of files) {
  const bytes = await packaged.file(file).async("nodebuffer");
  assert(bytes.equals(readFileSync(file)), file);
  mkdirSync(dirname(name + "/" + file), { recursive: true });
  writeFileSync(name + "/" + file, bytes);
}
console.log(name + ".zip", files.size, "verified files");
