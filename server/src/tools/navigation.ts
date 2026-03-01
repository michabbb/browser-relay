import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Relay } from "../relay.js";

export function registerNavigationTools(server: McpServer, relay: Relay): void {
  server.tool(
    "navigate",
    "Navigate to a URL in the attached browser tab",
    { url: z.string().describe("The URL to navigate to") },
    async ({ url }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached. Use attach_tab first." }] };
      }
      try {
        await relay.sendCDP("Page.navigate", { url });
        // Wait briefly for navigation to start
        await new Promise((r) => setTimeout(r, 500));
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: "document.readyState",
          returnByValue: true,
        }) as { result?: { value?: string } };
        const readyState = result?.result?.value ?? "unknown";
        return { content: [{ type: "text", text: `Navigated to ${url} (readyState: ${readyState})` }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error navigating: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "go_back",
    "Navigate back in browser history",
    {},
    async () => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        await relay.sendCDP("Runtime.evaluate", {
          expression: "window.history.back()",
          returnByValue: true,
        });
        await new Promise((r) => setTimeout(r, 500));
        return { content: [{ type: "text", text: "Navigated back" }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "go_forward",
    "Navigate forward in browser history",
    {},
    async () => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        await relay.sendCDP("Runtime.evaluate", {
          expression: "window.history.forward()",
          returnByValue: true,
        });
        await new Promise((r) => setTimeout(r, 500));
        return { content: [{ type: "text", text: "Navigated forward" }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "reload",
    "Reload the current page",
    {},
    async () => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        await relay.sendCDP("Page.reload", {});
        await new Promise((r) => setTimeout(r, 1000));
        return { content: [{ type: "text", text: "Page reloaded" }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );
}
