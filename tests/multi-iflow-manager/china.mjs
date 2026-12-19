// Integration Suite China uses the workspace catalog and localized SAPUI5 controls.
export const china = "https://sample.integrationsuite.cpi.cn20.apps.platform.sapcloud.cn";
export const ops = "/Operations/com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponent";
export function chinaShell(route, state, path) {
  const request = route.request();
  const query = new URL(request.url()).searchParams;
  if (path === "/api/1.0/user" && request.headers()["x-csrf-token"] === "Fetch") return route.fulfill({ headers: { "X-CSRF-Token": "offline-only" }, json: {} });
  if (path === ops + "sListCommand" && query.get("runtimeLocationId") === "cloudintegration") {
    if (!state.direct) {
      state.expectedErrors.add(request.url());
      return route.fulfill({ status: 404 });
    }
    const rows = Array.from(
      state.runtime.values(),
      (r) =>
        `<artifactInformations><type>INTEGRATION_FLOW</type><nodeType>IFLMAP</nodeType><runtimeLocationId>cloudintegration</runtimeLocationId><id>test-${r.Id}</id><symbolicName>${r.Id}</symbolicName><deployedOn>${r.DeployedOn}</deployedOn><version>${r.Version}</version><semanticState>${r.Status}</semanticState></artifactInformations>`
    );
    return route.fulfill({ body: "<com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentsListResponse>" + rows.join("") + "</com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentsListResponse>" });
  }
  if (path === ops + "DetailCommand" && query.get("runtimeLocationId") === "cloudintegration") {
    const id = query.get("artifactId").slice(5);
    const r = state.runtime.get(id);
    const level = state.levels.get(id);
    return route.fulfill({
      json: {
        artifactInformation: { id: "test-" + id, symbolicName: state.mismatch ? "other" : id, version: r.Version, nodeType: "IFLMAP", type: "INTEGRATION_FLOW", semanticState: r.Status, deployState: "DEPLOYED" },
        logConfiguration: { traceActive: level === "TRACE", debugActive: level === "DEBUG", logLevel: level === "TRACE" ? "INFO" : level },
      },
    });
  }
  if (path === ops + "SetMplLogLevelCommand" && request.method() === "POST" && request.headers()["x-csrf-token"] === "offline-only") {
    const { artifactSymbolicName: id, mplLogLevel: level, nodeType, runtimeLocationId } = request.postDataJSON();
    if (!state.runtime.has(id) || nodeType !== "IFLMAP" || runtimeLocationId !== "cloudintegration") throw Error("Unexpected target");
    state.changes.push([id, level]);
    if (!state.ignoreChange) state.levels.set(id, level);
    return route.fulfill({
      body: `<com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentSetMplLogLevelResponse><logConfiguration><logLevel>${state.badAck ? "NONE" : level}</logLevel><traceActive>${level === "TRACE"}</traceActive></logConfiguration></com.sap.it.op.tmn.commands.dashboard.webui.IntegrationComponentSetMplLogLevelResponse>`,
    });
  }
  if (path === "/api/v1/IntegrationPackages") {
    state.expectedErrors.add(route.request().url());
    return route.fulfill({ status: 404, json: { error: { code: "Not Found", message: { value: "Could not find an entity set or function import for 'IntegrationPackages'." } } } });
  }
  if (path === "/api/1.0/workspace/") return route.fulfill({ json: state.packages.map((p) => ({ technicalName: p.Id, id: "ws-" + p.Id, title: p.Name })) });
  if (path.startsWith("/api/1.0/workspace/ws-")) {
    const id = path.split("/")[4].slice(3);
    const flows = state.designs.filter((d) => d.PackageId === id);
    return route.fulfill({ json: [...flows.map((d) => ({ type: "IFlow", name: d.Name, tooltip: d.Id, semanticVersion: d.Version, lockInfo: { isLocked: !!d.locked } })), { type: "ScriptCollection" }] });
  }
  if (path.startsWith("/shell/design/contentpackage/")) {
    const pkg = path.split("/").at(-1);
    const items = state.designs.filter((d) => d.PackageId === pkg);
    if (!items.length) {
      state.unexpected.push(path);
      return route.abort();
    }
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><main>
        <table>${items.map((d) => `<tr><td><span class="sapMObjectIdentifierTitle">${d.Name.replaceAll("<", "&lt;")}</span></td><td>${d.Version}</td><td><button title="Actions" data-id="${d.Id}">…</button></td></tr>`).join("")}</table>
        <div class="sapMActionSheet" hidden><button>部署</button></div>
        <div role="dialog" hidden><span></span>Cloud Integration
          <input id="pkg--runtimeProfile-hiddenInput" type="hidden" value="${state.wrongProfile ? "other" : "iflmap"}">
          <button>部署</button><button class="cancel">取消</button>
        </div>
        <script>
          const sheet=document.querySelector(".sapMActionSheet"),dialog=document.querySelector("[role=dialog]");
          let id;
          document.querySelector("table").onmouseup=e=>{
            id=e.target.dataset.id;
            dialog.querySelector("span").textContent="部署 '"+e.target.closest("tr").querySelector("span").textContent+"' ";
            sheet.hidden=false;
          };
          sheet.querySelector("button").onmouseup=()=>{sheet.hidden=true;dialog.hidden=false};
          dialog.querySelector(".cancel").onmouseup=()=>{dialog.hidden=true};
          dialog.querySelector("button").onmouseup=async()=>{
            await window.recordDeploy(id);
            dialog.hidden=id!==${JSON.stringify(state.linger || "")};
          };
        </script></main>`,
    });
  }
  if (path.startsWith("/shell/monitoring/Artifacts/")) {
    const { artifact } = JSON.parse(path.slice("/shell/monitoring/Artifacts/".length));
    const item = state.designs.find((d) => d.Id === artifact);
    const level = state.levels.get(artifact);
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><main>
      <table><tr id="row-ARTIFACTS_TABLE-1" aria-selected="false"><td role="gridcell">${item.Name}</td></tr></table>
      <section id="ARTIFACTSDETAILS_OBJECTPAGELAYOUT">
      <span class="sapMLabel">标识</span><span id="actual">Other</span>
      <span class="sapMLabel">版本</span><span>${item.Version}</span>
      <a href="/shell/design/contentpackage/${item.PackageId}/integrationflows/${item.Id}">导航到部件编辑器</a>
      <div id="selLogLevel"><div role="combobox">${level}</div><input id="selLogLevel-hiddenInput" type="hidden" aria-readonly="true" value="${level}"></div>
      <ul hidden id="choices"><li role="option">信息</li><li role="option">跟踪</li></ul>
      </section>
      <script>
        history.replaceState({}, "", "/shell/monitoring/Artifacts/"+encodeURIComponent(JSON.stringify({artifact:"${artifact}"})));
        const cell=document.querySelector("td");
        cell.onmouseup=()=>{cell.parentElement.setAttribute("aria-selected","true");document.querySelector("#actual").textContent="${artifact}"};
        const choices=document.querySelector("#choices");
        document.querySelector("#selLogLevel").onmouseup=()=>{
          document.querySelector('[role=combobox]').setAttribute("aria-controls","choices");
          choices.hidden=false;
        };
        choices.onmouseup=e=>{
          if(document.querySelector("#actual").textContent!=="${artifact}")throw Error("wrong selection");
          const next = e.target.textContent==="跟踪"?"TRACE":"INFO";
          document.querySelector("input").value=next;
          choices.hidden=true;
          const dialog=document.createElement("div");
          dialog.setAttribute("role","alertdialog");
          dialog.textContent="变更日志级别 是否确定要将日志级别从 '" + ("${level}"==="TRACE"?"跟踪":"信息") + "' 更改为 '"+e.target.textContent+"'？";
          const button=document.createElement("button");
          button.textContent="更改";
          button.onmouseup=()=>{window.recordLevel("${artifact}",next);dialog.remove()};
          dialog.append(button);
          document.body.append(dialog);
        };
      </script>
      </main>`,
    });
  }
}
