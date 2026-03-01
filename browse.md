---
name: browse
description: "Control Chrome browser via browser-relay MCP. Navigate, click, screenshot, fill forms, run JS on any page Chrome can reach."
examples:
  - "/browse screenshot the current page"
  - "/browse navigate to localhost:3000 and click through all pages"
  - "/browse fill out the login form and submit"
---

CRITICAL: You MUST use the `mcp__browser-relay__*` MCP tools for ALL browser interaction. NEVER use bash commands like `open`, `curl`, or `wget` to interact with web pages. The MCP tools give you real browser control — clicking, typing, screenshots, JavaScript execution.

If the `mcp__browser-relay__*` tools are not available in your tool list, tell the user to run `/restart` to reload MCP servers.

## Required Workflow

1. Call `mcp__browser-relay__get_status` to verify the relay is connected
2. Call `mcp__browser-relay__create_tab` with the target URL to open a **new background tab** (Chrome won't steal focus)
3. Call `mcp__browser-relay__attach_tab` with the new tab's ID
4. If you need to go to a different page later, use `mcp__browser-relay__navigate`
5. Call `mcp__browser-relay__screenshot` after every significant action to verify results
6. Execute the user's request using the tools below
7. When done, call `mcp__browser-relay__close_tab` to clean up the tab

IMPORTANT: Always create a NEW tab. Never reuse existing tabs — they may belong to the user or another Claude session. The tab opens in the background so Chrome won't steal focus from the terminal.

## Available MCP Tools (use these, NOT bash)

**Connection & Tab Management:**
- `mcp__browser-relay__get_status` — check relay connection
- `mcp__browser-relay__list_tabs` — list all Chrome tabs
- `mcp__browser-relay__create_tab` — create a new background tab (use this first!)
- `mcp__browser-relay__attach_tab` — attach debugger to a tab (REQUIRED before other tools)
- `mcp__browser-relay__detach_tab` — detach debugger
- `mcp__browser-relay__close_tab` — close a tab when done

**Navigation:**
- `mcp__browser-relay__navigate` — go to a URL
- `mcp__browser-relay__go_back` — browser back
- `mcp__browser-relay__go_forward` — browser forward
- `mcp__browser-relay__reload` — reload page

**Interaction:**
- `mcp__browser-relay__click` — click element by CSS selector
- `mcp__browser-relay__type` — type text keystroke-by-keystroke
- `mcp__browser-relay__fill` — set input value directly (faster)
- `mcp__browser-relay__scroll` — scroll page or element
- `mcp__browser-relay__select_option` — select dropdown option

**Query:**
- `mcp__browser-relay__query_selector` — get element details by CSS selector
- `mcp__browser-relay__query_selector_all` — get all matching elements
- `mcp__browser-relay__get_text` — get text content of element
- `mcp__browser-relay__get_attribute` — get attribute value

**Page Info:**
- `mcp__browser-relay__screenshot` — capture page as JPEG (you can see the image)
- `mcp__browser-relay__get_title` — get page title
- `mcp__browser-relay__get_url` — get current URL

**Advanced:**
- `mcp__browser-relay__evaluate` — run arbitrary JavaScript in the page
- `mcp__browser-relay__wait_for_selector` — wait for element to appear

## Tips

- ALWAYS create a new tab with `create_tab` — never attach to an existing user tab
- The new tab opens in the background — the user stays in their terminal
- Take a `screenshot` after every action to verify it worked
- Use `query_selector_all` to discover what elements are on the page
- For clicking elements with dynamic classes, use `evaluate` with querySelector in JS
- When done, `close_tab` to clean up

## User's request

$ARGUMENTS
