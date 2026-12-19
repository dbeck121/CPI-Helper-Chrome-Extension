// A fast document can load before tabs.create resolves. Retry only the
// readiness signal, never a tenant request. The worker owns navigation.
(async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      if (await chrome.runtime.sendMessage("multiIflowManager:ready")) return;
    } catch {
      // The final job can be cancelled while this page is loading.
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
})();
