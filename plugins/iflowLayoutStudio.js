(() => {
  const isChinese = () => /^zh/i.test(navigator.language);
  const txt = (en, cn) => (isChinese() ? cn : en);
  const key = "iflowLayoutStudio.preferences";
  const modes = ["horizontal", "vertical", "compact", "layered"];
  const ranges = { gapX: [["Horizontal gap", "水平间距"], 40, 300, 72], gapY: [["Vertical gap", "垂直间距"], 36, 240, 64], padding: [["Process margin", "流程内边距"], 28, 120, 40], nodeWidth: [["Min. column width", "最小列宽"], 64, 240, 100] };
  const el = (tag, content, cls) => {
    const node = document.createElement(tag);
    if (content) node.textContent = content;
    if (cls) node.className = cls;
    return node;
  };
  function preferences(raw) {
    const values = { mode: modes.includes(raw?.mode) ? raw.mode : modes[0] };
    for (const [name, [, min, max, fallback]] of Object.entries(ranges)) {
      const value = raw?.[name];
      values[name] = Number.isInteger(value) && value >= min && value <= max ? value : fallback;
    }
    return values;
  }
  let pendingWrite;
  async function readPreferences() {
    await pendingWrite;
    return preferences((await chrome.storage.local.get(key))[key]);
  }
  function remember(values, note, hint) {
    // Keep rapid changes ordered across dialog closes and reopenings.
    const write = Promise.resolve(pendingWrite).then(() => chrome.storage.local.set({ [key]: values }));
    pendingWrite = write.then(
      () => { note.textContent = hint; },
      () => { note.textContent = txt("Settings not saved. Auto layout still uses the previous style. Change a setting to retry.", "设置未保存。一键布局仍使用之前的风格，请修改设置重试。"); }
    );
  }
  const savePattern = /^(save|保存|儲存|speichern|enregistrer|guardar|salvar|salva|opslaan|保存する|저장|сохранить|zapisz|kaydet|spara|uložit|lưu|บันทึก|حفظ)(?:\s*\([^)]*\))?$/iu;
  const headerSelector = '[id$="-actionsToolbar"],[id$="-_actionsToolbar"],.sapUxAPObjectPageHeader,.sapUxAPObjectPageHeaderTitle,.sapFDynamicPageTitle,.sapUxAPObjectPageDynamicHeaderTitle,[role="banner"],header';
  let current, waitingForToolbar, announcement;
  function dismissAnnouncement() {
    announcement?.close();
    announcement = null;
  }
  function announcementVisible() {
    const visible = [...document.querySelectorAll('.cpiUiAnnouncementsDialog[role="dialog"]')].some(
      (node) => node.getClientRects().length && getComputedStyle(node).visibility === "visible"
    );
    if (!visible) dismissAnnouncement();
    return visible;
  }
  function explainAnnouncement() {
    if (announcement?.element.isConnected) return;
    announcement = cpihToast({ title: "iFlow Layout Studio", message: el("span", txt("Close SAP News and Announcements before using layout tools.", "请先关闭 SAP 新闻和通告，再使用布局工具。")), displayTime: 5200 });
  }
  // Use the existing plugin heartbeat. No model reads, timers or background requests.
  function mountQuickLayout(helper, afterBuild = false) {
    if (helper.currentArtifactType !== "IFlow") return current?.dispose();
    const toolbar = getFloatingToolbar();
    const studio = document.getElementById("cpiHelperToolbarPlugin--iflowLayoutStudio");
    if (!toolbar?.contains(studio) || toolbar.dataset.artifactId !== helper.currentArtifactId) {
      current?.dispose();
      // The core starts building the toolbar without awaiting it before plugin heartbeats.
      // Follow that build once without holding up other plugins. Older hosts fall back to the next beat.
      const build = typeof floatingToolbarBuild !== "undefined" && floatingToolbarBuild;
      if (afterBuild !== true && build && build !== waitingForToolbar) {
        waitingForToolbar = build;
        const url = location.href;
        build.then(() => {
          if (waitingForToolbar === build && location.href === url && chrome.runtime?.id) mountQuickLayout(helper, true);
        }).catch(() => {
          console.warn("iFlow Layout Studio: toolbar unavailable. Retrying on the next heartbeat.");
        }).finally(() => {
          if (waitingForToolbar === build) waitingForToolbar = null;
        });
      }
      return;
    }
    if (current?.studio === studio && current.url === location.href) return current.place();
    current?.dispose();

    const zh = isChinese();
    const title = zh ? "一键布局" : "Auto layout";
    const quick = createFloatingToolbarButton({ id: "cpih-layout-quick", icon: "layers", title });
    const undo = createFloatingToolbarButton({ id: "cpih-layout-undo", icon: "history", title: txt("Undo layout", "撤销布局") });
    quick.disabled = true;
    quick.style.display = "none";
    undo.style.display = "none";
    studio.before(quick);
    studio.after(undo);
    // Move the same button across UI5 rerenders. Never clone SAP IDs, actions or Save styles.
    const floatingClass = quick.className;
    const floatingContents = [...quick.childNodes];
    const actionClass = "sapMBtnBase sapMBtn sapMBarChild cpih-layout-action";
    function actionLabel(label) {
      const inner = el("span", "", "sapMBtnInner sapMBtnHoverable sapMFocusable sapMBtnText sapMBtnTransparent");
      const caption = el("span", "", "sapMBtnContent");
      caption.append(el("bdi", label));
      inner.append(caption);
      return inner;
    }
    const inner = actionLabel(title);
    const undoLabel = actionLabel(txt("Undo layout", "撤销布局"));
    const undoContents = [...undo.childNodes];
    const settings = el("button", "", actionClass);
    settings.id = "cpih-layout-settings";
    settings.type = "button";
    settings.setAttribute("aria-haspopup", "dialog");
    settings.append(actionLabel(txt("Layout settings", "布局设置")));
    settings.addEventListener("click", (event) => {
      event.stopPropagation();
      if (event.isTrusted && chrome.runtime?.id && current?.dispose === dispose && current.url === location.href && !cpihModal.top()) studio.click();
    });
    function dockUndo(inHeader) {
      if (inHeader && undo.nextElementSibling !== quick) {
        undo.className = actionClass;
        undo.replaceChildren(undoLabel);
        quick.before(undo);
      } else if (!inHeader && undo.previousElementSibling !== studio) {
        undo.className = floatingClass;
        undo.replaceChildren(...undoContents);
        studio.after(undo);
      }
    }
    let frame;
    const schedulePlacement = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          place();
        });
    };
    let dockedAt, lastSize, checkedSave;
    const observer = new MutationObserver(() => {
      dockedAt = null;
      schedulePlacement();
    });
    const rowResize = new ResizeObserver(schedulePlacement);
    let watched;
    function watchRow(row) {
      if (watched === row) return;
      observer.disconnect();
      dockedAt = null;
      rowResize.disconnect();
      if (row) {
        observer.observe(row, { childList: true });
        rowResize.observe(row);
      }
      watched = row;
    }
    const undoObserver = new MutationObserver(schedulePlacement);
    undoObserver.observe(undo, { attributes: true, attributeFilter: ["style"] });
    function place() {
      if (!studio.isConnected || current?.studio !== studio || location.href !== current.url || !quick.dataset.ready) return;
      // SAP can mount another header without touching the row we watch. Recheck
      // uniqueness on each heartbeat and resize, even if the old anchor survived.
      let anchor;
      for (const b of document.querySelectorAll("button[data-sap-ui]")) {
        if (!savePattern.test((b.title || b.getAttribute("aria-label") || b.textContent).trim())) continue;
        if (!b.closest(headerSelector) || b.closest('[role="dialog"],[role="alertdialog"],.sapMDialog,.sapMPopover') || !b.getClientRects().length) continue;
        if (anchor) {
          anchor = null;
          break;
        }
        anchor = b;
      }
      // CPI keeps this actions row when switching from Edit to Save. Watch it
      // even before the first Edit, without observing the canvas or document.
      if (anchor) watchRow(anchor.parentElement);
      else {
        const rows = document.querySelectorAll('.sapUxAPObjectPageHeaderIdentifierActions[id$="--iflowObjectPageHeader-actions"]');
        if (rows.length === 1) watchRow(rows[0]);
        else if (!watched?.isConnected) watchRow(null);
      }
      const available = anchor && !anchor.disabled && anchor.getAttribute("aria-disabled") !== "true" ? anchor : null;
      if (checkedSave !== available) {
        checkedSave = available;
        if (available) quick.dispatchEvent(new Event("cpih-layout-check-undo"));
      }
      // Cache only the observed arrangement. UI5 can resize this row without
      // resizing the window, replace Save, or reveal an additional action.
      const save = window.innerWidth >= 760 ? anchor : null;
      const measure = () => {
        const row = save.parentElement;
        const bounds = row.getBoundingClientRect();
        const sizes = [bounds.width, row.scrollWidth, undo.style.display];
        for (const child of row.children) {
          const box = child.getBoundingClientRect();
          sizes.push(box.left - bounds.left, box.top - bounds.top, box.width, box.height, child.scrollWidth);
        }
        return sizes.join("/");
      };
      if (save && dockedAt === save && lastSize === measure()) return;
      dockedAt = null;
      const focus = document.activeElement;
      const finish = () => {
        observer.takeRecords();
        if (save) {
          dockedAt = save;
          lastSize = measure();
        }
        if ([quick, undo, settings].includes(focus) && document.activeElement !== focus) {
          (focus.getClientRects().length ? focus : studio).focus({ preventScroll: true });
        }
      };
      // Keep preview available in view mode or when the target is ambiguous.
      quick.style.display = anchor ? "" : "none";
      undo.hidden = !anchor;
      if (save) {
        const row = save.parentElement;
        if (quick.nextElementSibling !== save || !quick.contains(inner)) {
          quick.className = actionClass;
          quick.title = quick.dataset.cpiHint;
          quick.replaceChildren(inner);
          save.before(quick);
        }
        dockUndo(true);
        if (settings.nextElementSibling !== undo) undo.before(settings);
        const fits = () => {
          const bounds = row.getBoundingClientRect();
          const target = save.getBoundingClientRect();
          if (row.scrollWidth > row.clientWidth + 1 || !target.width || !quick.getClientRects().length) return false;
          // End-aligned overflow on the left need not increase scrollWidth.
          return [settings, undo, quick, save].every((button) => {
            if (button.parentElement !== row || !button.getClientRects().length) return true;
            const box = button.getBoundingClientRect();
            return button.scrollWidth <= button.clientWidth + 1 && box.left >= bounds.left - 1 &&
              box.right <= bounds.right + 1 && box.top < target.bottom && box.bottom > target.top;
          });
        };
        if (fits()) return finish();
        settings.remove();
        if (fits()) return finish();
        dockUndo(false);
        if (fits()) return finish();
      }
      settings.remove();
      dockUndo(false);
      if (quick.parentElement !== studio.parentElement || quick.contains(inner)) {
        quick.className = floatingClass;
        quick.removeAttribute("title");
        quick.replaceChildren(...floatingContents);
        studio.before(quick);
      }
      finish();
    }
    const script = el("script");
    let toast,
      updated = false;
    function update(values) {
      Object.assign(quick.dataset, values);
      const mode = zh ? ["横向", "纵向", "紧凑", "分层"][modes.indexOf(values.mode)] : values.mode;
      const hint = title + " · " + mode + (zh ? "（仅编辑画布，不保存）" : " (canvas only, no save)");
      quick.dataset.cpiHint = hint;
      if (quick.contains(inner)) quick.title = hint;
      quick.setAttribute("aria-label", hint);
    }
    let waitingForPreferences = true;
    function connect(values) {
      update(values);
      if (!waitingForPreferences) return;
      waitingForPreferences = false;
      (document.head || document.documentElement).append(script);
    }
    function changed(changes, area) {
      const active = changes["iflowLayoutStudio---isActive"];
      if (area === "sync" && active && active.newValue !== true) dispose();
      if (area === "local" && changes[key]) {
        updated = true;
        connect(preferences(changes[key].newValue));
      }
    }
    function dispose() {
      if (current?.studio !== studio || current.dispose !== dispose) return;
      current = null;
      chrome.storage.onChanged.removeListener(changed);
      quick.remove();
      settings.remove();
      undo.remove();
      undoObserver.disconnect();
      rowResize.disconnect();
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedulePlacement);
      script.remove();
      dismissAnnouncement();
      toast?.close();
    }
    current = { studio, url: location.href, dispose, place, dismiss: () => toast?.close() };
    window.addEventListener("resize", schedulePlacement);
    chrome.storage.onChanged.addListener(changed);
    onFloatingToolbarRemoved(toolbar, dispose);
    const messages = {
      applied: ["success", "Layout checked. Use Undo layout to restore or SAP Save to keep it.", "布局已核对。可点撤销布局恢复，或用 SAP 保存。"],
      restored: ["success", "Original layout verified. SAP may still ask to save. Check other edits before discarding.", "已核对并恢复原布局。SAP 仍可能提示保存，放弃前请检查其他修改。"],
      unchanged: ["info", "The canvas already matches this layout.", "画布已符合当前布局。"],
      selection: ["warning", "Click empty canvas space to clear the selection, then retry.", "请先点击画布空白处取消选择，再重试。"],
      busy: ["warning", "SAP is still editing. Wait for the operation to finish, then retry.", "SAP 正在处理其他编辑操作，请稍后重试。"],
      edit: ["warning", "Choose Edit in SAP and wait for Save to become available.", "请在 SAP 中点击编辑，等待保存按钮可用。"],
      stale: ["warning", "Canvas changed. Open Layout Studio to review it.", "画布已改变，请打开 Layout Studio 重新检查。"],
      routes: ["warning", "A route crosses a shape. Adjust spacing in Layout Studio.", "连线会穿过节点，请在 Layout Studio 调整间距。"],
      blocked: ["error", "Recovery unverified. Do not save. Reload the saved design and check your edits.", "无法核实恢复结果，请勿保存。重新加载已保存的设计并检查修改。"],
      failed: ["error", "Cannot apply this layout. Open Layout Studio to inspect the canvas.", "无法应用布局，请打开 Layout Studio 检查画布。"],
    };
    function showResult() {
      const code = quick.dataset.result;
      if (!Object.hasOwn(messages, code)) return;
      const [type, en, cn] = messages[code];
      toast?.close();
      toast = cpihToast({ title: "iFlow Layout Studio", type, message: el("span", zh ? cn : en), displayTime: code === "blocked" ? 0 : 4200, closeIcon: true });
    }
    quick.addEventListener("cpih-layout-result", showResult);

    for (const button of [quick, undo])
      button.addEventListener("click", (event) => {
        if (!event.isTrusted || !chrome.runtime?.id || current?.dispose !== dispose || cpihModal.top()) return event.stopImmediatePropagation();
        if (announcementVisible()) {
          event.stopImmediatePropagation();
          explainAnnouncement();
          return;
        }
        event.stopPropagation();
        closeFloatingToolbarMenu(toolbar);
      });
    script.dataset.quick = quick.id;
    script.src = chrome.runtime.getURL("plugins/iflowLayoutStudio-inject.js");
    script.charset = "utf-8";
    script.onload = script.onerror = () => {
      script.remove();
      if (quick.dataset.ready) place();
      else {
        quick.dataset.cpiHint = txt("Auto layout unavailable. Reopen the editor.", "一键布局不可用，请重新打开编辑器。");
        quick.setAttribute("aria-label", quick.dataset.cpiHint);
      }
    };
    readPreferences()
      .then((values) => {
        if (current?.dispose !== dispose) return;
        if (!updated) connect(values);
      })
      .catch(() => {
        if (current?.dispose !== dispose || updated) return;
        quick.dataset.cpiHint = txt("Preferences unavailable. Reopen the editor.", "无法读取偏好，请重新打开编辑器。");
        quick.setAttribute("aria-label", quick.dataset.cpiHint);
      });
  }
  // Scope keyboard handling and accessible names to our use of the shared UI Kit modal.
  function setupDialog(root, mode) {
    const modal = root.closest(".ui.modal");
    if (!modal || modal !== cpihModal.top()) return;
    const attrs = { role: "dialog", "aria-modal": "true", "aria-label": "iFlow Layout Studio" };
    const previous = Object.keys(attrs).map((key) => [key, modal.getAttribute(key)]);
    for (const [key, value] of Object.entries(attrs)) modal.setAttribute(key, value);
    const deny = modal.querySelector(":scope > .actions .deny");
    const close = el("button", txt("Close", "关闭"), "deny ui button cpih-layout-close");
    close.type = "button";
    if (deny) deny.replaceWith(close);
    else {
      close.addEventListener("click", () => cpihModal.hide(modal));
      root.append(close);
    }
    function cycle(event) {
      if (event.key !== "Tab" || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || cpihModal.top() !== modal) return;
      if (event.target !== modal && event.target !== (event.shiftKey ? mode : close)) return;
      event.preventDefault();
      (event.shiftKey ? close : mode).focus();
    }
    modal.addEventListener("keydown", cycle);
    mode.focus({ preventScroll: true });
    return () => {
      modal.removeEventListener("keydown", cycle);
      if (deny) close.replaceWith(deny);
      else close.remove();
      for (const [key, value] of previous) {
        if (value === null) modal.removeAttribute(key);
        else modal.setAttribute(key, value);
      }
    };
  }
  let lastPopup;
  async function openStudio(helper) {
    if (helper.currentArtifactType !== "IFlow") {
      await helper.functions.popup(el("p", txt("Open an iFlow design to use Layout Studio.", "请先打开 iFlow 设计页面。")), "iFlow Layout Studio", { large: true });
      return;
    }
    if (lastPopup) return;
    const url = location.href;
    const stored = await readPreferences().catch(() => null);
    const prefs = stored ?? preferences();
    if (lastPopup || location.href !== url || !document.getElementById("cpiHelperToolbarPlugin--iflowLayoutStudio")) return;
    if (announcementVisible()) return explainAnnouncement();
    const root = el("section", "", "cpiHelper_layoutStudio");
    root.id = "cpih-layout-" + crypto.randomUUID();
    const controls = el("div", "", "ls-controls"),
      toolbar = el("div", "", "ls-bar"),
      actions = el("div", "", "ls-actions");
    const bind = (node, name) => {
      node.dataset.ls = name;
      return node;
    };
    const select = (title, values, name, parent) => {
      const label = el("label", title),
        field = bind(el("select"), name);
      for (const [value, text] of values) field.add(new Option(text, value));
      label.append(field);
      parent.append(label);
      return field;
    };
    const mode = select(
      txt("Layout", "布局风格"),
      modes.map((m, i) => [m, txt(m[0].toUpperCase() + m.slice(1), ["横向", "纵向", "紧凑", "分层"][i])]),
      "mode",
      controls
    );
    mode.dataset.setting = "mode";
    mode.value = prefs.mode;
    for (const [name, [caption, min, max]] of Object.entries(ranges)) {
      const label = el("label", txt(...caption)),
        field = el("input");
      Object.assign(field, { type: "number", min, max, required: true, title: min + "–" + max + " px" });
      field.dataset.setting = name;
      field.value = prefs[name];
      label.append(el("span", "px", "ls-unit"), field);
      controls.append(label);
    }
    const note = el("small", isChinese() ? "一键布局会记住这里的设置。继续编辑或刷新前可撤销，SAP 保存可能生成草稿。" : "Auto layout remembers these settings on this browser. Undo before editing or reloading. SAP Save may create a draft.");
    const hint = note.textContent;
    if (!stored) note.textContent = txt("Saved settings unavailable. Showing defaults. Change a setting to retry saving.", "无法读取偏好，暂时显示默认值。修改设置可重试保存。");
    note.setAttribute("role", "status");
    const reset = bind(el("button", txt("Reset defaults", "恢复默认")), "reset");
    reset.type = "button";
    reset.addEventListener("click", () => {
      const defaults = preferences();
      for (const field of controls.querySelectorAll("[data-setting]")) field.value = defaults[field.dataset.setting];
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    actions.append(reset);
    controls.addEventListener("change", () => {
      const values = {};
      for (const field of controls.querySelectorAll("[data-setting]")) {
        if (!field.checkValidity()) return;
        const k = field.dataset.setting;
        if (k === "mode" && modes.includes(field.value)) values.mode = field.value;
        else if (Object.hasOwn(ranges, k)) values[k] = Number(field.value);
      }
      remember(values, note, hint);
    });
    const check = bind(el("input"), "original");
    check.type = "checkbox";
    const original = el("label", txt("Show current", "查看当前画布"));
    original.prepend(check);
    toolbar.append(bind(el("strong", txt("Reading SAP canvas…", "正在读取 SAP 画布…")), "counts"), original);
    select(
      txt("Zoom", "缩放"),
      [
        ["fit", txt("Fit", "适应窗口")],
        ["width", txt("Fit width", "适应宽度")],
        ["0.75", "75%"],
        ["1", "100%"],
        ["1.5", "150%"],
      ],
      "zoom",
      toolbar
    );
    const search = bind(el("input"), "search");
    search.type = "search";
    search.autocomplete = "off";
    search.spellcheck = false;
    search.title = txt("Enter or ↓ for next, Shift+Enter or ↑ for previous. Esc clears search.", "Enter 或 ↓ 下一个，Shift+Enter 或 ↑ 上一个。Esc 清空搜索。");
    search.setAttribute("aria-keyshortcuts", "Enter Shift+Enter ArrowUp ArrowDown Escape");
    search.placeholder = txt("Find a step or process", "查找步骤或流程");
    search.setAttribute("aria-label", search.placeholder);
    const matches = bind(el("span"), "matches");
    matches.setAttribute("aria-live", "polite");
    const navigation = el("div", "", "ls-find");
    navigation.append(search, matches);
    for (const [key, label, symbol] of [
      ["prev", txt("Previous match", "上一个结果"), "↑"],
      ["next", txt("Next match", "下一个结果"), "↓"],
    ]) {
      const button = bind(el("button", symbol), key);
      button.type = "button";
      button.title = label;
      button.disabled = true;
      button.setAttribute("aria-label", label);
      navigation.append(button);
    }
    toolbar.insertBefore(navigation, original);
    const status = bind(el("div", txt("Connecting to SAP…", "正在连接 SAP 编辑器…"), "ls-status"), "status");
    status.setAttribute("role", "status");
    const preview = bind(el("div", "", "ls-preview"), "preview");
    preview.tabIndex = 0;
    preview.setAttribute("aria-label", txt("Layout preview", "布局预览"));
    const edits = el("div", "", "ls-edits");
    for (const [name, title] of [
      ["refresh", txt("Refresh", "刷新")],
      ["export", txt("Export plan", "导出方案")],
      ["undo", txt("Undo layout", "撤销布局")],
      ["apply", txt("Apply layout", "应用布局")],
    ]) {
      const button = bind(el("button", title, name === "apply" ? "ls-primary" : ""), name);
      button.type = "button";
      button.disabled = ["apply", "undo"].includes(name);
      (name === "undo" || name === "apply" ? edits : actions).append(button);
    }
    actions.append(edits);
    const detail = bind(el("small", "", "ls-detail"), "detail");
    root.append(controls, toolbar, preview, detail, status, actions, note);
    const script = document.createElement("script");
    script.dataset.studio = root.id;
    script.src = chrome.runtime.getURL("plugins/iflowLayoutStudio-inject.js");
    // UI Kit closes the top modal during document capture. Give a nonempty
    // search first use of Escape without intercepting other dialogs.
    function clearSearch(event) {
      if (event.key !== "Escape" || event.target !== search || !root.isConnected || cpihModal.top() !== root.closest(".ui.modal")) return;
      if (event.isComposing || event.keyCode === 229) return event.stopPropagation();
      if (!search.value) return;
      event.stopPropagation();
      event.preventDefault();
      search.value = "";
      search.dispatchEvent(new Event("input"));
    }
    let timeout, restoreDialog;
    function dispose() {
      restoreDialog?.();
      restoreDialog = null;
      clearTimeout(timeout);
      window.removeEventListener("keydown", clearSearch, true);
      chrome.storage.onChanged.removeListener(deactivate);
      root.remove();
      script.remove();
      if (lastPopup === dispose) lastPopup = null;
    }
    function deactivate(changes, area) {
      const active = changes["iflowLayoutStudio---isActive"];
      if (area === "sync" && active && active.newValue !== true) {
        const modal = root.closest(".ui.modal");
        dispose();
        if (modal) cpihModal.hide(modal);
      }
    }
    lastPopup = dispose;
    chrome.storage.onChanged.addListener(deactivate);
    try {
      await helper.functions.popup(root, "iFlow Layout Studio", { large: true, fullscreen: false, onclose: dispose });
    } catch (error) {
      dispose();
      throw error;
    }
    if (!root.isConnected) {
      dispose();
      return;
    }
    current?.dismiss();
    restoreDialog = setupDialog(root, mode);
    window.addEventListener("keydown", clearSearch, true);
    timeout = setTimeout(failed, 8000);
    function failed() {
      clearTimeout(timeout);
      script.remove();
      if (root.dataset.loaded) return;
      status.textContent = txt("Layout Studio could not load. Close and reopen the editor.", "布局工具未加载，请关闭并重新打开编辑器。");
      status.dataset.tone = "error";
      toolbar.querySelector("strong").textContent = txt("Canvas unavailable", "画布不可用");
    }
    script.charset = "utf-8";
    script.onload = script.onerror = failed;
    (document.head || document.documentElement).append(script);
  }
  var plugin = {
    metadataVersion: "1.0.0",
    id: "iflowLayoutStudio",
    name: "iFlow Layout Studio",
    version: "0.4.20",
    author: "Zefeng Yuan",
    email: "1669590624@qq.com",
    website: "https://github.com/yzf121",
    description: "Auto layout uses your saved style or horizontal by default. Open Layout Studio for preview and settings. Undo before editing. Save manually in SAP.",
    settings: {},
    heartbeat: (helper) => mountQuickLayout(helper),
    toolbarButton: { title: "iFlow Layout Studio", globalToolbar: false, onClick: openStudio },
  };
  pluginList.push(plugin);
})();
