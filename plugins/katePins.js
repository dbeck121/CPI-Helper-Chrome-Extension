(() => {
  const limit = 5;
  const companionId = "gejinkcpkamobblbocobkhgpfilbmilo";
  const companionStoreUrl = `https://chromewebstore.google.com/detail/${companionId}`;
  let openWindow;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, className) {
    const node = element("button", text, className);
    node.type = "button";
    return node;
  }

  function splitIcon(expanded, download = false) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("katePinsIcon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", download ? "M12 3v12 M8 11l4 4 4-4 M4 16v4h16v-4" : expanded
      ? "M3 5h18v14H3z M9 5v14 M12 12h6 M15 9l3 3-3 3"
      : "M3 5h18v14H3z M9 5v14 M12 12h6 M15 9l-3 3 3 3");
    svg.append(path);
    return svg;
  }

  function safeTarget(url) {
    if (url.origin !== location.origin) return null;
    const sensitive = /(?:^|[?&#;])(?:code|state|access_token|id_token|refresh_token|token|password|api[_-]?key|session(?:id)?|samlresponse|relaystate|sap-contextid|signature)(?:=|&|$)/i;
    const target = url.pathname + url.search + url.hash;
    if (!/^\/(shell|itspaces)(?:\/|$)/.test(url.pathname) || sensitive.test(target.replace(/%([a-f0-9]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))))) {
      return null;
    }
    return target;
  }

  function currentTarget() {
    return safeTarget(new URL(location.href));
  }

  function pinLink(pin, title) {
    const url = typeof pin.target === "string" && URL.canParse(pin.target, location.origin)
      ? new URL(pin.target, location.origin)
      : null;
    if (!url || !safeTarget(url)) return element("span", title);
    const link = element("a", title);
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function meaningfulName(text) {
    const title = text?.trim().replace(/\s+/g, " ");
    return title && !/^(?:SAP )?(?:Cloud Integration|Integration Suite|CPI view)$/i.test(title) ? title : "";
  }

  function nameFromTarget(target) {
    const url = new URL(target || location.href, location.origin);
    const segments = (url.hash.startsWith("#/") ? url.hash.slice(1).split("?")[0] : url.pathname)
      .split("/").filter((part) => /^[a-z][a-z0-9._ -]*$/i.test(part));
    const section = segments.at(-2)?.toLowerCase();
    const page = segments.at(-1);
    if (!page || /^(shell|itspaces)$/i.test(page)) return "CPI view";
    if (/^apis?$/i.test(page) && section === "discover") return "Discover APIs";
    if (/^artifacts$/i.test(page) && section === "monitoring") return "Manage Integration Content";
    return page.replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[._-]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
  }

  function suggestedName(target) {
    const headings = document.querySelectorAll("h1, h2, [role='heading'][aria-level='1'], [role='heading'][aria-level='2']");
    for (const heading of headings) {
      if (!heading.getClientRects().length || heading.closest(".katePins, [aria-hidden='true']")) continue;
      const title = meaningfulName(heading.textContent);
      if (title) return title;
    }
    return meaningfulName(document.title) || nameFromTarget(target);
  }

  function addMoveHandle(panel, handle) {
    handle.title = "Drag to move";
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-label", "Move pins panel");
    const style = element("style");
    const selector = ".katePins";
    function paint() {
      style.textContent = `${selector} {
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 9999;
        box-sizing: border-box;
        padding: 0;
        min-width: 220px;
        max-width: calc(100vw - 8px);
        border: 1px solid var(--sapGroup_ContentBorderColor, #b7c5d3);
        border-radius: 10px;
        color: var(--sapTextColor, #1d2d3e);
        background: color-mix(in srgb, var(--sapGroup_ContentBackground, #fff) 80%, transparent);
        backdrop-filter: blur(3px);
        box-shadow: var(--sapContent_Shadow2, 0 4px 16px rgba(0, 0, 0, .18));
        font-family: var(--sapFontFamily, '72', Arial, sans-serif);
        overflow: auto;
        max-height: calc(100vh - 8px);
        translate: ${offsetX}px ${offsetY}px;
      }
      .katePinsGrip {
        display: flex;
        align-items: center;
        gap: 7px;
        min-height: 28px;
        padding: 5px 36px 5px 8px;
        background: color-mix(in srgb, var(--cpi-custom-color, #1d83c4) 90%, transparent);
        color: var(--cpi-text-color, #1d2d3e);
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      .katePinsGrip:focus-visible, .katePinsCollapse:focus-visible {
        outline: 2px solid var(--sapContent_FocusColor, #0070f2);
        outline-offset: -2px;
      }
      .katePinsDots {
        width: 16px;
        height: 12px;
        flex: none;
        background: radial-gradient(circle, currentColor 1.1px, transparent 1.5px) 0 0 / 6px 6px;
        opacity: .65;
      }
      .katePinsTitle {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: 0;
        font-size: 13px;
        white-space: nowrap;
      }
      .katePinsCompact {
        display: flex;
        align-items: center;
        gap: 3px;
        padding: 2px 4px;
        width: max-content;
        min-width: 0;
      }
      .katePinsCompact .katePinsGrip {
        box-sizing: border-box;
        flex: 0 0 24px;
        height: 26px;
        min-height: 0;
        justify-content: center;
        padding: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--sapContent_IconColor, #556b82);
      }
      .katePinsCompact .katePinsClose {
        position: static !important;
        order: 4;
        display: grid;
        place-items: center;
        flex: 0 0 26px;
        width: 26px;
        height: 26px;
        padding: 0 !important;
        margin: 0;
      }
      .katePinsCompact .katePinsTitle { display: none; }
      .katePinsCompactSummary:not([hidden]) {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 26px;
        padding: 0 3px;
      }
      .katePins button.katePinsCollapse {
        display: grid;
        place-items: center;
        width: 100%;
        height: 26px;
        padding: 0;
        font-family: inherit;
        font-size: 17px;
        line-height: 1;
        border: 0;
        border-top: 1px solid var(--sapGroup_ContentBorderColor, #e5e5e5);
        border-radius: 0 0 8px 8px;
        background: transparent;
        color: var(--sapContent_IconColor, #556b82);
        cursor: pointer;
      }
      .katePinsCollapseIcon {
        display: block;
        transform: rotate(90deg);
      }
      .katePins button.katePinsCollapse:hover {
        background: var(--sapButton_Lite_Hover_Background, rgba(0, 100, 217, .08));
      }
      .katePins.katePinsCompact button.katePinsCollapse {
        align-self: center;
        width: 26px;
        box-sizing: border-box;
        border: 0;
        border-radius: 4px;
      }
      .katePinsHeaderBadge:not([hidden]) {
        display: inline-grid;
        place-items: center;
        flex: 0 0 18px;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: var(--sapNeutralBackground, #edf2f7);
        color: var(--sapContent_LabelColor, #536983);
        font-size: 11px;
        line-height: 1;
      }
      .katePinsLogo {
        width: 18px;
        height: 18px;
        object-fit: contain;
      }
      .katePinsWorkspace:not([hidden]) {
        resize: both;
        overflow: auto;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        width: min(296px, calc(100vw - 40px));
        min-width: min(220px, calc(100vw - 40px));
        min-height: 0;
        padding: 7px 10px 2px;
        max-width: calc(100vw - 40px);
        max-height: calc(100vh - 54px);
      }
      .katePinsCount {
        display: flex;
        align-items: center;
        gap: 7px;
        margin: 0;
        font-size: 13px;
      }
      .katePinsBadge {
        padding: 2px 6px;
        border-radius: 10px;
        background: var(--sapNeutralBackground, #edf2f7);
        color: var(--sapContent_LabelColor, #536983);
        font-size: 10px;
        font-weight: 600;
      }
      .katePinsForm {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 0 4px 4px 2px;
      }
      .katePins button.katePinsIconButton {
        display: inline-grid;
        place-items: center;
        box-sizing: border-box;
        flex: 0 0 28px;
        width: 28px;
        min-width: 28px;
        height: 28px;
        min-height: 28px;
        margin: 0;
        padding: 0;
        line-height: 1;
      }
      .katePinsIcon {
        width: 15px;
        height: 15px;
        display: block;
      }
      .katePinsList {
        display: flex;
        flex-direction: column;
        gap: 3px;
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .katePinsList li {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        min-height: 34px;
        padding: 2px 3px 2px 9px;
        border: 1px solid transparent;
        border-radius: 6px;
      }
      .katePinsList li.katePinsActive {
        background: var(--sapList_SelectionBackgroundColor, #eef5ff);
      }
      .katePinsList a {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        text-decoration: none;
        color: var(--sapLinkColor, #193b60);
        font-size: 12px;
      }
      .katePinsRenameInput {
        box-sizing: border-box;
        flex: 1;
        min-width: 0;
        height: 28px;
        padding: 3px 6px;
        font: inherit;
        font-size: 12px;
        color: var(--sapTextColor, #1d2d3e);
        background: var(--sapField_Background, #fff);
        border: 1px solid var(--sapField_Focus_BorderColor, #0064d9);
        border-radius: 4px;
      }
      .katePinsList a[aria-current="true"] { font-weight: 600; }
      .katePinsList a:hover, .katePinsList a:focus-visible { text-decoration: underline; }
      .katePins .katePinsList button { color: var(--sapContent_LabelColor, #46627e); }
      .katePinsActions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .katePinsDetail[hidden], .katePinsStatus:empty { display: none; }
      .katePinsStatus { margin: 3px 0; font-size: 12px; }
`;
    }
    let offsetX = 0;
    let offsetY = 0;
    let drag = null;

    function move(dx, dy) {
      const rect = panel.getBoundingClientRect();
      const clamp = (delta, lower, upper) => lower <= upper
        ? Math.min(Math.max(delta, lower), upper) : 0;
      offsetX += clamp(dx, 4 - rect.left, window.innerWidth - 4 - rect.right);
      offsetY += clamp(dy, 4 - rect.top, window.innerHeight - 4 - rect.bottom);
      paint();
    }

    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || drag) return;
      handle.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      handle.style.cursor = "grabbing";
    });
    handle.addEventListener("pointermove", (event) => {
      if (drag?.id !== event.pointerId) return;
      move(event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
    });
    handle.addEventListener("lostpointercapture", () => {
      drag = null;
      handle.style.cursor = "grab";
    });
    handle.addEventListener("keydown", (event) => {
      const directions = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
      if (!Object.hasOwn(directions, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      move(...directions[event.key]);
    });
    paint();
    panel.append(style);
    return move;
  }

  function canOfferSplitView() {
    const ua = navigator.userAgent;
    if (/Mobile|OPR\/|Vivaldi\//.test(ua)) return false;

    const brands = navigator.userAgentData?.brands;
    const supportedBrands = ["Google Chrome", "Microsoft Edge", "Brave"];
    if (brands?.some(({ brand, version }) => supportedBrands.includes(brand) && Number(version) >= 155)) {
      return true;
    }

    const chromiumVersion = Number(ua.match(/\bChrome\/(\d+)/)?.[1]);
    return chromiumVersion >= 155 && (/\bEdg\//.test(ua) || Boolean(navigator.brave) || !brands);
  }

  function attachSplit(list, status, signal) {
    const detail = element("span", "", "katePinsDetail");
    detail.id = "katePinsDetail";
    detail.hidden = true;
    const splitToggle = button("", "ui mini compact button katePinsIconButton");
    let splitState = "idle";
    let activeUrl = null;
    let companionAvailable = false;
    let openingPin = false;
    detail.append(splitToggle);
    if (!canOfferSplitView()) return { control: detail, updateLinks() {} };

    function setCompanionAvailable(available, state, url) {
      companionAvailable = available;
      detail.hidden = false;
      setSplitState(available ? state : "idle", url);
    }

    async function sendSplit(action, url) {
      try {
        return await chrome.runtime.sendMessage(companionId, { type: "katePinsSplit", action, url });
      } catch {
        return { ok: false, code: "missing" };
      }
    }

    function updateLinks() {
      for (const link of list.querySelectorAll("li > a")) {
        const row = link.parentElement;
        link.title = companionAvailable ? "Open in split view" : "Open in new tab";
        const active = splitState === "expanded" && link.href === activeUrl;
        row.classList.toggle("katePinsActive", active);
        if (active) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      }
    }

    function setSplitState(state, url = activeUrl) {
      splitState = state;
      activeUrl = state === "idle" ? null : url;
      updateLinks();
      if (!companionAvailable) {
        splitToggle.disabled = false;
        splitToggle.replaceChildren(splitIcon(false, true));
        splitToggle.title = "Install Split View";
        splitToggle.setAttribute("aria-label", "Install Split View");
        splitToggle.removeAttribute("aria-expanded");
        return;
      }
      const expanded = state === "expanded";
      const idle = state !== "expanded" && state !== "collapsed";
      const label = idle ? "Open a pin first" : expanded ? "Collapse split" : "Expand split";
      splitToggle.disabled = idle;
      splitToggle.replaceChildren(splitIcon(expanded));
      splitToggle.title = label;
      splitToggle.setAttribute("aria-label", label);
      splitToggle.setAttribute("aria-expanded", String(expanded));
    }

    async function splitAction(action, url) {
      status.textContent = "";
      const result = await sendSplit(action, url);
      if (signal.aborted) return result;
      if (result?.code === "missing") {
        setCompanionAvailable(false);
        if (action === "open") return result;
      }
      if (result?.ok) {
        setSplitState(result.state, result.activeUrl ?? url ?? activeUrl);
        return result;
      }
      const messages = {
        missing: "Install KaTe Pins – Split View to open pins on the right.",
        unsupported: "Automatic Split View is unavailable in this browser.",
        "already-split": "End the existing Chrome split first.",
        "no-split": "No KaTe split to restore. Choose a pin.",
        "right-not-ready": "The right SAP tab did not respond. Try again.",
        editing: "Save or cancel changes in the right SAP tab first.",
        "tab-layout": "The tabs must be in the same Chrome tab group.",
      };
      status.textContent = messages[result?.code] || "Could not change Split View.";
      if (result?.code === "no-split") setSplitState("idle");
      return result;
    }

    splitToggle.addEventListener("click", async () => {
      if (!companionAvailable) {
        window.open(companionStoreUrl, "_blank", "noopener,noreferrer");
        return;
      }
      if (splitToggle.disabled) return;
      splitToggle.disabled = true;
      try {
        await splitAction(splitState === "expanded" ? "collapse" : "expand");
      } finally {
        splitToggle.disabled = companionAvailable && splitState !== "expanded" && splitState !== "collapsed";
      }
    });

    list.addEventListener("click", async (event) => {
      const link = event.target.closest("li > a");
      if (!link || !companionAvailable || event.button !== 0 || event.metaKey ||
          event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
      event.preventDefault();
      if (openingPin) return;
      openingPin = true;
      try {
        const result = await splitAction("open", link.href);
        if (!signal.aborted && result?.code === "missing") link.click();
      } finally {
        openingPin = false;
      }
    });

    void sendSplit("status").then((result) => {
      if (!signal.aborted && result?.code !== "unsupported") {
        setCompanionAvailable(result?.ok === true, result?.state, result?.activeUrl);
      }
    });

    return { control: detail, updateLinks };
  }

  function renderPins(dismiss, signal) {
    const key = `katePins:${location.origin}`;
    const panel = element("div", "", "katePins");
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "KaTe Pins");
    const header = element("div", "", "katePinsGrip");
    const dots = element("span", "", "katePinsDots");
    dots.setAttribute("aria-hidden", "true");
    const title = element("h2", "", "katePinsTitle");
    const logo = element("img", "", "katePinsLogo");
    logo.src = chrome.runtime.getURL("images/plugin_logos/kate.png");
    logo.alt = "";
    const headerBadge = element("span", "", "katePinsHeaderBadge");
    headerBadge.hidden = true;
    title.append(logo, element("span", "KaTe · Pins"));
    header.append(dots, title);
    const compactSummary = element("div", "", "katePinsCompactSummary");
    compactSummary.hidden = true;
    compactSummary.append(logo.cloneNode(), headerBadge);
    const count = element("h3", "Pins", "katePinsCount");
    const countBadge = element("span", "", "katePinsBadge");
    count.append(countBadge);
    const close = button("×", "katePinsClose");
    Object.assign(close.style, {
      position: "absolute",
      top: "4px",
      right: "6px",
      fontSize: "16px",
      lineHeight: "1",
    });
    close.style.setProperty("padding", "4px 6px", "important");
    close.style.setProperty("border", "0", "important");
    close.style.setProperty("background", "transparent", "important");
    close.title = "Close pins";
    close.setAttribute("aria-label", "Close pins");
    close.addEventListener("click", () => {
      dismiss();
      document.getElementById("cpiHelperToolbarPlugin--katePins")?.focus();
    });
    const form = element("form", "", "katePinsForm");
    const add = button("", "ui mini compact button katePinsIconButton");
    add.type = "submit";
    const pinIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    pinIcon.classList.add("katePinsIcon");
    pinIcon.setAttribute("viewBox", "0 0 24 24");
    pinIcon.setAttribute("fill", "none");
    pinIcon.setAttribute("stroke", "currentColor");
    pinIcon.setAttribute("stroke-width", "1.7");
    pinIcon.setAttribute("aria-hidden", "true");
    const pinPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    pinPath.setAttribute("d", "m15 3 6 6-4 1-4 5-1 4-7-7 4-1 5-4Z M8 16l-5 5");
    pinIcon.append(pinPath);
    add.append(pinIcon);
    let displayedPins = [];
    let pending = true;

    function updatePinButton() {
      const target = currentTarget();
      const pinned = target !== null && displayedPins.some((item) => item.target === target);
      const label = pinned ? "Already pinned" : target ? "Pin current view" : "This view cannot be pinned";
      add.title = label;
      add.setAttribute("aria-label", label);
      add.disabled = pending || pinned || target === null;
    }

    add.disabled = true;
    window.navigation?.addEventListener("currententrychange", updatePinButton, { signal });
    window.addEventListener("popstate", updatePinButton, { signal });
    window.addEventListener("hashchange", updatePinButton, { signal });

    const status = element("p", "", "katePinsStatus");
    status.setAttribute("role", "status");
    const list = element("ul", "", "katePinsList");
    let cancelRename;
    const split = attachSplit(list, status, signal);
    const workspace = element("div", "", "katePinsWorkspace");
    workspace.id = "katePinsWorkspace";
    const collapse = button("", "katePinsCollapse");
    const collapseIcon = element("span", "«", "katePinsCollapseIcon");
    collapseIcon.setAttribute("aria-hidden", "true");
    collapse.append(collapseIcon);
    collapse.title = "Collapse pins";
    collapse.setAttribute("aria-controls", workspace.id);
    collapse.setAttribute("aria-expanded", "true");
    collapse.setAttribute("aria-label", "Collapse pins");
    collapse.addEventListener("click", () => {
      workspace.hidden = !workspace.hidden;
      compactSummary.hidden = !workspace.hidden;
      headerBadge.hidden = !workspace.hidden;
      panel.classList.toggle("katePinsCompact", workspace.hidden);
      collapseIcon.textContent = workspace.hidden ? "»" : "«";
      collapse.title = workspace.hidden ? "Expand pins" : "Collapse pins";
      collapse.setAttribute("aria-expanded", String(!workspace.hidden));
      collapse.setAttribute("aria-label", collapse.title);
      move(0, 0);
    });

    const actions = element("div", "", "katePinsActions");
    actions.append(add, split.control);
    form.append(count, actions);
    const move = addMoveHandle(panel, header);
    workspace.append(form, list, status);
    panel.append(header, close, workspace, compactSummary, collapse);

    async function readPins() {
      const stored = (await chrome.storage.local.get(key))[key];
      return Array.isArray(stored) ? stored : [];
    }

    async function run(action) {
      pending = true;
      updatePinButton();
      status.textContent = "";
      try {
        await action();
      } catch {
        status.textContent = "Could not access pins.";
      } finally {
        pending = false;
        updatePinButton();
      }
    }

    function show(pins) {
      displayedPins = pins;
      updatePinButton();
      countBadge.textContent = `${pins.length} / ${limit}`;
      headerBadge.textContent = String(pins.length);
      headerBadge.setAttribute("aria-label", `${pins.length} pinned views`);
      cancelRename = undefined;
      list.replaceChildren();
      if (!pins.length) list.append(element("li", "No pinned views."));
      for (const pin of pins) {
        const row = element("li");
        const title = meaningfulName(pin.name) || nameFromTarget(pin.target);
        const rename = button("✎", "ui mini compact button katePinsIconButton");
        rename.title = "Rename pin";
        rename.setAttribute("aria-label", `Rename pin: ${title}`);
        rename.addEventListener("click", () => {
          cancelRename?.();
          const input = element("input", "", "katePinsRenameInput");
          input.type = "text";
          input.maxLength = 100;
          input.value = title;
          input.setAttribute("aria-label", "Pin name");
          const save = button("✓", "ui mini compact button katePinsIconButton");
          save.title = "Save pin name";
          save.setAttribute("aria-label", save.title);
          const cancel = button("×", "ui mini compact button katePinsIconButton");
          cancel.title = "Cancel rename";
          cancel.setAttribute("aria-label", cancel.title);
          const restore = (focus = false) => {
            row.replaceChildren(link, rename, remove);
            split.updateLinks();
            if (cancelRename === restore) cancelRename = undefined;
            if (focus) rename.focus();
          };
          cancelRename = restore;
          cancel.addEventListener("click", () => restore(true));
          async function commit() {
            if (save.disabled) return;
            const value = input.value.trim().slice(0, 100);
            if (!value) {
              input.setCustomValidity("Enter a pin name.");
              input.reportValidity();
              return;
            }
            if (value === title) {
              restore(true);
              return;
            }
            save.disabled = true;
            cancel.disabled = true;
            input.readOnly = true;
            try {
              await run(async () => {
                const pins = await readPins();
                const updated = pins.map((item) => item.target === pin.target ? { ...item, name: value } : item);
                await chrome.storage.local.set({ [key]: updated });
                show(updated);
                Array.from(list.querySelectorAll("li > a")).find((item) => item.href === link.href)?.focus();
              });
            } finally {
              save.disabled = false;
              cancel.disabled = false;
              input.readOnly = false;
            }
          }
          input.addEventListener("input", () => input.setCustomValidity(""));
          input.addEventListener("keydown", (event) => {
            if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Enter") void commit();
            else if (!save.disabled) restore(true);
          });
          save.addEventListener("click", () => void commit());
          row.replaceChildren(input, save, cancel);
          input.focus();
          input.select();
        });
        const remove = button("×", "ui mini compact button katePinsIconButton");
        remove.title = "Remove pin";
        remove.setAttribute("aria-label", `Remove pin: ${title}`);
        remove.addEventListener("click", () => {
          remove.disabled = true;
          void run(async () => {
            const remaining = (await readPins()).filter((item) => item.target !== pin.target);
            await chrome.storage.local.set({ [key]: remaining });
            show(remaining);
            status.textContent = "Pin removed.";
          }).finally(() => { remove.disabled = false; });
        });
        const link = pinLink(pin, title);
        row.append(link, rename, remove);
        list.append(row);
      }
      split.updateLinks();
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (add.disabled) return;
      const target = currentTarget();
      const title = suggestedName(target).slice(0, 100);
      void run(async () => {
        if (!target) {
          status.textContent = "This view cannot be pinned.";
          return;
        }
        const pins = await readPins();
        if (pins.some((pin) => pin.target === target)) {
          show(pins);
          return;
        }
        if (pins.length >= limit) {
          status.textContent = "Remove a pin to add another.";
          return;
        }
        const updated = [...pins, { name: title, target }];
        await chrome.storage.local.set({ [key]: updated });
        show(updated);
        status.textContent = "View pinned.";
      });
    });

    void run(async () => show(await readPins()));
    return panel;
  }

  function togglePins() {
    if (openWindow) {
      openWindow();
      return;
    }

    const activeKey = getStoragePath("katePins", "isActive");
    const lifetime = new AbortController();
    function close() {
      lifetime.abort();
      chrome.storage.onChanged.removeListener(onChange);
      panel.remove();
      openWindow = undefined;
    }
    function onChange(changes, area) {
      if (area === "sync" && changes[activeKey] && changes[activeKey].newValue !== true) close();
    }
    const panel = renderPins(close, lifetime.signal);
    openWindow = close;
    chrome.storage.onChanged.addListener(onChange);
    body().append(panel);
  }

  let navigationPort;
  let nextConnection = 0;
  function connectNavigation() {
    if (!canOfferSplitView() || navigationPort || Date.now() < nextConnection || !currentTarget()) return;
    nextConnection = Date.now() + 5000;
    let port;
    try {
      port = chrome.runtime.connect(companionId, { name: "katePinsNavigation" });
    } catch {
      return;
    }
    navigationPort = port;
    const activeKey = getStoragePath("katePins", "isActive");
    let keepAlive;
    function cleanup() {
      clearInterval(keepAlive);
      if (navigationPort === port) navigationPort = undefined;
      chrome.storage.onChanged.removeListener(onActivationChange);
    }
    function onActivationChange(changes, area) {
      if (area !== "sync" || !changes[activeKey] || changes[activeKey].newValue === true) return;
      cleanup();
      port.disconnect();
    }
    chrome.storage.onChanged.addListener(onActivationChange);
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      cleanup();
    });
    port.onMessage.addListener(async (message) => {
      if (message?.action === "right-toolbar") {
        if (navigationPort !== port) return;
        // Only a live KaTe split needs the worker to retain its navigation ports.
        if (message.keepAlive === true && keepAlive === undefined) {
          keepAlive = setInterval(() => {
            try { port.postMessage({ action: "keepalive" }); } catch { cleanup(); }
          }, 15000);
        } else if (message.keepAlive !== true) {
          clearInterval(keepAlive);
          keepAlive = undefined;
        }
        return;
      }
      if (message?.action !== "navigate" || typeof message.id !== "string") return;
      const reply = (result) => {
        try {
          port.postMessage({ id: message.id, ...result });
        } catch { /* The tab or companion was reloaded. */ }
      };

      try {
        if (await getStorageValue("katePins", "isActive") !== true) return reply({ ok: false });
        const target = new URL(message.url);
        if (!safeTarget(target)) return reply({ ok: false });
        if (target.href === location.href) return reply({ ok: true });
        if (typeof cpihEditorInEditMode !== "function" || typeof cpihNavigate !== "function") {
          return reply({ ok: false });
        }
        if (cpihEditorInEditMode()) return reply({ ok: false, code: "editing" });

        const nav = window.navigation;
        const current = nav?.currentEntry?.index ?? 0;
        const entry = nav?.entries().filter((item) => item.url === target.href)
          .sort((a, b) => Math.abs(a.index - current) - Math.abs(b.index - current))[0];
        if (entry && typeof nav.traverseTo === "function") {
          const transition = nav.traverseTo(entry.key);
          void transition.committed.catch(() => {});
          void transition.finished.catch(() => {});
          return reply({ ok: true });
        }
        reply({ ok: cpihNavigate(target.href) });
      } catch {
        reply({ ok: false });
      }
    });
  }

  const plugin = {
    metadataVersion: "1.0.0",
    id: "katePins",
    name: "KaTe · Pins",
    version: "0.4.25",
    author: "KaTe GmbH",
    website: "https://kate-group.de/en/kate-group-home/",
    email: "211673963+mjakovljevic-kate@users.noreply.github.com",
    description: `Pin up to five SAP Cloud Integration views per tenant. Open, rename, or remove pins from the CPI Helper toolbar. Pins open in a new tab by default. In supported browsers, the optional <a href="${companionStoreUrl}" target="_blank" rel="noopener noreferrer">KaTe Pins – Split View browser extension</a> opens a pinned view beside your current page.`,
    toolbarButton: {
      globalToolbar: true,
      icon: { type: "icon", text: "xe0a0" },
      onClick: togglePins,
    },
    heartbeat: connectNavigation,
    settings: {
      icon: {
        type: "icon",
        src: "images/plugin_logos/kate.png",
      },
    },
  };

  pluginList.push(plugin);
})();
