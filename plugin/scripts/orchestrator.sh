#!/usr/bin/env bash
# Runs any Orchestrator command with the same runtime the setup uses, so no separate Node is needed.
#
# Usage: bash orchestrator.sh doctor | token | connect claude-desktop | …

set -euo pipefail
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"

find_orchestrator
ensure_node >&2
exec "$node_bin" "$orchestrator_script" "$@"
