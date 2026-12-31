#!/usr/bin/env bash
# Starts the local Orchestrator without changing login settings.
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
find_orchestrator
ensure_node "${1:-}"
exec "$node_bin" "$orchestrator_script" session
