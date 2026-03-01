#!/bin/bash
# Browser Relay — Install MCP config into any project
# Creates a symlink to the canonical .mcp.json so all projects stay in sync.
# Usage: ./install.sh [project_dir ...]
# If no dir given, installs in current directory.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CANONICAL="$SCRIPT_DIR/.mcp.json"

install_mcp() {
  local dir="$1"
  local target="$dir/.mcp.json"

  if [ -L "$target" ]; then
    echo "✓ $dir — already symlinked"
    return
  fi

  if [ -f "$target" ]; then
    # Check if it only has browser-relay (safe to replace)
    if python3 -c "
import json, sys
with open('$target') as f:
    data = json.load(f)
keys = list(data.get('mcpServers', {}).keys())
if keys == ['browser-relay']:
    sys.exit(0)
sys.exit(1)
" 2>/dev/null; then
      rm "$target"
      ln -s "$CANONICAL" "$target"
      echo "✓ $dir — replaced copy with symlink"
    else
      # Has other MCP servers, merge browser-relay in (don't symlink)
      if grep -q "browser-relay" "$target" 2>/dev/null; then
        echo "✓ $dir — already has browser-relay (has other servers, keeping as file)"
      else
        python3 -c "
import json
with open('$target') as f:
    existing = json.load(f)
existing.setdefault('mcpServers', {})['browser-relay'] = {
    'command': 'node',
    'args': ['$SCRIPT_DIR/server/dist/index.js']
}
with open('$target', 'w') as f:
    json.dump(existing, f, indent=2)
    f.write('\n')
"
        echo "✓ $dir — merged browser-relay (has other servers, keeping as file)"
      fi
    fi
  else
    ln -s "$CANONICAL" "$target"
    echo "✓ $dir — created symlink"
  fi
}

if [ $# -gt 0 ]; then
  for dir in "$@"; do
    install_mcp "$dir"
  done
else
  install_mcp "$(pwd)"
fi
