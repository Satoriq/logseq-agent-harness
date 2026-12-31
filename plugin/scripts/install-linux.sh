#!/usr/bin/env bash
# Starts the Orchestrator now and at every login: through systemd where that works, else your desktop's autostart
# folder. Only for your user, without sudo.
#
# Usage: bash install-linux.sh [--no-token [--no-download]]

set -euo pipefail
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"

if [[ "$(id -u)" == 0 ]]; then
  printf '%s\n' 'Run this as your normal user, without sudo: the Orchestrator belongs to your own login.' >&2
  exit 1
fi

remove_setup_link
find_orchestrator
ensure_node "${2:-}"

printf '%s\n' 'Installing or repairing the Logseq AI Orchestrator…'
if ! "$node_bin" "$orchestrator_script" agent install; then
  printf '\n%s\n%s\n' 'The Orchestrator could not be set up to run by itself. You can still use it in a terminal that stays open:' \
    "  bash $(shell_quote "$(script_directory)/orchestrator.sh") start" >&2
  exit 1
fi

[[ "${1:-}" != '--no-token' ]] || exit 0

printf '\n%s\n' 'The Logseq AI panel connects by itself within a few seconds. If it does not, paste this token into the plugin’s Orchestrator token setting:'
"$node_bin" "$orchestrator_script" token
