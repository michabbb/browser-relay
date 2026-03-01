import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Relay } from "../relay.js";
import { registerNavigationTools } from "./navigation.js";
import { registerInteractionTools } from "./interaction.js";
import { registerQueryTools } from "./query.js";
import { registerPageInfoTools } from "./page-info.js";
import { registerEvaluateTools } from "./evaluate.js";

export function registerAllTools(server: McpServer, relay: Relay): void {
  registerNavigationTools(server, relay);
  registerInteractionTools(server, relay);
  registerQueryTools(server, relay);
  registerPageInfoTools(server, relay);
  registerEvaluateTools(server, relay);

  // Connection management tools
  registerConnectionTools(server, relay);
}

function registerConnectionTools(server: McpServer, relay: Relay): void {
  server.tool(
    "list_tabs",
    "List all open browser tabs",
    {},
    async () => {
      try {
        const result = await relay.send("list_tabs");
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "create_tab",
    "Create a new browser tab (opens in background, won't steal focus)",
    {
      url: z.string().optional().describe("URL to open (default: about:blank)"),
    },
    async ({ url }) => {
      try {
        const result = await relay.send("create_tab", { url });
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "attach_tab",
    "Attach the debugger to a browser tab by its tab ID",
    {
      tabId: z.number().describe("The Chrome tab ID to attach to"),
    },
    async ({ tabId }) => {
      try {
        const result = await relay.send("attach_tab", { tabId });
        relay.setAttachedTab(tabId);
        console.error(`[tools] attach_tab: set tabId=${tabId}, clientId=${relay.getClientId()}`);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "close_tab",
    "Close a browser tab by its tab ID",
    {
      tabId: z.number().describe("The Chrome tab ID to close"),
    },
    async ({ tabId }) => {
      try {
        await relay.send("detach_tab");
        relay.setAttachedTab(null);
        const result = await relay.send("close_tab", { tabId });
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "detach_tab",
    "Detach the debugger from the currently attached tab",
    {},
    async () => {
      try {
        const result = await relay.send("detach_tab");
        relay.setAttachedTab(null);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );
}
