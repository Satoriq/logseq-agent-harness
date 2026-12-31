@echo off
setlocal DisableDelayedExpansion
set "LOGSEQ_AI_TERMINAL=0"
"%~dp0launch-orchestrator.cmd" uninstall
