// Browser Relay — Chrome Extension Service Worker (v2: Multi-Session)
// Connects to the MCP relay server via WebSocket and executes CDP commands
// Supports multiple simultaneous Claude Code sessions, each with their own tab

const DEFAULT_HOST = "localhost";
const WS_PORT = 9876;
const RECONNECT_DELAY = 3000;
const KEEPALIVE_INTERVAL = 20000;

let ws = null;
let wsUrl = `ws://${DEFAULT_HOST}:${WS_PORT}`;
let keepaliveTimer = null;

// Track attached tabs per client: clientId -> tabId
const clientTabs = new Map();
// Track which tabs are attached (for cleanup): tabId -> Set<clientId>
const tabClients = new Map();

// --- WebSocket Connection ---

async function loadHost() {
  const { relayHost } = await chrome.storage.local.get("relayHost");
  const host = relayHost || DEFAULT_HOST;
  wsUrl = `ws://${host}:${WS_PORT}`;
  return host;
}

async function connect() {
  if (ws && ws.readyState <= WebSocket.OPEN) return;

  await loadHost();
  console.log(`[relay] Connecting to ${wsUrl}`);
  try {
    ws = new WebSocket(wsUrl);
  } catch (e) {
    console.error("[relay] WebSocket creation failed:", e);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    console.log("[relay] Connected to server");
    setBadge("ON", "#4CAF50");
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

  const { id, type, clientId } = msg;

  // Handle client disconnect — detach their tab
  if (type === "client_disconnect") {
    await detachClientTab(clientId);
    return;
  }

  try {
    let result;
    switch (type) {
      case "cdp":
        result = await executeCDP(msg.method, msg.params || {}, msg.tabId, clientId);
        break;
      case "list_tabs":
        result = await listTabs();
        break;
      case "create_tab":
        result = await createTab(msg.url);
        break;
      case "attach_tab":
        result = await attachTab(msg.tabId, clientId);
        break;
      case "close_tab":
        result = await closeTab(msg.tabId);
        break;
      case "detach_tab":
        result = await detachTab(clientId);
        break;
      default:
        throw new Error(`Unknown message type: ${type}`);
    }
    send({ id, clientId, result });
  } catch (e) {
    send({ id, clientId, error: { message: e.message || String(e) } });
  }
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

// --- Chrome Debugger (Multi-Tab) ---

async function executeCDP(method, params, tabId, clientId) {
  // Resolve tabId from clientId if not provided directly
  if (!tabId && clientId) {
    tabId = clientTabs.get(clientId);
  }
  if (!tabId) {
    throw new Error("No tab attached. Use attach_tab first.");
  }

  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(
      { tabId },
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

async function closeTab(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.remove(tabId, () => {
      resolve({ closed: true, tabId });
    });
  });
}

async function createTab(url) {
  return new Promise((resolve) => {
    chrome.tabs.create({ url: url || "about:blank", active: false }, (tab) => {
      resolve({ id: tab.id, title: tab.title, url: tab.url });
    });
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

async function attachTab(tabId, clientId) {
  // Detach this client's previous tab if any
  const prevTabId = clientTabs.get(clientId);
  if (prevTabId !== undefined && prevTabId !== tabId) {
    await detachTab(clientId);
  }

  // Check if this tab is already attached by Chrome debugger
  const existingClients = tabClients.get(tabId);
  if (existingClients && existingClients.size > 0) {
    // Tab already attached — just add this client to the tracking
    clientTabs.set(clientId, tabId);
    existingClients.add(clientId);
    console.log(`[relay] Client ${clientId} sharing tab ${tabId} (${existingClients.size} clients)`);
    return { attached: true, tabId, shared: true };
  }

  // Fresh attach
  return new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      // Track the attachment
      clientTabs.set(clientId, tabId);
      if (!tabClients.has(tabId)) {
        tabClients.set(tabId, new Set());
      }
      tabClients.get(tabId).add(clientId);

      console.log(`[relay] Client ${clientId} attached to tab ${tabId}`);
      updateBadge();

      // Enable required CDP domains
      Promise.all([
        executeCDP("Page.enable", {}, tabId),
        executeCDP("Runtime.enable", {}, tabId),
        executeCDP("DOM.enable", {}, tabId),
        executeCDP("Input.enable", {}, tabId).catch(() => {}),
      ]).then(() => {
        resolve({ attached: true, tabId });
      }).catch((e) => {
        reject(new Error(`Attached but failed to enable domains: ${e.message}`));
      });
    });
  });
}

async function detachTab(clientId) {
  const tabId = clientTabs.get(clientId);
  if (tabId === undefined) {
    return { detached: true };
  }

  // Remove this client from tracking
  clientTabs.delete(clientId);
  const clients = tabClients.get(tabId);
  if (clients) {
    clients.delete(clientId);

    // Only actually detach from Chrome if no other clients need this tab
    if (clients.size === 0) {
      tabClients.delete(tabId);
      return new Promise((resolve) => {
        chrome.debugger.detach({ tabId }, () => {
          if (chrome.runtime.lastError) {
            console.warn("[relay] Detach warning:", chrome.runtime.lastError.message);
          }
          console.log(`[relay] Detached debugger from tab ${tabId} (no more clients)`);
          updateBadge();
          resolve({ detached: true, tabId });
        });
      });
    } else {
      console.log(`[relay] Client ${clientId} released tab ${tabId} (${clients.size} clients remaining)`);
    }
  }

  updateBadge();
  return { detached: true, tabId };
}

async function detachClientTab(clientId) {
  await detachTab(clientId);
  console.log(`[relay] Cleaned up client ${clientId}`);
}

// Handle debugger detach events (user closed DevTools, tab closed, etc.)
chrome.debugger.onDetach.addListener((source, reason) => {
  const tabId = source.tabId;
  const clients = tabClients.get(tabId);
  if (clients) {
    console.log(`[relay] Debugger detached from tab ${tabId}: ${reason} (${clients.size} clients affected)`);
    // Remove all client associations for this tab
    for (const clientId of clients) {
      clientTabs.delete(clientId);
    }
    tabClients.delete(tabId);
    updateBadge();
  }
});

// --- Badge ---

function updateBadge() {
  const attachedCount = tabClients.size;
  if (attachedCount > 0) {
    setBadge(`${attachedCount}`, "#2196F3");
  } else {
    setBadge("ON", "#4CAF50");
  }
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

// --- Reconnect on host change ---

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "reconnect") {
    console.log("[relay] Reconnecting (host changed)...");
    if (ws) {
      ws.onclose = null; // prevent auto-reconnect
      ws.close();
      ws = null;
    }
    stopKeepalive();
    connect();
  }
});

// --- Start ---

connect();
console.log("[relay] Service worker started (v2: multi-session)");
