# Browser Relay

MCP server that gives Claude Code full control of your Chrome browser. Navigate pages, click elements, fill forms, take screenshots, run JavaScript — all from your terminal.

```
Claude Code ──(stdio)──> MCP Server ──(WebSocket)──> Chrome Extension ──(CDP)──> Browser Tab
```

Multiple Claude Code sessions can run simultaneously, each controlling their own tab.

## Setup

### 1. Build the server

```bash
git clone https://github.com/augarrett/browser-relay.git
cd browser-relay/server
npm install
npm run build
```

### 2. Install the Chrome extension

#### Option A: Load unpacked (for development / personal use)

1. Open `chrome://extensions/` in Chrome
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select the `browser-relay/extension/` folder
4. The extension badge shows **ON** (green) when connected, **OFF** (red) when not

#### Option B: Install from Chrome Web Store (coming soon)

Once published, install directly from the Chrome Web Store — no developer mode needed.

### 3. Add to your project

Run the install script to add `.mcp.json` to any project:

```bash
# Install to a specific project
./install.sh /path/to/your/project

# Or manually create .mcp.json in your project root:
cat > /path/to/your/project/.mcp.json << 'EOF'
{
  "mcpServers": {
    "browser-relay": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/browser-relay/server/dist/index.js"]
    }
  }
}
EOF
```

### 4. Restart Claude Code

```
/restart
```

Check `/mcp` — browser-relay should show as connected. Run `get_status` to verify the extension is linked.

## Tools (23)

### Tab Management
| Tool | Description |
|------|-------------|
| `get_status` | Connection status (includes mode: server/client) |
| `list_tabs` | List all open Chrome tabs |
| `create_tab` | Open a new background tab (won't steal focus) |
| `attach_tab` | Attach debugger to a tab |
| `detach_tab` | Detach debugger from current tab |
| `close_tab` | Close a tab |

### Navigation
| Tool | Description |
|------|-------------|
| `navigate` | Go to a URL |
| `go_back` | Browser back |
| `go_forward` | Browser forward |
| `reload` | Reload page |

### Interaction
| Tool | Description |
|------|-------------|
| `click` | Click element by CSS selector |
| `type` | Type text keystroke-by-keystroke |
| `fill` | Set input value directly (faster than type) |
| `scroll` | Scroll page or element |
| `select_option` | Select dropdown option |

### Query
| Tool | Description |
|------|-------------|
| `query_selector` | Get element details by CSS selector |
| `query_selector_all` | Get all matching elements |
| `get_text` | Get text content of element |
| `get_attribute` | Get attribute value |

### Page Info
| Tool | Description |
|------|-------------|
| `screenshot` | Capture page as JPEG |
| `get_title` | Get page title |
| `get_url` | Get current URL |

### Advanced
| Tool | Description |
|------|-------------|
| `evaluate` | Run arbitrary JavaScript in the page |
| `wait_for_selector` | Wait for element to appear |

## Usage

### Basic workflow

```
get_status              → verify connected
create_tab("https://example.com")  → opens tab in background
attach_tab(TAB_ID)      → attach debugger
screenshot              → see the page
click("button.submit")  → interact
screenshot              → verify result
close_tab(TAB_ID)       → clean up
```

### Example prompts for Claude Code

```
Use browser-relay to go to localhost:3000 and click through every page,
taking a screenshot of each one.
```

```
Navigate to the staging site, fill out the registration form with test
data, submit it, and screenshot the confirmation page.
```

```
Open TradingView, pull up AAPL and SPY charts, and give me a quick
technical analysis based on what you see.
```

### /browse skill (optional)

Copy the skill file for a convenient `/browse` command:

```bash
mkdir -p ~/.claude/commands
cp browse.md ~/.claude/commands/browse.md
```

Then use it like:

```
/browse go to my dashboard and screenshot all the pages
```

The skill automatically creates a new background tab, does the work, and cleans up.

## Multi-Session Support

Multiple Claude Code sessions share one relay automatically:

- **First session** starts the WebSocket server on port 9876
- **Additional sessions** detect the port is in use and connect as clients
- Each session gets a unique `clientId` and controls its own tab
- If the server session exits, clients auto-reconnect when a new server starts

No configuration needed — it just works.

## Architecture

```
browser-relay/
├── extension/
│   ├── manifest.json         # Chrome MV3 manifest
│   ├── service-worker.js     # WebSocket client + CDP bridge
│   ├── popup.html/js         # Extension popup UI
│   └── icons/                # Extension icons
├── server/
│   ├── src/
│   │   ├── index.ts          # MCP server entry point
│   │   ├── relay.ts          # WebSocket relay (server/client modes)
│   │   └── tools/            # MCP tool implementations
│   │       ├── index.ts      # Tab management tools
│   │       ├── navigation.ts # navigate, go_back, go_forward, reload
│   │       ├── interaction.ts# click, type, fill, scroll, select_option
│   │       ├── query.ts      # query_selector, get_text, get_attribute
│   │       ├── page-info.ts  # screenshot, get_title, get_url, get_status
│   │       └── evaluate.ts   # evaluate, wait_for_selector
│   └── dist/                 # Compiled JS (gitignored, run npm run build)
├── install.sh                # Add .mcp.json to any project
└── browse.md                 # /browse skill for Claude Code
```

### How it works

1. Claude Code launches the MCP server via stdio (from `.mcp.json`)
2. The server opens a WebSocket on port 9876
3. The Chrome extension connects to the WebSocket
4. Tool calls flow: Claude Code -> MCP Server -> WebSocket -> Extension -> Chrome Debugger Protocol -> Browser
5. Results flow back the same path

The extension uses Chrome's `chrome.debugger` API (CDP 1.3) for all browser interaction — same protocol as Chrome DevTools.

## Troubleshooting

**`get_status` shows `connected: false`**
- Check the Chrome extension is loaded and enabled at `chrome://extensions/`
- Click the extension icon — it should show "Connected"
- If it says "OFF", the WebSocket isn't connected. Try reloading the extension.

**`/mcp` doesn't show browser-relay**
- Verify `.mcp.json` exists in your project's git root
- Check the path in `.mcp.json` points to the correct `dist/index.js`
- Run `/restart` in Claude Code

**Chrome shows "Extension is debugging this browser" banner**
- This is expected and unavoidable when using `chrome.debugger`
- The banner disappears when you `detach_tab` or `close_tab`

**Multi-session: second session shows `connected: false`**
- Run `/restart` in the failing session to reconnect
- Check `get_status` — the `mode` field shows "server" or "client"
- The client auto-reconnects every 2 seconds if the connection drops

**Tool calls timeout**
- The extension's service worker may have suspended (Chrome MV3 limitation)
- Click any Chrome tab to wake it, then retry
- The keepalive ping every 20s helps prevent this

## Notes

- Works with any site Chrome can reach: localhost, LAN, Tailscale, public URLs
- Screenshots are JPEG (quality 70) to keep message sizes reasonable
- `create_tab` opens tabs with `active: false` so Chrome won't steal focus
- Never use `console.log` in server code — it corrupts the stdio MCP protocol (use `console.error`)
- Only one debugger session per tab — close DevTools if it conflicts

## Publishing the Chrome Extension

To publish to the Chrome Web Store so others can install with one click:

### 1. Register as a Chrome Web Store developer

- Go to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
- Sign in with your Google account
- Pay the one-time $5 registration fee

### 2. Prepare the extension

The extension is already structured correctly (`manifest.json`, icons, service worker). Package it:

```bash
cd browser-relay/extension
zip -r ../browser-relay-extension.zip . -x ".*"
```

### 3. Upload and publish

1. In the Developer Dashboard, click **New Item**
2. Upload `browser-relay-extension.zip`
3. Fill in the listing details:
   - **Name**: Browser Relay
   - **Summary**: Bridges Claude Code to your browser via Chrome DevTools Protocol
   - **Description**: MCP server that gives Claude Code full control of Chrome — navigate, click, screenshot, fill forms, run JavaScript. Supports multiple simultaneous sessions.
   - **Category**: Developer Tools
   - **Screenshots**: Take screenshots of the extension popup showing connected status
4. Set **Visibility** (Public, Unlisted, or Private)
5. Click **Submit for Review**

Review typically takes 1-3 business days. Once approved, anyone can install it from the Chrome Web Store.

### 4. What users need after installing from the store

The extension is only half the setup. Users still need to:
1. Clone this repo and build the server (`npm install && npm run build`)
2. Add `.mcp.json` to their project (or run `install.sh`)
3. Restart Claude Code

The extension auto-connects to `ws://localhost:9876` when the MCP server starts.

## License

MIT
