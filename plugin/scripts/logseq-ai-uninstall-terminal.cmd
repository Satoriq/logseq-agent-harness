@echo off
setlocal DisableDelayedExpansion
set "LOGSEQ_AI_TERMINAL=1"
"%~dp0launch-bridge.cmd" uninstall
