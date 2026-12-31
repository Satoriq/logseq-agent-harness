# Refactoring notes

Use [Code standards](CODE-STANDARDS.md) for production rules and [Testing](TESTING.md) for the
verification commands. The [decisions log](PLAN.md) records the original phases and compatibility
choices. The earlier file counts and migration checklists described intermediate builds.

## Boundaries to maintain

- [Shared core](../core/README.md) owns the contracts, UUID guards, policy, approval queue,
  tool schemas and shared validation. Test both engines when changing a shared rule.
- The [plugin](../plugin/src/README.md) uses shared DOM helpers, lifecycle-owned listeners and
  named CSS tokens. [The CSS contract](../plugin/test/css-contract.test.ts) checks selectors and
  known unstyled hooks. Review visual diffs for changes in either theme.
- The [Orchestrator](../orchestrator/src/README.md) validates inputs at its boundaries. Keep approval policy
  separate from graph execution. Preserve the compatibility decision on URL properties. The Orchestrator
  accepts scheme-shaped values and the browser-local editor limits URLs to HTTP and HTTPS.
- [Helper](../helper/README.md) main, preload and renderer code share types across a limited IPC
  interface. Type-check both the Node and browser targets.

## 9. Deferred test linting

[ESLint configuration](../eslint.config.mjs) excludes test files through `globalIgnores(TEST_FILES)`.
The separate test override relaxes size rules when test linting is enabled. If resuming that work,
remove the exclusion, run `npm run lint` and address the reported issues without adding suppressions.
Run the affected tests and `npm run verify`. Keep fixture behavior and expected outcomes intact.
