# Logseq AI project memory

## Rebuild after every change

- After every change, run `npm --prefix plugin run build` from the repository root. Verify that the build succeeds before reporting completion. If it fails, fix the cause and rebuild or report any unresolved blocker.

## Local diagnostics

- Start with `~/Library/Application Support/logseq-ai/logs/Errors.md` on macOS or use **Settings → Open Error logs**. Match the reported local time to UTC. Check orchestrator version, failed turn steps, CLI attempts, worker counts and graph discovery fallback. The file drops oldest entries at 50 MB.
- Logseq Desktop uses DevTools port `9223` when launched with `--remote-debugging-port=9223`. Check `http://127.0.0.1:9223/json/version` after a restart. Confirm **Demo** is active before test writes.

## MCP connections

- Use the privacy-filtered Orchestrator for AI clients. The external server key is `logseq-ai` (Codex table `[mcp_servers.logseq-ai]`). The Orchestrator uses `lsq` inside provider turns.
- The local stdio adapter forwards JSON-RPC to `POST http://127.0.0.1:47615/mcp` by default. It uses the client’s bearer token from `~/Library/Application Support/logseq-ai/secrets/mcp-clients.json`. Keep secret values out of source control, chat and logs.
- Logseq Desktop’s separate native endpoint `http://127.0.0.1:12315/mcp` bypasses Orchestrator privacy filtering. Keep AI clients on the Orchestrator.

See [local testing notes](docs/HANDOFF.md) and [MCP client configuration](orchestrator/src/mcp/client-connections/index.ts).
