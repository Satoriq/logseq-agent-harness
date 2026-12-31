# Codex sessions and desktop startup

## Codex

[Provider selection](../orchestrator/src/providers/codex-cli-provider/index.ts) uses `app-server --stdio`
when the Orchestrator can link the file login and sessions directory. Keychain-only logins and hosts
that refuse symbolic links use the constrained `exec --json` path. On Windows, denied links can
mean Developer Mode is off. A file login is still required for the App Server.

- The [isolated home](../orchestrator/src/providers/codex-cli-provider/app-server.ts) links `auth.json`
  and `sessions/`. The user's config, rules, skills and plugins stay outside it. The Orchestrator verifies
  the `logseq` profile, read-only sandbox, disabled network and empty instruction sources before
  submitting a turn. Unknown permission requests cannot grant access.
- [KeptCodexHome](../orchestrator/src/providers/codex-cli-provider/kept-codex-home.ts) reuses that directory
  across chat turns so Codex can reuse its session index. The index may contain transcript text.
  A changed file login, lost login link or chat cleanup retires the directory. Removal waits for
  active users. [Startup cleanup](../orchestrator/src/runtime/turn-artifacts.ts) removes stale run artifacts.
- Each normal turn still gets a new process with its own prompt, tool list, web setting and
  temporary MCP token. The thread can resume after the process exits. `/steer` targets an active
  App Server turn by ID. Ordinary messages queue. Manual Codex compaction also needs the App Server.
- [Quick mentions](../orchestrator/src/providers/codex-cli-provider/codex-mentions.ts) use a separate
  server with a fresh, unsaved thread for each question. No previous chat, attachments or graph
  tools are passed to this path. A changed login replaces the server.

See the [session tests](../orchestrator/test/codex-app-server.test.ts), [home lifecycle tests](../orchestrator/test/kept-codex-home.test.ts)
and [mention tests](../orchestrator/test/mention-servers.test.ts).

## Starting the Orchestrator from Logseq Desktop

On load the plugin checks the service and can update an eligible idle instance. An offline Orchestrator
stays off. Use **Start** for an on-demand session, **Connect** to pair with a running instance or
**Install** for startup at login. See [current setup and recovery](GUIDE.md#starting-the-orchestrator),
[update checks](../plugin/src/app/orchestrator-service/lifecycle.ts) and [historical macOS measurements](ORCHESTRATOR-STARTUP-TESTS.md).
