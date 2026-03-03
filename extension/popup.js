// Popup logic for Browser Relay extension

let attachedTabId = null;

async function refreshStatus() {
  // Check service worker connection status by reading badge
  const badge = await chrome.action.getBadgeText({});
  const wsDot = document.getElementById("wsDot");
  const wsStatus = document.getElementById("wsStatus");
  const tabDot = document.getElementById("tabDot");
  const tabStatus = document.getElementById("tabStatus");

  if (badge === "DBG") {
    wsDot.className = "dot blue";
    wsStatus.textContent = "Connected (debugging)";
  } else if (badge === "ON") {
    wsDot.className = "dot green";
    wsStatus.textContent = "Connected";
  } else {
    wsDot.className = "dot red";
    wsStatus.textContent = "Disconnected";
  }

  // Get debugger targets to find attached tab
  chrome.debugger.getTargets((targets) => {
    const attached = targets.find(t => t.attached && t.type === "page");
    if (attached) {
      attachedTabId = attached.tabId;
      tabDot.className = "dot blue";
      tabStatus.textContent = attached.title || `Tab ${attached.tabId}`;
    } else {
      attachedTabId = null;
      tabDot.className = "dot red";
      tabStatus.textContent = "None";
    }
    refreshTabs();
  });
}

function refreshTabs() {
  chrome.tabs.query({}, (tabs) => {
    const list = document.getElementById("tabList");
    list.innerHTML = "";

    tabs.forEach((tab) => {
      const item = document.createElement("div");
      item.className = "tab-item";

      const title = document.createElement("span");
      title.className = "tab-title";
      title.textContent = tab.title || tab.url || `Tab ${tab.id}`;
      title.title = tab.url || "";
      item.appendChild(title);

      if (tab.id === attachedTabId) {
        const marker = document.createElement("span");
        marker.className = "attached-marker";
        marker.textContent = "ATTACHED";
        item.appendChild(marker);

        const btn = document.createElement("button");
        btn.className = "btn-detach";
        btn.textContent = "Detach";
        btn.onclick = () => detachTab();
        item.appendChild(btn);
      } else {
        const btn = document.createElement("button");
        btn.className = "btn-attach";
        btn.textContent = "Attach";
        btn.onclick = () => attachTab(tab.id);
        item.appendChild(btn);
      }

      list.appendChild(item);
    });
  });
}

async function attachTab(tabId) {
  // Send message to service worker to attach (via chrome.runtime)
  // The service worker handles attachment via the WS relay,
  // but we can also directly attach for manual use
  chrome.debugger.attach({ tabId }, "1.3", () => {
    if (chrome.runtime.lastError) {
      console.error("Attach failed:", chrome.runtime.lastError.message);
      return;
    }
    // Enable domains
    chrome.debugger.sendCommand({ tabId }, "Page.enable", {});
    chrome.debugger.sendCommand({ tabId }, "Runtime.enable", {});
    chrome.debugger.sendCommand({ tabId }, "DOM.enable", {});
    attachedTabId = tabId;
    refreshStatus();
  });
}

async function detachTab() {
  if (attachedTabId === null) return;
  chrome.debugger.detach({ tabId: attachedTabId }, () => {
    attachedTabId = null;
    refreshStatus();
  });
}

document.getElementById("refreshBtn").addEventListener("click", refreshStatus);

document.getElementById("saveHostBtn").addEventListener("click", async () => {
  const host = document.getElementById("hostInput").value.trim() || "localhost";
  await chrome.storage.local.set({ relayHost: host });
  // Tell service worker to reconnect with new host
  chrome.runtime.sendMessage({ type: "reconnect" });
  setTimeout(refreshStatus, 1500);
});

// Load saved host
chrome.storage.local.get("relayHost", (data) => {
  document.getElementById("hostInput").value = data.relayHost || "localhost";
});

// Initial load
refreshStatus();
