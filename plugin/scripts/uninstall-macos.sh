#!/usr/bin/env bash
# Stops and removes only this user's Logseq AI Bridge LaunchAgent. It keeps notes, chats and RAG data.

set -euo pipefail

label='local.logseq-ai.bridge'
plist="$HOME/Library/LaunchAgents/${label}.plist"
uid="$(id -u)"

launchctl bootout "gui/${uid}/${label}" >/dev/null 2>&1 || true
rm -f -- "$plist"
# The Logseq AI app needs the Bridge: it stops too. It stays installed; remove it in the plugin settings.
pkill -f -- "$HOME/Applications/Logseq AI.app/Contents/" >/dev/null 2>&1 || true
printf '%s\n' 'Removed the Logseq AI Bridge login service. Local data was kept.'
