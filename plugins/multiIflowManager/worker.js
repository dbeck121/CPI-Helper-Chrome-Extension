// MV3 tab broker. No network access, credentials, persistent jobs or injected scripts.
// Only relay jobs between the manager and the inactive tab created for that job.
const jobs = new Map();
const pending = new Set();
const activation = "multiIflowManager---isActive";

function trusted(sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab) return false;
  const url = new URL(sender.url);
  return url.origin === sender.origin && url.protocol === "https:" && /\.(hana\.ondemand\.com|platform\.sapcloud\.cn)$/.test(url.hostname);
}

function finish(job, result) {
  if (job.closed) return;
  job.closed = true;
  clearTimeout(job.deadline);
  if (pending.delete(job) && !pending.size) unwatchTabs();
  if (job.tabId != null) {
    jobs.delete(job.tabId);
    chrome.tabs.remove(job.tabId).catch(() => {});
  }
  job.agent?.disconnect();
  if (job.idle) {
    // There is no pending write. A later item must obtain a new package page.
    job.owner.disconnect();
    return;
  }
  if (result) {
    try {
      job.owner.postMessage(result);
    } catch {
      /* manager unloaded */
    }
  }
}

function notifyOwner(job, message) {
  try {
    job.owner.postMessage(message);
  } catch {
    // The manager closed before the disconnect event reached this worker.
    finish(job);
  }
}

function fail(job, error) {
  finish(job, { error, uncertain: job.submitting });
}

function armDeadline(job) {
  clearTimeout(job.deadline);
  job.deadline = setTimeout(() => fail(job, "SAP tab timed out. Check login and runtime."), 210000);
}

async function start(job, task) {
  const { sender } = job.owner;
  const url = new URL(task.path, sender.origin);
  const path = url.pathname.replace(/^\/itspaces\//, "/");
  const allowed = task.action === "deploy" || task.action === "prepare" ? /^\/shell\/design\/contentpackage\/[^/]+$/ : /^\/shell\/monitoring\/Artifacts\/[^/]+$/;
  if (!allowed.test(path) || url.origin !== sender.origin || !task.path.startsWith("/") || url.username || url.password || url.hash) throw Error("Invalid SAP target.");
  if ((await chrome.storage.sync.get(activation))[activation] !== true || job.closed) throw Error("Plugin disabled.");
  // Wait for this tab's own extension document before navigating. A fixed
  // timeout cannot tell whether a background tab has initialized yet.
  if (!pending.size) watchTabs();
  pending.add(job);
  const tab = await chrome.tabs.create({ windowId: sender.tab.windowId, active: false, url: chrome.runtime.getURL("plugins/multiIflowManager/ready.html") });
  if (job.closed) return chrome.tabs.remove(tab.id).catch(() => {});
  job.tabId = tab.id;
  jobs.set(tab.id, job);
  armDeadline(job);
  if ((await chrome.storage.sync.get(activation))[activation] !== true || job.closed) throw Error("Plugin disabled.");
  job.destination = url.href;
  if (job.ready) navigate(job);
}

chrome.runtime.onConnect.addListener((port) => {
  if (!port.name.startsWith("multiIflowManager:") || !trusted(port.sender)) return;
  if (port.name === "multiIflowManager:manager") {
    const job = { owner: port, submitting: false };
    port.onDisconnect.addListener(() => finish(job));
    port.onMessage.addListener((message) => {
      if (message.ping || job.closed) return;
      // Each submission needs its own final release from the original manager.
      if (message.release) {
        if (!job.waiting || job.idle || job.submitting) return fail(job, "Unexpected release.");
        job.waiting = false;
        job.submitting = true;
        try {
          job.agent.postMessage({ release: true });
        } catch {
          fail(job, "SAP page closed before submission.");
        }
        return;
      }
      if (job.started) {
        if (!job.idle || message.action !== "deploy" || message.path !== job.task.path || message.row?.pkg?.Id !== job.task.row.pkg.Id) return fail(job, "Package changed.");
        job.idle = false;
        job.task = message;
        armDeadline(job);
        try {
          // A prepared tab may still be loading. Its agent picks up the
          // approved deployment on connect if it hasn't arrived yet.
          job.agent?.postMessage(message);
        } catch {
          fail(job, "SAP package closed. Check your login.");
        }
        return;
      }
      job.started = true;
      job.task = message;
      job.idle = message.action === "prepare";
      start(job, message).catch(() => fail(job, "Unable to open the background SAP tab. Check plugin activation."));
    });
    return;
  }
  const job = jobs.get(port.sender.tab.id);
  if (!job || job.agent || port.name !== "multiIflowManager:agent" || port.sender.origin !== job.owner.sender.origin) {
    port.disconnect();
    return;
  }
  job.agent = port;
  port.onDisconnect.addListener(() => fail(job, "SAP page closed or redirected. Check your login."));
  port.onMessage.addListener((message) => {
    if (job.closed || job.idle) return;
    if (message.readyToSubmit) {
      if (job.waiting || job.submitting || job.task.action === "read") return fail(job, "Unexpected submission request.");
      job.waiting = true;
      notifyOwner(job, { readyToSubmit: true });
    } else if (message.progress) {
      notifyOwner(job, message);
    } else if (job.task.action === "deploy" && job.task.keepOpen && message.reusable && !message.error) {
      // Only this manager port may continue the batch on this exact package.
      job.idle = true;
      job.submitting = false;
      notifyOwner(job, message);
    } else finish(job, message);
  });
  // Preparation only navigates. No target or action goes to this tab until
  // the manager explicitly releases the next item in selection order.
  if (!job.idle) port.postMessage(job.task);
});

function navigate(job) {
  if (job.closed || !job.destination) return;
  const url = job.destination;
  job.destination = null;
  chrome.tabs.update(job.tabId, { url }).catch(() => fail(job, "Unable to open the SAP page."));
}

function ready(message, sender, reply) {
  if (message !== "multiIflowManager:ready" || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab || sender.url !== chrome.runtime.getURL("plugins/multiIflowManager/ready.html")) return;
  const job = jobs.get(sender.tab.id);
  reply(!!job);
  if (!job || job.ready) return;
  job.ready = true;
  navigate(job);
}

function removed(id) {
  const job = jobs.get(id);
  if (job) fail(job, "Background SAP tab closed.");
}

// A disabled plugin will no longer offer an agent from a loading page.
// Cancel that wait immediately and preserve uncertainty for in-flight writes.
function deactivated(changes, area) {
  if (area !== "sync" || !changes[activation] || changes[activation].newValue === true) return;
  for (const job of pending) fail(job, "Plugin disabled. Check SAP before retrying.");
}

// Only the connection entry point must be registered synchronously at startup.
// There are no jobs to restore after a worker restart. The first ready signal
// may race tabs.create, so the extension page retries until acknowledged.
function watchTabs() {
  chrome.runtime.onMessage.addListener(ready);
  chrome.tabs.onRemoved.addListener(removed);
  chrome.storage.onChanged.addListener(deactivated);
}
function unwatchTabs() {
  chrome.runtime.onMessage.removeListener(ready);
  chrome.tabs.onRemoved.removeListener(removed);
  chrome.storage.onChanged.removeListener(deactivated);
}
