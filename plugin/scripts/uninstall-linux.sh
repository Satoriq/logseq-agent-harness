#!/usr/bin/env bash
# Stops the Orchestrator and removes it from login. It keeps notes, chats, RAG data and a downloaded Node.

set -euo pipefail
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"

# The Orchestrator itself knows best how to stop. Without a Node for it, removing the files is still enough.
if find_orchestrator 2>/dev/null && { find_existing_node || find_linux_logseq; }; then
  "$node_bin" "$orchestrator_script" agent uninstall || true
fi

config_dir="${XDG_CONFIG_HOME:-$HOME/.config}"
unit='logseq-ai-orchestrator.service'
if command -v systemctl >/dev/null 2>&1; then
  systemctl --user disable --now "$unit" >/dev/null 2>&1 || true
fi
rm -f -- "$config_dir/systemd/user/$unit" "$config_dir/autostart/logseq-ai-orchestrator.desktop"
# The Logseq AI app needs the Orchestrator: it stops too. It stays installed; remove it in the plugin settings.
pkill -f -- "$HOME/.local/share/logseq-ai/helper/runtime/" >/dev/null 2>&1 || true
remove_setup_link
# Left by plugin versions before 0.1.123.
rm -f -- "$(logseq_ai_data_directory)/run-orchestrator.sh" "$(logseq_ai_data_directory)/orchestrator.pid"
if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload >/dev/null 2>&1 || true
fi
printf '%s\n' 'Removed the Logseq AI Orchestrator from login. Local data was kept.'
