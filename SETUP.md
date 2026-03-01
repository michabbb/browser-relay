# Browser Relay — MCP Tool for Chrome

Custom MCP tool that lets Claude Code interact with your real Chrome browser via a Chrome extension + WebSocket relay.

```
Claude Code ──(stdio)──> MCP Server + WS Server (Node.js) <──(WebSocket)──> Chrome Extension (MV3) ──(chrome.debugger)──> Your Browser Tab
```

## Installation

### 1. Clone and build the server

```bash
git clone https://github.com/augarrett/browser-relay.git
cd browser-relay/server
npm install
npm run build
```

### 2. Load the Chrome extension

1. Open `chrome://extensions/` in Chrome
2. Enable **Developer mode** (toggle in top-right)
3. Click **Load unpacked**
4. Select the `browser-relay/extension/` folder
5. Extension badge should appear — red ("OFF") until server starts

### 3. Add MCP config to your project

Create or update `.mcp.json` in your project root:

```json
{
  "mcpServers": {
    "browser-relay": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/browser-relay/server/dist/index.js"]
    }
  }
}
```

### 4. Restart Claude Code

```
/restart
```

The MCP server auto-starts via `.mcp.json`. The Chrome extension badge turns green ("ON") when connected.

## How It Works

- Claude Code launches the MCP server via stdio
- The server also starts a WebSocket server on port 9876
- The Chrome extension auto-connects to the WebSocket
- Claude sends commands → server relays to extension → extension uses Chrome Debugger Protocol → results flow back
- **Always works** as long as: Chrome is open, extension is loaded, and `.mcp.json` points to the compiled server

## Available MCP Tools (21)

| Tool | Description |
|------|-------------|
| `get_status` | Check relay connection status |
| `list_tabs` | List all open Chrome tabs |
| `attach_tab` | Attach debugger to a tab (required before other commands) |
| `detach_tab` | Detach debugger from current tab |
| `navigate` | Go to a URL |
| `go_back` | Browser back button |
| `go_forward` | Browser forward button |
| `reload` | Reload current page |
| `screenshot` | Capture page as JPEG image |
| `get_title` | Get page title |
| `get_url` | Get current URL |
| `click` | Click element by CSS selector |
| `type` | Type text keystroke-by-keystroke |
| `fill` | Set input value directly (faster) |
| `scroll` | Scroll page or element |
| `select_option` | Select dropdown option |
| `query_selector` | Get element details by CSS selector |
| `query_selector_all` | Get all matching elements |
| `get_text` | Get text content of element |
| `get_attribute` | Get attribute value from element |
| `evaluate` | Run arbitrary JavaScript in the page |
| `wait_for_selector` | Wait for element to appear |

## Quick Test Sequence

```
1. get_status          → should show connected: true
2. list_tabs           → pick a tab ID
3. attach_tab(tabId)   → attaches debugger (Chrome shows banner)
4. navigate("https://example.com")
5. get_title           → "Example Domain"
6. screenshot          → should see the page
7. click("a")          → clicks the "More information..." link
8. get_url             → should show new URL
```

## Using in Claude Code Prompts

Tell Claude to use the browser relay to interact with web pages:

```
Use browser-relay to navigate to http://localhost:3000, take a screenshot,
and click through each page of the app to verify it works.
```

```
Attach to my open Chrome tab running the dashboard, screenshot it,
and tell me what you see.
```

```
Use browser-relay to fill out the login form on http://localhost:8080
with username "admin" and password "test123", then click submit.
```

## File Structure

```
browser-relay/
├── package.json              # Root scripts (build, start, dev)
├── .mcp.json                 # Local MCP config
├── SETUP.md                  # This file
├── extension/
│   ├── manifest.json         # Chrome MV3 manifest
│   ├── service-worker.js     # Background script (WS + debugger)
│   ├── popup.html            # Extension popup UI
│   ├── popup.js              # Popup logic
│   └── icons/                # Extension icons
└── server/
    ├── package.json          # Node.js dependencies
    ├── tsconfig.json         # TypeScript config
    └── src/
        ├── index.ts          # MCP server entry point
        ├── relay.ts          # WebSocket relay
        └── tools/
            ├── index.ts      # Tool registration
            ├── navigation.ts # navigate, go_back, go_forward, reload
            ├── interaction.ts# click, type, fill, scroll, select_option
            ├── query.ts      # query_selector, query_selector_all, get_text, get_attribute
            ├── page-info.ts  # screenshot, get_title, get_url, get_status
            └── evaluate.ts   # evaluate, wait_for_selector
```

## Known Behaviors

- Chrome shows "Extension is debugging this browser" banner when attached (unavoidable)
- Only one debugger per tab — close DevTools debugger panel if it conflicts
- Extension auto-reconnects every 3s if server isn't running
- Screenshots are JPEG quality 70 to keep message size reasonable
- Never use console.log in server code (corrupts stdio MCP protocol)
- Works with any site Chrome can reach (localhost, Tailscale, public URLs)
