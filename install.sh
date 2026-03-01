#!/bin/bash
# Browser Relay — Install MCP config into any project
# Usage: browser-relay-install [project_dir]
# If no dir given, installs in current directory

RELAY_MCP='{
  "mcpServers": {
    "browser-relay": {
      "command": "node",
      "args": ["/Users/applesnapple/Documents/ai_projects/browser-relay/server/dist/index.js"]
    }
  }
}'

install_mcp() {
  local dir="$1"

  # If .mcp.json exists, merge browser-relay into it
  if [ -f "$dir/.mcp.json" ]; then
    if grep -q "browser-relay" "$dir/.mcp.json" 2>/dev/null; then
      echo "✓ $dir — already has browser-relay"
      return
    fi
    # Merge into existing
    python3 -c "
import json, sys
with open('$dir/.mcp.json') as f:
    existing = json.load(f)
existing.setdefault('mcpServers', {})['browser-relay'] = {
    'command': 'node',
    'args': ['/Users/applesnapple/Documents/ai_projects/browser-relay/server/dist/index.js']
}
with open('$dir/.mcp.json', 'w') as f:
    json.dump(existing, f, indent=2)
    f.write('\n')
"
    echo "✓ $dir — merged browser-relay into existing .mcp.json"
  else
    echo "$RELAY_MCP" > "$dir/.mcp.json"
    echo "✓ $dir — created .mcp.json"
  fi
}

# If arg given, install there. Otherwise current dir.
if [ -n "$1" ]; then
  install_mcp "$1"
else
  install_mcp "$(pwd)"
fi
