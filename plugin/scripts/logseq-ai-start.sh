#!/usr/bin/env bash
source "$(dirname -- "${BASH_SOURCE[0]}")/run-in-background.sh" || exit 1
run_from_link start-session.sh 'Logseq AI could not start the Orchestrator' --no-download
