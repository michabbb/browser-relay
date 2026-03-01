import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Relay } from "../relay.js";

export function registerEvaluateTools(server: McpServer, relay: Relay): void {
  server.tool(
    "evaluate",
    "Execute arbitrary JavaScript in the page and return the result",
    {
      expression: z.string().describe("JavaScript expression to evaluate"),
    },
    async ({ expression }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression,
          returnByValue: true,
          awaitPromise: true,
        }) as {
          result?: { value?: unknown; type?: string; description?: string };
          exceptionDetails?: { exception?: { description?: string }; text?: string };
        };

        if (result?.exceptionDetails) {
          const errMsg = result.exceptionDetails.exception?.description
            ?? result.exceptionDetails.text
            ?? "Unknown error";
          return { content: [{ type: "text", text: `JS Error: ${errMsg}` }] };
        }

        const val = result?.result?.value;
        if (val === undefined) {
          return { content: [{ type: "text", text: `(${result?.result?.type ?? "undefined"})` }] };
        }
        const text = typeof val === "string" ? val : JSON.stringify(val, null, 2);
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "wait_for_selector",
    "Wait for an element matching a CSS selector to appear in the page",
    {
      selector: z.string().describe("CSS selector to wait for"),
      timeout: z.number().optional().default(5000).describe("Max wait time in ms (default 5000)"),
    },
    async ({ selector, timeout }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `
            new Promise((resolve, reject) => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (el) { resolve({ found: true, tag: el.tagName }); return; }
              const observer = new MutationObserver(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                if (el) {
                  observer.disconnect();
                  resolve({ found: true, tag: el.tagName });
                }
              });
              observer.observe(document.body, { childList: true, subtree: true });
              setTimeout(() => {
                observer.disconnect();
                resolve({ found: false });
              }, ${timeout});
            })
          `,
          returnByValue: true,
          awaitPromise: true,
        }, timeout + 5000) as { result?: { value?: { found: boolean; tag?: string } } };

        const val = result?.result?.value;
        if (val?.found) {
          return { content: [{ type: "text", text: `Found <${val.tag}> matching ${selector}` }] };
        }
        return { content: [{ type: "text", text: `Timeout: ${selector} not found within ${timeout}ms` }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );
}
