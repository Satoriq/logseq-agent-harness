#!/usr/bin/env bash
# Stops and removes only this user's Logseq AI Orchestrator LaunchAgent. It keeps notes, chats and RAG data.

set -euo pipefail

label='local.logseq-ai.orchestrator'
plist="$HOME/Library/LaunchAgents/${label}.plist"
uid="$(id -u)"

launchctl bootout "gui/${uid}/${label}" >/dev/null 2>&1 || true
rm -f -- "$plist"
# The Logseq AI app needs the Orchestrator: it stops too. It stays installed; remove it in the plugin settings.
pkill -f -- "$HOME/Applications/Logseq AI.app/Contents/" >/dev/null 2>&1 || true
printf '%s\n' 'Removed the Logseq AI Orchestrator login service. Local data was kept.'
