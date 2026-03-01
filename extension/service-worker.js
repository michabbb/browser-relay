// Browser Relay — Chrome Extension Service Worker
// Connects to the MCP relay server via WebSocket and executes CDP commands

const WS_URL = "ws://localhost:9876";
const RECONNECT_DELAY = 3000;
const KEEPALIVE_INTERVAL = 20000;

let ws = null;
let attachedTabId = null;
let keepaliveTimer = null;

// --- WebSocket Connection ---

function connect() {
  if (ws && ws.readyState <= WebSocket.OPEN) return;

  try {
    ws = new WebSocket(WS_URL);
  } catch (e) {
    console.error("[relay] WebSocket creation failed:", e);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    console.log("[relay] Connected to server");
    setBadge("ON", "#4CAF50");
    sendStatus();
    startKeepalive();
  };

  ws.onmessage = async (event) => {
    try {
      const msg = JSON.parse(event.data);
      await handleMessage(msg);
    } catch (e) {
      console.error("[relay] Failed to handle message:", e);
    }
  };

  ws.onclose = () => {
    console.log("[relay] Disconnected from server");
    ws = null;
    stopKeepalive();
    setBadge("OFF", "#F44336");
    scheduleReconnect();
  };

  ws.onerror = (e) => {
    console.error("[relay] WebSocket error:", e);
  };
}

function scheduleReconnect() {
  setTimeout(connect, RECONNECT_DELAY);
}

function startKeepalive() {
  stopKeepalive();
  keepaliveTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "keepalive" }));
    }
  }, KEEPALIVE_INTERVAL);
}

function stopKeepalive() {
  if (keepaliveTimer) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
}

// --- Message Handling ---

async function handleMessage(msg) {
  if (msg.type === "keepalive") return;

  const { id, type } = msg;

  try {
    let result;
    switch (type) {
      case "cdp":
        result = await executeCDP(msg.method, msg.params || {});
        break;
      case "list_tabs":
        result = await listTabs();
        break;
      case "attach_tab":
        result = await attachTab(msg.tabId);
        break;
      case "detach_tab":
        result = await detachTab();
        break;
      default:
        throw new Error(`Unknown message type: ${type}`);
    }
    send({ id, result });
  } catch (e) {
    send({ id, error: { message: e.message || String(e) } });
  }
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendStatus() {
  const statusMsg = {
    type: "status",
    attached: attachedTabId !== null,
    tabId: attachedTabId,
  };

  if (attachedTabId !== null) {
    chrome.tabs.get(attachedTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        statusMsg.attached = false;
        statusMsg.tabId = null;
        attachedTabId = null;
      } else {
        statusMsg.tabTitle = tab.title;
        statusMsg.tabUrl = tab.url;
      }
      send(statusMsg);
    });
  } else {
    send(statusMsg);
  }
}

// --- Chrome Debugger ---

async function executeCDP(method, params) {
  if (attachedTabId === null) {
    throw new Error("No tab attached. Use attach_tab first.");
  }

  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(
      { tabId: attachedTabId },
      method,
      params,
      (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(result);
        }
      }
    );
  });
}

async function listTabs() {
  return new Promise((resolve) => {
    chrome.tabs.query({}, (tabs) => {
      resolve(
        tabs.map((t) => ({
          id: t.id,
          title: t.title,
          url: t.url,
          active: t.active,
          windowId: t.windowId,
        }))
      );
    });
  });
}

async function attachTab(tabId) {
  // Detach from current tab if attached
  if (attachedTabId !== null) {
    await detachTab();
  }

  return new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      attachedTabId = tabId;
      console.log(`[relay] Attached to tab ${tabId}`);
      setBadge("DBG", "#2196F3");

      // Enable required CDP domains
      Promise.all([
        executeCDP("Page.enable", {}),
        executeCDP("Runtime.enable", {}),
        executeCDP("DOM.enable", {}),
        executeCDP("Input.enable", {}).catch(() => {}), // Input.enable may not exist in all versions
      ]).then(() => {
        sendStatus();
        resolve({ attached: true, tabId });
      }).catch((e) => {
        reject(new Error(`Attached but failed to enable domains: ${e.message}`));
      });
    });
  });
}

async function detachTab() {
  if (attachedTabId === null) {
    return { detached: true };
  }

  const tabId = attachedTabId;
  return new Promise((resolve) => {
    chrome.debugger.detach({ tabId }, () => {
      if (chrome.runtime.lastError) {
        console.warn("[relay] Detach warning:", chrome.runtime.lastError.message);
      }
      attachedTabId = null;
      console.log(`[relay] Detached from tab ${tabId}`);
      setBadge("ON", "#4CAF50");
      sendStatus();
      resolve({ detached: true, tabId });
    });
  });
}

// Handle debugger detach events (user closed DevTools, tab closed, etc.)
chrome.debugger.onDetach.addListener((source, reason) => {
  if (source.tabId === attachedTabId) {
    console.log(`[relay] Debugger detached from tab ${source.tabId}: ${reason}`);
    attachedTabId = null;
    setBadge("ON", "#4CAF50");
    sendStatus();
  }
});

// --- Badge ---

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

// --- Start ---

connect();
console.log("[relay] Service worker started");
