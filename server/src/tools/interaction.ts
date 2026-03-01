import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Relay } from "../relay.js";

export function registerInteractionTools(server: McpServer, relay: Relay): void {
  server.tool(
    "click",
    "Click on an element matching a CSS selector",
    {
      selector: z.string().describe("CSS selector of the element to click"),
    },
    async ({ selector }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        // Get element position and click it
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (!el) return { error: 'Element not found: ${selector}' };
              const rect = el.getBoundingClientRect();
              const x = rect.x + rect.width / 2;
              const y = rect.y + rect.height / 2;
              return { x, y, tag: el.tagName, text: el.textContent?.slice(0, 50) };
            })()
          `,
          returnByValue: true,
        }) as { result?: { value?: { error?: string; x?: number; y?: number; tag?: string; text?: string } } };

        const val = result?.result?.value;
        if (!val || val.error) {
          return { content: [{ type: "text", text: val?.error ?? "Element not found" }] };
        }

        // Dispatch mouse events
        await relay.sendCDP("Input.dispatchMouseEvent", {
          type: "mousePressed",
          x: val.x!,
          y: val.y!,
          button: "left",
          clickCount: 1,
        });
        await relay.sendCDP("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          x: val.x!,
          y: val.y!,
          button: "left",
          clickCount: 1,
        });

        return {
          content: [{ type: "text", text: `Clicked <${val.tag}> "${val.text?.trim()}" at (${Math.round(val.x!)}, ${Math.round(val.y!)})` }],
        };
      } catch (e) {
        return { content: [{ type: "text", text: `Error clicking: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "type",
    "Type text character by character (for inputs that need keystroke events)",
    {
      selector: z.string().describe("CSS selector of the input element"),
      text: z.string().describe("Text to type"),
    },
    async ({ selector, text }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        // Focus the element first
        await relay.sendCDP("Runtime.evaluate", {
          expression: `document.querySelector(${JSON.stringify(selector)})?.focus()`,
          returnByValue: true,
        });

        // Type each character
        for (const char of text) {
          await relay.sendCDP("Input.dispatchKeyEvent", {
            type: "keyDown",
            text: char,
            key: char,
          });
          await relay.sendCDP("Input.dispatchKeyEvent", {
            type: "keyUp",
            key: char,
          });
        }

        return { content: [{ type: "text", text: `Typed "${text}" into ${selector}` }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error typing: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "fill",
    "Set the value of an input element directly (faster than type)",
    {
      selector: z.string().describe("CSS selector of the input element"),
      value: z.string().describe("Value to set"),
    },
    async ({ selector, value }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (!el) return { error: 'Element not found' };
              const nativeSetter = Object.getOwnPropertyDescriptor(
                window.HTMLInputElement.prototype, 'value'
              )?.set || Object.getOwnPropertyDescriptor(
                window.HTMLTextAreaElement.prototype, 'value'
              )?.set;
              if (nativeSetter) nativeSetter.call(el, ${JSON.stringify(value)});
              else el.value = ${JSON.stringify(value)};
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return { ok: true };
            })()
          `,
          returnByValue: true,
        }) as { result?: { value?: { error?: string; ok?: boolean } } };

        const val = result?.result?.value;
        if (val?.error) {
          return { content: [{ type: "text", text: val.error }] };
        }
        return { content: [{ type: "text", text: `Filled ${selector} with "${value}"` }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error filling: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "scroll",
    "Scroll the page or an element",
    {
      direction: z.enum(["up", "down", "left", "right"]).describe("Direction to scroll"),
      amount: z.number().optional().default(300).describe("Pixels to scroll (default 300)"),
      selector: z.string().optional().describe("CSS selector of element to scroll (default: window)"),
    },
    async ({ direction, amount, selector }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const dx = direction === "right" ? amount : direction === "left" ? -amount : 0;
        const dy = direction === "down" ? amount : direction === "up" ? -amount : 0;
        const target = selector
          ? `document.querySelector(${JSON.stringify(selector)})`
          : "window";

        await relay.sendCDP("Runtime.evaluate", {
          expression: `${target}.scrollBy(${dx}, ${dy})`,
          returnByValue: true,
        });

        return { content: [{ type: "text", text: `Scrolled ${direction} by ${amount}px` }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error scrolling: ${(e as Error).message}` }] };
      }
    }
  );

  server.tool(
    "select_option",
    "Select an option in a <select> element",
    {
      selector: z.string().describe("CSS selector of the <select> element"),
      value: z.string().describe("Value of the option to select"),
    },
    async ({ selector, value }) => {
      if (!relay.isAttached()) {
        return { content: [{ type: "text", text: "Error: No tab attached." }] };
      }
      try {
        const result = await relay.sendCDP("Runtime.evaluate", {
          expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (!el) return { error: 'Element not found' };
              el.value = ${JSON.stringify(value)};
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return { selected: el.value };
            })()
          `,
          returnByValue: true,
        }) as { result?: { value?: { error?: string; selected?: string } } };

        const val = result?.result?.value;
        if (val?.error) {
          return { content: [{ type: "text", text: val.error }] };
        }
        return { content: [{ type: "text", text: `Selected "${val?.selected}" in ${selector}` }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error selecting: ${(e as Error).message}` }] };
      }
    }
  );
}
