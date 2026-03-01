import { WebSocketServer, WebSocket } from "ws";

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
  private wss: WebSocketServer;
  private client: WebSocket | null = null;
  private pending = new Map<string, PendingRequest>();
  private nextId = 1;
  private status: ExtensionStatus = { connected: false, attached: false };
  private keepaliveInterval: ReturnType<typeof setInterval> | null = null;

  constructor(port: number = 9876) {
    this.wss = new WebSocketServer({ port });
    console.error(`[relay] WebSocket server listening on port ${port}`);

    this.wss.on("connection", (ws) => {
      console.error("[relay] Extension connected");
      this.client = ws;
      this.status.connected = true;

      this.keepaliveInterval = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "keepalive" }));
        }
      }, 20_000);

      ws.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString());
          this.handleMessage(msg);
        } catch (e) {
          console.error("[relay] Failed to parse message:", e);
        }
      });

      ws.on("close", () => {
        console.error("[relay] Extension disconnected");
        this.client = null;
        this.status = { connected: false, attached: false };
        if (this.keepaliveInterval) {
          clearInterval(this.keepaliveInterval);
          this.keepaliveInterval = null;
        }
        // Reject all pending requests
        for (const [id, req] of this.pending) {
          req.reject(new Error("Extension disconnected"));
          clearTimeout(req.timer);
          this.pending.delete(id);
        }
      });

      ws.on("error", (err) => {
        console.error("[relay] WebSocket error:", err.message);
      });
    });
  }

  private handleMessage(msg: Record<string, unknown>): void {
    if (msg.type === "keepalive") return;

    if (msg.type === "status") {
      this.status = {
        connected: true,
        attached: msg.attached as boolean,
        tabId: msg.tabId as number | undefined,
        tabTitle: msg.tabTitle as string | undefined,
        tabUrl: msg.tabUrl as string | undefined,
      };
      console.error("[relay] Status update:", JSON.stringify(this.status));
      return;
    }

    // Response to a pending request
    const id = msg.id as string;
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

  send(type: string, payload: Record<string, unknown> = {}, timeoutMs: number = 30_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.client || this.client.readyState !== WebSocket.OPEN) {
        reject(new Error("Extension not connected. Load the browser-relay extension and ensure it connects to the WebSocket server."));
        return;
      }

      const id = String(this.nextId++);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Request ${id} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });

      const msg = JSON.stringify({ id, type, ...payload });
      this.client.send(msg);
    });
  }

  sendCDP(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<unknown> {
    return this.send("cdp", { method, params }, timeoutMs);
  }

  getStatus(): ExtensionStatus {
    return { ...this.status };
  }

  isConnected(): boolean {
    return this.status.connected;
  }

  isAttached(): boolean {
    return this.status.connected && this.status.attached;
  }

  async close(): Promise<void> {
    if (this.keepaliveInterval) {
      clearInterval(this.keepaliveInterval);
    }
    for (const [id, req] of this.pending) {
      req.reject(new Error("Server shutting down"));
      clearTimeout(req.timer);
    }
    this.pending.clear();
    this.wss.close();
  }
}
