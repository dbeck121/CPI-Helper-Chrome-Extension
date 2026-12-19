// Synthetic fixtures only. The browser context intercepts every HTTP request, including popups.
import { china, chinaShell } from "./china.mjs";
export const east = "https://sample.integrationsuite.cfapps.eu10.hana.ondemand.com";
export const west = "https://sample.integrationsuite.cfapps.us10.hana.ondemand.com";
export const overview = "/shell/monitoring/Overview";
const packages = [
  { Id: "Sales", Name: "Sales & Distribution" },
  { Id: "ERP", Name: "Finance" },
];
const designs = [
  ["Orders", "Order intake", "Sales"],
  ["Ship", "Shipment update", "Sales"],
  ["Refund", "Post refund", "ERP"],
  ["Invoice", "Invoice posting", "ERP"],
  ["Audit", "Audit <img src=x>", "ERP"],
].map(([Id, Name, PackageId]) => ({ Id, Name, PackageId, Version: "1.2.0" }));

function runtime(Id, Status = "STARTED") {
  return { Id, Type: "INTEGRATION_FLOW", Status, Version: "1.2.0", DeployedOn: "/Date(1521463557739)/" };
}

export function tenant() {
  const state = {
    runtime: new Map([runtime("Orders"), runtime("Refund"), runtime("Invoice", "ERROR"), runtime("Audit")].map((row) => [row.Id, row])),
    levels: new Map([
      ["Orders", "ERROR"],
      ["Refund", "INFO"],
      ["Audit", "TRACE"],
    ]),
    requests: [],
    writes: [],
    changes: [],
    unexpected: [],
    faults: {},
    tasks: new Map(),
    expectedErrors: new Set(),
    packages: structuredClone(packages),
    designs: structuredClone(designs),
  };
  const route = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = decodeURIComponent(url.pathname);
    const key = req.method() + " " + path;
    state.requests.push(key);
    const bad = () => {
      state.unexpected.push(key);
      return route.abort();
    };
    if (![east, west, china].includes(url.origin)) return bad();
    const send = (json) => route.fulfill({ json: { d: json } });
    const fault = state.faults[key];
    if (fault === "offline" || typeof fault === "number") state.expectedErrors.add(req.url());
    if (fault === "offline") return route.abort("internetdisconnected");
    if (typeof fault === "number") return route.fulfill({ status: fault });
    if (typeof fault === "function") return fault(route);
    if (url.origin === china) {
      const reply = chinaShell(route, state, path);
      if (reply) return reply;
    }
    if (path === overview)
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<!doctype html><html lang="en"><title>Offline SAP shell</title><body style="background:#f5f6f7"><strong style="font:600 14px Segoe UI;color:#345">OFFLINE DEMO · Synthetic tenant</strong></body></html>',
      });
    if (path.startsWith("/shell/monitoring/Artifacts/")) {
      const { artifact, edge } = JSON.parse(path.slice("/shell/monitoring/Artifacts/".length));
      if (edge?.runtimeLocationId !== "cloudintegration" || !state.levels.has(artifact)) return bad();
      // A monitor UI double, never an undocumented SAP API. Persist DOM changes in the test process.
      const level = state.levels.get(artifact);
      if (state.combo)
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><main>
        <span>Artifact ID:</span><b>${artifact}</b><label id="label">Log Level</label>
        <div role="combobox" aria-labelledby="label" aria-controls="levels"><span class="sapMSltLabel">${level}</span></div>
        <div role="listbox" id="levels" hidden><div role="option">Error</div><div role="option">Trace</div></div>
        <script>
          const choices = document.querySelector("#levels");
          document.querySelector("[role=combobox]").onclick = () => choices.hidden = false;
          choices.onclick = e => {
            const value = e.target.textContent.toUpperCase();
            document.querySelector(".sapMSltLabel").textContent = value;
            choices.hidden = true;
            window.recordLevel("${artifact}", value);
          };
        </script>
      </main>`,
        });
      const options = ["NONE", "ERROR", "INFO", "DEBUG", "TRACE"].map((v) => `<option ${level === v ? "selected" : ""}>${v}</option>`).join("");
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><main>
        <span>ID</span><b>${state.wrongId ? "Other" : artifact}</b>
        <label for="level">Log Level</label>
        <select id="level" ${state.readOnly === artifact ? "disabled" : ""}>${options}</select>
        <script>document.querySelector("select").onchange = e => window.recordLevel("${artifact}",e.target.value)</script>
      </main>`,
      });
    }
    if (path === "/favicon.ico") return route.fulfill({ status: 204 });
    if (path === "/odata/api/v1/MessageProcessingLogs/$count") return route.fulfill({ body: "0" });
    if (!path.startsWith("/api/v1/")) return bad();
    const resource = path.slice(8);
    if (req.method() === "GET") {
      if (!resource && req.headers()["x-csrf-token"] === "Fetch") return route.fulfill({ headers: { "x-csrf-token": "offline-only" }, body: "" });
      if (resource === "IntegrationPackages") {
        if (url.searchParams.has("$skiptoken")) return send({ results: state.packages.slice(1) });
        return send({ results: state.packages.slice(0, 1), __next: url.origin + path + "?$skiptoken=2" });
      }
      const pkg = resource.match(/^IntegrationPackages\('([^']+)'\)\/IntegrationDesigntimeArtifacts$/);
      if (pkg) return send({ results: state.designs.filter((row) => row.PackageId === pkg[1]) });
      if (resource === "IntegrationRuntimeArtifacts") return send({ results: [...state.runtime.values()] });
      const item = resource.match(/^IntegrationRuntimeArtifacts\('([^']+)'\)$/);
      if (item) {
        if (state.staleRuntime?.Id === item[1]) {
          const previous = state.staleRuntime;
          state.staleRuntime = null;
          return send(previous);
        }
        if (state.runtime.has(item[1])) return send(state.runtime.get(item[1]));
        state.expectedErrors.add(req.url());
        if (item[1] === "Ship") return route.fulfill({ status: 404, contentType: "application/atom+xml", body: '<error xmlns="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata"><code>Not Found</code><message xml:lang="en">Requested entity could not be found.</message></error>' });
        return route.fulfill({ status: 404, json: { error: { code: "Not Found", message: { value: "Requested entity could not be found." } } } });
      }
      const task = resource.match(/^BuildAndDeployStatus\(TaskId='([^']+)'\)$/);
      if (task && state.tasks.has(task[1])) {
        const entry = state.tasks.get(task[1]);
        const Status = entry.statuses.length > 1 ? entry.statuses.shift() : entry.statuses[0];
        if (Status === "SUCCESS") {
          if (state.delayPublication) state.staleRuntime = state.runtime.get(entry.id);
          state.runtime.set(entry.id, { ...runtime(entry.id, state.afterDeploy || "STARTED"), DeployedOn: "/Date(" + Date.now() + ")/" });
          if (!state.levels.has(entry.id)) state.levels.set(entry.id, "INFO");
        }
        return send({ TaskId: task[1], Status });
      }
      return bad();
    }
    if (req.headers()["x-csrf-token"] !== "offline-only") return bad();
    if (req.method() === "POST" && resource === "DeployIntegrationDesigntimeArtifact") {
      const id = url.searchParams.get("Id")?.match(/^'([^']+)'$/)?.[1];
      if (!state.designs.some((d) => d.Id === id && url.searchParams.get("Version") === "'" + d.Version + "'")) return bad();
      state.writes.push("Deploy " + id);
      const task = "task-" + state.writes.length;
      state.tasks.set(task, { id, statuses: [...(state.build?.[id] || ["SUCCESS"])] });
      return route.fulfill({ status: 202, body: task });
    }
    const item = resource.match(/^IntegrationRuntimeArtifacts\('([^']+)'\)$/);
    if (req.method() === "DELETE" && item) {
      state.writes.push("Undeploy " + item[1]);
      state.runtime.delete(item[1]);
      state.levels.delete(item[1]);
      return route.fulfill({ status: 202 });
    }
    return bad();
  };
  return { state, route };
}
