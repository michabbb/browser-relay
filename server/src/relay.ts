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
  tabTitle?: string;
  tabUrl?: string;
}

export class Relay {
  private mode: "server" | "client" = "server";
  private wss: WebSocketServer | null = null;
  private extensionWs: WebSocket | null = null; // Connection to Chrome extension (server mode)
  private serverWs: WebSocket | null = null; // Connection to relay server (client mode)
  private mcpClients = new Map<string, WebSocket>(); // MCP client connections (server mode)
  private pending = new Map<string, PendingRequest>();
  private nextId = 1;
  private clientId: string;
  private attachedTabId: number | null = null; // This client's attached tab
  private keepaliveInterval: ReturnType<typeof setInterval> | null = null;
  private extensionConnected = false;

  constructor(private port: number = 9876, clientId?: string) {
    this.clientId = clientId ?? randomUUID().slice(0, 8);
  }

  async start(): Promise<void> {
    try {
      await this.startAsServer();
    } catch (e: unknown) {
      if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "EADDRINUSE") {
        console.error(`[relay] Port ${this.port} in use, connecting as client...`);
        await this.startAsClient();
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
          // Another MCP process connecting as a client
          const remoteClientId = url.split("/mcp-client/")[1];
          console.error(`[relay] MCP client connected: ${remoteClientId}`);
          this.mcpClients.set(remoteClientId, ws);

          ws.on("message", (data) => {
            try {
              const msg = JSON.parse(data.toString());
              this.handleMcpClientMessage(remoteClientId, msg);
            } catch (e) {
              console.error("[relay] Bad message from MCP client:", e);
            }
          });

          ws.on("close", () => {
            console.error(`[relay] MCP client disconnected: ${remoteClientId}`);
            this.mcpClients.delete(remoteClientId);
            // Tell extension to detach this client's tab
            if (this.extensionWs?.readyState === WebSocket.OPEN) {
              this.extensionWs.send(JSON.stringify({
                type: "client_disconnect",
                clientId: remoteClientId,
              }));
            }
          });

          // Send current extension connection status
          ws.send(JSON.stringify({
            type: "extension_status",
            connected: this.extensionConnected,
          }));

        } else {
          // Chrome extension connecting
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
              this.handleExtensionMessage(msg);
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
            // Reject all pending requests
            this.rejectAllPending("Extension disconnected");
            // Notify all MCP clients
            for (const [, clientWs] of this.mcpClients) {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: "extension_status", connected: false }));
              }
            }
          });

          ws.on("error", (err) => {
            console.error("[relay] Extension WS error:", err.message);
          });

          // Notify all MCP clients that extension connected
          for (const [, clientWs] of this.mcpClients) {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: "extension_status", connected: true }));
            }
          }
        }
      });
    });
  }

  private handleExtensionMessage(msg: Record<string, unknown>): void {
    if (msg.type === "keepalive") return;

    if (msg.type === "status") {
      // Status updates from extension — for the server's own status if needed
      return;
    }

    // Response to a pending request — route by clientId
    const id = msg.id as string;
    const targetClientId = msg.clientId as string | undefined;

    // If it's for a remote MCP client, forward it
    if (targetClientId && targetClientId !== this.clientId) {
      const clientWs = this.mcpClients.get(targetClientId);
      if (clientWs?.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(msg));
      }
      return;
    }

    // It's for us (the server process)
    const req = this.pending.get(id);
    if (!req) {
      console.error(`[relay] No pending request for id: ${id}`);
      return;
    }

    clearTimeout(req.timer);
    this.pending.delete(id);

    if (msg.error) {
      req.reject(new Error((msg.error as { message: string }).message));
    } else {
      req.resolve(msg.result);
    }
  }

  private handleMcpClientMessage(remoteClientId: string, msg: Record<string, unknown>): void {
    // Forward command to extension with the clientId tag
    if (this.extensionWs?.readyState === WebSocket.OPEN) {
      this.extensionWs.send(JSON.stringify({
        ...msg,
        clientId: remoteClientId,
      }));
    } else {
      // Extension not connected — send error back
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

  // --- Client Mode ---

  private startAsClient(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `ws://localhost:${this.port}/mcp-client/${this.clientId}`;
      this.serverWs = new WebSocket(url);

      this.serverWs.on("open", () => {
        this.mode = "client";
        this.extensionConnected = true; // Assume connected until told otherwise
        console.error(`[relay] Client mode — connected to relay server (clientId: ${this.clientId})`);
        resolve();
      });

      this.serverWs.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString());
          this.handleServerMessage(msg);
        } catch (e) {
          console.error("[relay] Failed to parse server message:", e);
        }
      });

      this.serverWs.on("close", () => {
        console.error("[relay] Disconnected from relay server");
        this.extensionConnected = false;
        this.rejectAllPending("Disconnected from relay server");
      });

      this.serverWs.on("error", (err) => {
        console.error("[relay] Client connection error:", err.message);
        reject(err);
      });
    });
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    if (msg.type === "extension_status") {
      this.extensionConnected = msg.connected as boolean;
      console.error(`[relay] Extension ${this.extensionConnected ? "connected" : "disconnected"}`);
      if (!this.extensionConnected) {
        this.rejectAllPending("Extension disconnected");
      }
      return;
    }

    // Response to one of our pending requests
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
  }

  // --- Public API (same interface for both modes) ---

  send(type: string, payload: Record<string, unknown> = {}, timeoutMs: number = 30_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const ws = this.mode === "server" ? this.extensionWs : this.serverWs;

      if (!ws || ws.readyState !== WebSocket.OPEN) {
        reject(new Error("Extension not connected. Load the browser-relay extension and ensure it connects to the WebSocket server."));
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
    return this.send("cdp", { method, params, tabId: this.attachedTabId }, timeoutMs);
  }

  getStatus(): ExtensionStatus {
    return {
      connected: this.extensionConnected,
      attached: this.attachedTabId !== null,
      tabId: this.attachedTabId ?? undefined,
    };
  }

  isConnected(): boolean {
    return this.extensionConnected;
  }

  isAttached(): boolean {
    return this.extensionConnected && this.attachedTabId !== null;
  }

  setAttachedTab(tabId: number | null): void {
    this.attachedTabId = tabId;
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
    for (const [id, req] of this.pending) {
      req.reject(new Error(reason));
      clearTimeout(req.timer);
    }
    this.pending.clear();
  }

  async close(): Promise<void> {
    if (this.keepaliveInterval) {
      clearInterval(this.keepaliveInterval);
    }
    this.rejectAllPending("Server shutting down");

    if (this.mode === "server") {
      // Tell extension to detach our tab
      if (this.extensionWs?.readyState === WebSocket.OPEN && this.attachedTabId !== null) {
        this.extensionWs.send(JSON.stringify({
          type: "client_disconnect",
          clientId: this.clientId,
        }));
      }
      this.wss?.close();
    } else {
      // Tell server we're disconnecting (server handles cleanup)
      this.serverWs?.close();
    }
  }
}
