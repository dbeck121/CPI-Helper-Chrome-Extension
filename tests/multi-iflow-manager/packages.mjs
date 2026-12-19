import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspectPackage } from "./distribution.mjs";
import { names } from "../../.github/scripts/build-extension.mjs";

const directory = fileURLToPath(new URL("../../dist/", import.meta.url));
const chromium = await inspectPackage(directory, "chromium");
const firefox = await inspectPackage(directory, "firefox");
assert.deepEqual(chromium, firefox);
// Release artifacts and store uploads must all select the current version.
// A reviewer ZIP or an older browser build may remain in a local dist directory.
const readWorkflow = (name) => readFileSync(new URL("../../.github/workflows/" + name + ".yml", import.meta.url), "utf8");
const workflow = readWorkflow("release");
const { version } = JSON.parse(readFileSync(new URL("../../manifest.json", import.meta.url)));
assert.match(workflow, /version: \$\{\{ steps\.version\.outputs\.version \}\}/);
assert(workflow.includes('echo "version=$VERSION" >> "$GITHUB_OUTPUT"'));
for (const [name, uploads] of [
  ["build", 1],
  ["release", 2],
]) {
  const source = readWorkflow(name);
  assert(!source.includes("dist/*"));
  const selected = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("dist/"))
    .map((path) => path.slice(5).replace("${{ env.VERSION }}", version));
  assert.deepEqual(selected, Array.from({ length: uploads }, () => Object.values(names)).flat(), name);
}
for (const [key, target] of [
  ["file-path", "chromium"],
  ["zip-path", "chromium"],
  ["xpi-path", "firefox"],
]) {
  const line = workflow.split("\n").find((line) => line.trim().startsWith(key + ":"));
  assert.equal(line.split("dist/").at(-1).trim().replace("${{ needs.release.outputs.version }}", version), names[target], key);
}
console.log(chromium.length, "matching assets per ZIP. Manifest, CRC, working tree contents, build uploads and exact store filenames verified.");
