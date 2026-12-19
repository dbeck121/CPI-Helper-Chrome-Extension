// The unpacked manifest targets Chrome and Edge. Translate its one explicit
// background entry to an event page for Firefox. No extra permissions.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, lstatSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "../../lib/jszip/jszip.min.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file) => readFileSync(join(root, file));
const source = JSON.parse(read("manifest.json"));
const worker = source.background.service_worker;
assert.deepEqual(source.background, { service_worker: worker });
assert.match(source.version, /^\d+(\.\d+){1,3}$/);

export const names = Object.fromEntries(["chromium", "firefox"].map((target) => [target, "CPI_Helper_Extension_v" + source.version + "_" + target + ".zip"]));

function runtimeFiles() {
  // Use tracked runtime assets only. Include registered scripts and styles
  // as well so a checkout with a new plugin can be packaged before staging.
  const dirs = ["common", "css", "images", "lib", "plugins", "popup", "scripts", "whatsNew"];
  const tracked = execFileSync("git", ["ls-files", "-z", "--", ...dirs], { cwd: root, encoding: "utf8" });
  const paths = new Set(tracked.split("\0").filter((file) => file && !/^images\/v[1-4]\//.test(file)));
  for (const entry of source.content_scripts) {
    for (const file of [...(entry.js || []), ...(entry.css || [])]) paths.add(file.replace(/^\//, ""));
  }
  for (const file of ["README.md", "SECURITY.md", "docs/LICENSE", worker, "plugins/multiIflowManager/ready.html", "plugins/multiIflowManager/ready.js"]) paths.add(file);
  // Include newly registered plugin bridges before staging, without coupling
  // an independent package to another plugin's files.
  for (const group of source.web_accessible_resources || []) {
    for (const file of group.resources) if (/^plugins\/[A-Za-z0-9_-]+-inject\.js$/.test(file)) paths.add(file);
  }
  const assets = new Map();
  for (const path of [...paths].sort()) {
    assert(!path.startsWith("/") && !path.includes("\\") && !path.split("/").includes("..") && lstatSync(join(root, path)).isFile(), "Invalid asset " + path);
    assets.set(path, read(path));
  }
  return assets;
}

export async function build(directory) {
  const assets = runtimeFiles();
  mkdirSync(directory, { recursive: true });
  for (const [target, name] of Object.entries(names)) {
    const zip = new JSZip();
    const manifest = structuredClone(source);
    if (target === "firefox") manifest.background = { scripts: [worker] };
    const options = { createFolders: false, date: new Date("2000-01-01T00:00:00Z") };
    zip.file("manifest.json", JSON.stringify(manifest, null, 2) + "\n", options);
    for (const [file, data] of assets) zip.file(file, data, options);
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    writeFileSync(join(directory, name), bytes);
    console.log(name, bytes.length, "bytes,", assets.size + 1, "files");
  }
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build(join(root, "dist"));
