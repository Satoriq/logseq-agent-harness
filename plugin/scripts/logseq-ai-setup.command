#!/bin/bash
# Terminal fallback for the background setup app.

source "$(dirname -- "${BASH_SOURCE[0]}")/run-in-background.sh" || exit 1
echo 'Setting up the Logseq AI Orchestrator…'
run_in_background install-macos.sh 'Logseq AI could not set up the Orchestrator' --no-token && echo 'Done. You can close this window.'
