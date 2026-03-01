import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Relay } from "../relay.js";

export function registerPageInfoTools(server: McpServer, relay: Relay): void {
  server.tool(
    "screenshot",
    "Take a screenshot of the current page",
    {
      quality: z.number().optional().default(70).describe("JPEG quality 1-100 (default 70)"),
      fullPage: z.boolean().optional().default(false).describe("Capture full scrollable page (default false)"),
    },
    async ({ quality, fullPage }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        let clip: Record<string, unknown> | undefined;
        if (fullPage) {
          // Get full page dimensions
          const metrics = await relay.sendCDP("Page.getLayoutMetrics", {}) as {
            contentSize?: { width: number; height: number };
          };
          if (metrics?.contentSize) {
            clip = {
              x: 0,
              y: 0,
              width: metrics.contentSize.width,
              height: metrics.contentSize.height,
              scale: 1,
            };
          }
        }

        const params: Record<string, unknown> = {
          format: "jpeg",
          quality,
        };
        if (clip) params.clip = clip;

        const result = await relay.sendCDP("Page.captureScreenshot", params, 15_000) as {
          data?: string;
        };

        if (!result?.data) {
          return { content: [{ type: "text", text: "Failed to capture screenshot" }] };
        }

        return {
          content: [{
            type: "image",
            data: result.data,
            mimeType: "image/jpeg",
          }],
        };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "get_title",
    "Get the page title",
    {},
    async () => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: "document.title",
          returnByValue: true,
        }) as { result?: { value?: string } };

        return { content: [{ type: "text", text: result?.result?.value ?? "(no title)" }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "get_url",
    "Get the current page URL",
    {},
    async () => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: "window.location.href",
          returnByValue: true,
        }) as { result?: { value?: string } };

        return { content: [{ type: "text", text: result?.result?.value ?? "(unknown)" }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "get_status",
    "Get the connection status of the browser relay",
    {},
    async () => {
      const status = relay.getStatus();
      return {
        content: [{
          type: "text",
          text: JSON.stringify(status, null, 2),
        }],
      };
    }
  );
}
