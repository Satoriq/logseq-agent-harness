#!/bin/bash
# Opened by the panel's Uninstall button on macOS.

source "$(dirname -- "${BASH_SOURCE[0]}")/run-in-background.sh" || exit 1
echo 'Removing the Logseq AI Orchestrator service…'
run_in_background uninstall-macos.sh 'Logseq AI could not uninstall the Orchestrator' && echo 'Done. You can close this window.'
