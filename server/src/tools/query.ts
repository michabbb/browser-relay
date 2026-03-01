import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Relay } from "../relay.js";

export function registerQueryTools(server: McpServer, relay: Relay): void {
  server.tool(
    "query_selector",
    "Find an element matching a CSS selector and return its details",
    {
      selector: z.string().describe("CSS selector"),
    },
    async ({ selector }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (!el) return null;
              const rect = el.getBoundingClientRect();
              return {
                tag: el.tagName,
                id: el.id || undefined,
                className: el.className || undefined,
                text: el.textContent?.slice(0, 200)?.trim(),
                value: el.value ?? undefined,
                href: el.href ?? undefined,
                rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                visible: rect.width > 0 && rect.height > 0,
                childCount: el.children.length,
              };
            })()
          `,
          returnByValue: true,
        }) as { result?: { value?: unknown } };

        const val = result?.result?.value;
        if (!val) {
          return { content: [{ type: "text", text: `No element found for: ${selector}` }] };
        }
        return { content: [{ type: "text", text: JSON.stringify(val, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "query_selector_all",
    "Find all elements matching a CSS selector and return summary info",
    {
      selector: z.string().describe("CSS selector"),
      limit: z.number().optional().default(20).describe("Max elements to return (default 20)"),
    },
    async ({ selector, limit }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `
            (() => {
              const els = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
              const total = els.length;
              return {
                total,
                elements: els.slice(0, ${limit}).map((el, i) => ({
                  index: i,
                  tag: el.tagName,
                  id: el.id || undefined,
                  className: el.className?.toString?.()?.slice(0, 80) || undefined,
                  text: el.textContent?.slice(0, 100)?.trim(),
                  value: el.value ?? undefined,
                  href: el.href ?? undefined,
                })),
              };
            })()
          `,
          returnByValue: true,
        }) as { result?: { value?: unknown } };

        const val = result?.result?.value;
        if (!val) {
          return { content: [{ type: "text", text: `No elements found for: ${selector}` }] };
        }
        return { content: [{ type: "text", text: JSON.stringify(val, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "get_text",
    "Get the text content of an element",
    {
      selector: z.string().describe("CSS selector"),
    },
    async ({ selector }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() ?? null`,
          returnByValue: true,
        }) as { result?: { value?: string | null } };

        const val = result?.result?.value;
        if (val === null || val === undefined) {
          return { content: [{ type: "text", text: `No element found for: ${selector}` }] };
        }
        return { content: [{ type: "text", text: val }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "get_attribute",
    "Get an attribute value from an element",
    {
      selector: z.string().describe("CSS selector"),
      attribute: z.string().describe("Attribute name (e.g. 'href', 'src', 'data-id')"),
    },
    async ({ selector, attribute }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(attribute)}) ?? null`,
          returnByValue: true,
        }) as { result?: { value?: string | null } };

        const val = result?.result?.value;
        if (val === null || val === undefined) {
          return { content: [{ type: "text", text: `No element or attribute found for: ${selector}[${attribute}]` }] };
        }
        return { content: [{ type: "text", text: val }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${(e as Error).message}` }] };
      }
    }
  );
}
