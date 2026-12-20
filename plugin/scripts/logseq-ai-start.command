#!/bin/bash
source "$(dirname -- "${BASH_SOURCE[0]}")/run-in-background.sh" || exit 1
echo 'Starting the Logseq AI Bridge for this session…'
run_in_background start-session.sh 'Logseq AI could not start the Bridge' --no-download && echo 'Done. You can close this window.'
