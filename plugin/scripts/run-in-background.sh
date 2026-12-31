# Shared by what the panel's Orchestrator buttons open on macOS and Linux. It runs the same scripts as the copyable
# commands, without a terminal window. Nothing here prints or logs the Orchestrator token.
#
# Source this file, then: run_in_background <script> <alert title> [script arguments…]

source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh" || exit 1
# A failed step has to reach the panel, so nothing here may end the script by itself.
set +e
terminal_mode="${1:-}"
silent=false

scripts_directory="$(script_directory)"
log_directory="$(logseq_ai_data_directory)/logs"
log_file="$log_directory/setup.log"
# The panel reads this one word to follow the progress: started, ok or failed.
result_file="$scripts_directory/../orchestrator/setup-result.txt"
readonly scripts_directory log_directory log_file result_file
readonly SHELL_TIMEOUT_SECONDS=10
readonly SHOWN_LOG_LINES=4

# An app starts with a bare PATH, so the claude, codex and ollama programs would not be found. This asks your
# login shell for the PATH that a terminal has. The time limit covers a shell that waits for input.
login_shell_path() {
  local limit=(/usr/bin/perl -e 'alarm shift; exec @ARGV')
  [[ "$(uname -s)" == 'Darwin' ]] || limit=(timeout)
  "${limit[@]}" "$SHELL_TIMEOUT_SECONDS" "${SHELL:-/bin/sh}" -ilc /usr/bin/env \
    </dev/null 2>/dev/null | sed -n 's/^PATH=//p' | tail -n 1
}

# The text is passed as arguments, so nothing in it can run as AppleScript.
show_failure() {
  if [[ "$(uname -s)" != 'Darwin' ]]; then
    # Not every desktop has it. The panel shows the failure and names the log as well.
    notify-send -- "$1" "$(tail -n "$SHOWN_LOG_LINES" "$log_file" 2>/dev/null)" >/dev/null 2>&1
    return 0
  fi
  osascript - "$1" "$(tail -n "$SHOWN_LOG_LINES" "$log_file" 2>/dev/null)" "$log_file" <<'APPLESCRIPT' >/dev/null 2>&1
on run {alertTitle, reason, logFile}
  display alert alertTitle message reason & return & return & "Full log: " & logFile as critical
end run
APPLESCRIPT
}

report() {
  printf '%s' "$1" >"$result_file"
}

run_in_background() {
  local script="$1" alert_title="$2" shell_path
  shift 2
  report started
  (umask 077 && mkdir -p "$log_directory" && : >"$log_file") || { report failed; return 1; }

  shell_path="$(login_shell_path)"
  export PATH="${shell_path:-$PATH}:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
  export LANG="${LANG:-en_US.UTF-8}"

  if bash "$scripts_directory/$script" "$@" >>"$log_file" 2>&1; then
    report ok
    if [[ "$terminal_mode" == '--terminal' ]]; then echo 'Done. You can close this window.'; fi
  else
    report failed
    if [[ "$silent" == false ]]; then
      tail -n "$SHOWN_LOG_LINES" "$log_file" >&2
      show_failure "$alert_title"
    fi
    return 1
  fi
}

# Ignore a delayed first launch once the panel has switched to the terminal.
run_silently() {
  [[ "$(cat -- "$result_file" 2>/dev/null)" == 'pending' ]] || exit 0
  silent=true
  run_in_background "$@"
}

# A web page can open a link too. Require a fresh panel request for this mode.
run_from_link() {
  local pending='pending'
  [[ "$terminal_mode" != '--terminal' ]] || pending='pending-terminal'
  local requested
  requested="$(cat -- "$result_file" 2>/dev/null)"
  if [[ "$requested" == pending* && "$requested" != "$pending" ]]; then exit 0; fi
  remove_setup_link
  [[ "$requested" == "$pending" ]] || exit 0
  [[ -n "$(find "$result_file" -mmin -2 -print 2>/dev/null)" ]] || exit 0
  unset LD_LIBRARY_PATH APPDIR ARGV0 OWD
  if [[ "$terminal_mode" == '--terminal' ]]; then
    export LOGSEQ_AI_TERMINAL=1
    echo 'Running Logseq AI Orchestrator setup…'
  else
    silent=true
  fi
  run_in_background "$@"
}
