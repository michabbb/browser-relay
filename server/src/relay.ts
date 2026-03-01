import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "crypto";

export interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface ExtensionStatus {
  connected: boolean;
  attached: boolean;
  tabId?: number;
  mode?: string;
}

export class Relay {
  private mode: "server" | "client" = "server";
  private wss: WebSocketServer | null = null;
  private extensionWs: WebSocket | null = null;
  private serverWs: WebSocket | null = null;
  private mcpClients = new Map<string, WebSocket>();
  private pending = new Map<string, PendingRequest>();
  private nextId = 1;
  private clientId: string;
  private attachedTabId: number | null = null;
  private keepaliveInterval: ReturnType<typeof setInterval> | null = null;
  private extensionConnected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closing = false;

  constructor(private port: number = 9876, clientId?: string) {
    this.clientId = clientId ?? randomUUID().slice(0, 8);
  }

  async start(): Promise<void> {
    try {
      await this.startAsServer();
    } catch (e: unknown) {
      if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "EADDRINUSE") {
        console.error(`[relay] Port ${this.port} in use, connecting as client...`);
        await this.connectAsClient();
      } else {
        throw e;
      }
    }
  }

  // --- Server Mode ---

  private startAsServer(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.wss = new WebSocketServer({ port: this.port });

      this.wss.on("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE") {
          reject(err);
        } else {
          console.error("[relay] Server error:", err.message);
        }
      });

      this.wss.on("listening", () => {
        this.mode = "server";
        console.error(`[relay] Server mode — listening on port ${this.port} (clientId: ${this.clientId})`);
        resolve();
      });

      this.wss.on("connection", (ws, req) => {
        const url = req.url ?? "/";

        if (url.startsWith("/mcp-client/")) {
          const remoteClientId = url.split("/mcp-client/")[1];
          console.error(`[relay] MCP client connected: ${remoteClientId}`);
          this.mcpClients.set(remoteClientId, ws);

          ws.on("message", (data) => {
            try {
              const msg = JSON.parse(data.toString());
              this.forwardToExtension(remoteClientId, msg);
            } catch (e) {
              console.error("[relay] Bad message from MCP client:", e);
            }
          });

          ws.on("close", () => {
            console.error(`[relay] MCP client disconnected: ${remoteClientId}`);
            this.mcpClients.delete(remoteClientId);
            if (this.extensionWs?.readyState === WebSocket.OPEN) {
              this.extensionWs.send(JSON.stringify({
                type: "client_disconnect",
                clientId: remoteClientId,
              }));
            }
          });

          ws.send(JSON.stringify({
            type: "extension_status",
            connected: this.extensionConnected,
          }));

        } else {
          // Chrome extension
          console.error("[relay] Extension connected");
          this.extensionWs = ws;
          this.extensionConnected = true;

          this.keepaliveInterval = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "keepalive" }));
            }
          }, 20_000);

          ws.on("message", (data) => {
            try {
              const msg = JSON.parse(data.toString());
              this.handleExtensionResponse(msg);
            } catch (e) {
              console.error("[relay] Failed to parse extension message:", e);
            }
          });

          ws.on("close", () => {
            console.error("[relay] Extension disconnected");
            this.extensionWs = null;
            this.extensionConnected = false;
            if (this.keepaliveInterval) {
              clearInterval(this.keepaliveInterval);
              this.keepaliveInterval = null;
            }
            this.rejectAllPending("Extension disconnected");
            for (const [, clientWs] of this.mcpClients) {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: "extension_status", connected: false }));
              }
            }
          });

          ws.on("error", (err) => {
            console.error("[relay] Extension WS error:", err.message);
          });

          for (const [, clientWs] of this.mcpClients) {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: "extension_status", connected: true }));
            }
          }
        }
      });
    });
  }

  private forwardToExtension(remoteClientId: string, msg: Record<string, unknown>): void {
    if (this.extensionWs?.readyState === WebSocket.OPEN) {
      this.extensionWs.send(JSON.stringify({ ...msg, clientId: remoteClientId }));
    } else {
      const clientWs = this.mcpClients.get(remoteClientId);
      if (clientWs?.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({
          id: msg.id,
          clientId: remoteClientId,
          error: { message: "Extension not connected" },
        }));
      }
    }
  }

  private handleExtensionResponse(msg: Record<string, unknown>): void {
    if (msg.type === "keepalive" || msg.type === "status") return;

    const id = msg.id as string;
    const targetClientId = msg.clientId as string | undefined;

    // Route to remote MCP client if not for us
    if (targetClientId && targetClientId !== this.clientId) {
      const clientWs = this.mcpClients.get(targetClientId);
      if (clientWs?.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(msg));
      }
      return;
    }

    // For us (server process)
    const req = this.pending.get(id);
    if (!req) return;

    clearTimeout(req.timer);
    this.pending.delete(id);

    if (msg.error) {
      req.reject(new Error((msg.error as { message: string }).message));
    } else {
      req.resolve(msg.result);
    }
  }

  // --- Client Mode (with reconnection) ---

  private connectAsClient(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.mode = "client";
      let resolved = false;

      const attempt = () => {
        if (this.closing) return;

        const url = `ws://localhost:${this.port}/mcp-client/${this.clientId}`;
        console.error(`[relay] Client connecting to ${url}...`);

        try {
          this.serverWs = new WebSocket(url);
        } catch (e) {
          console.error("[relay] Client WebSocket creation failed:", e);
          this.scheduleClientReconnect(attempt);
          if (!resolved) { resolved = true; resolve(); } // Don't block MCP startup
          return;
        }

        this.serverWs.on("open", () => {
          this.extensionConnected = true;
          console.error(`[relay] Client mode — connected to relay server (clientId: ${this.clientId})`);
          if (!resolved) { resolved = true; resolve(); }
        });

        this.serverWs.on("message", (data) => {
          try {
            const msg = JSON.parse(data.toString());
            if (msg.type === "extension_status") {
              this.extensionConnected = msg.connected as boolean;
              console.error(`[relay] Extension ${this.extensionConnected ? "connected" : "disconnected"}`);
              if (!this.extensionConnected) this.rejectAllPending("Extension disconnected");
              return;
            }
            // Response to our pending request
            const id = msg.id as string;
            const req = this.pending.get(id);
            if (!req) return;
            clearTimeout(req.timer);
            this.pending.delete(id);
            if (msg.error) {
              req.reject(new Error((msg.error as { message: string }).message));
            } else {
              req.resolve(msg.result);
            }
          } catch (e) {
            console.error("[relay] Failed to parse server message:", e);
          }
        });

        this.serverWs.on("close", () => {
          console.error("[relay] Disconnected from relay server");
          this.extensionConnected = false;
          this.serverWs = null;
          this.rejectAllPending("Disconnected from relay server");
          // Reconnect automatically
          this.scheduleClientReconnect(attempt);
          if (!resolved) { resolved = true; resolve(); } // Don't block MCP startup
        });

        this.serverWs.on("error", (err) => {
          console.error("[relay] Client connection error:", err.message);
          // Error is followed by close event, which handles reconnect
          if (!resolved) { resolved = true; resolve(); } // Don't block MCP startup
        });
      };

      attempt();
    });
  }

  private scheduleClientReconnect(attemptFn: () => void): void {
    if (this.closing) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    console.error("[relay] Will retry client connection in 2s...");
    this.reconnectTimer = setTimeout(attemptFn, 2000);
  }

  // --- Public API ---

  send(type: string, payload: Record<string, unknown> = {}, timeoutMs: number = 30_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const ws = this.mode === "server" ? this.extensionWs : this.serverWs;

      if (!ws || ws.readyState !== WebSocket.OPEN) {
        const detail = this.mode === "client"
          ? `Client mode: serverWs ${this.serverWs ? `readyState=${this.serverWs.readyState}` : "null"} (reconnecting...)`
          : `Server mode: extension ${this.extensionWs ? "not ready" : "not connected"}`;
        reject(new Error(`Relay not connected. ${detail}`));
        return;
      }

      const id = String(this.nextId++);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Request ${id} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });

      const msg = JSON.stringify({ id, type, clientId: this.clientId, ...payload });
      ws.send(msg);
    });
  }

  sendCDP(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<unknown> {
    // Let the extension resolve the tabId from clientId if we don't have it locally
    return this.send("cdp", { method, params, tabId: this.attachedTabId }, timeoutMs);
  }

  getStatus(): ExtensionStatus {
    // For client mode, check actual WebSocket state rather than flag
    let connected: boolean;
    if (this.mode === "client") {
      connected = this.serverWs?.readyState === WebSocket.OPEN && this.extensionConnected;
    } else {
      connected = this.extensionConnected;
    }

    return {
      connected,
      attached: this.attachedTabId !== null,
      tabId: this.attachedTabId ?? undefined,
      mode: this.mode,
    };
  }

  isConnected(): boolean {
    if (this.mode === "client") {
      return this.serverWs?.readyState === WebSocket.OPEN && this.extensionConnected;
    }
    return this.extensionConnected;
  }

  isAttached(): boolean {
    return this.attachedTabId !== null;
  }

  setAttachedTab(tabId: number | null): void {
    this.attachedTabId = tabId;
    console.error(`[relay] Local tab state: ${tabId ?? "none"}`);
  }

  getAttachedTab(): number | null {
    return this.attachedTabId;
  }

  getClientId(): string {
    return this.clientId;
  }

  getMode(): string {
    return this.mode;
  }

  private rejectAllPending(reason: string): void {
    for (const [, req] of this.pending) {
      req.reject(new Error(reason));
      clearTimeout(req.timer);
    }
    this.pending.clear();
  }

  async close(): Promise<void> {
    this.closing = true;
    if (this.keepaliveInterval) clearInterval(this.keepaliveInterval);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.rejectAllPending("Server shutting down");

    if (this.mode === "server") {
      if (this.extensionWs?.readyState === WebSocket.OPEN && this.attachedTabId !== null) {
        this.extensionWs.send(JSON.stringify({
          type: "client_disconnect",
          clientId: this.clientId,
        }));
      }
      this.wss?.close();
    } else {
      this.serverWs?.close();
    }
  }
}
