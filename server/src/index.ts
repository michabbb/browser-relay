import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Relay } from "./relay.js";
import { registerAllTools } from "./tools/index.js";
import { randomUUID } from "crypto";

const clientId = randomUUID().slice(0, 8);
const relay = new Relay(9876, clientId);

// Start relay (server mode or client mode)
await relay.start();

const server = new McpServer({
  name: "browser-relay",
  version: "2.0.0",
});

registerAllTools(server, relay);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`[browser-relay] MCP server started (${relay.getMode()} mode, clientId: ${clientId})`);

// Graceful shutdown
process.on("SIGINT", async () => {
  console.error("[browser-relay] Shutting down...");
  await relay.close();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.error("[browser-relay] Shutting down...");
  await relay.close();
  process.exit(0);
});
