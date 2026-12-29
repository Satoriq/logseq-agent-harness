/** One zip of a release for one system, as pinned in the repo. */
export type PinnedAsset = { name: string; size: number; sha256: string };

/** A pinned release. `assets` is keyed by `<platform>-<arch>`, as Node names them. */
export type PinnedRelease = { version: string; assets: Readonly<Record<string, PinnedAsset>> };

export type ToolRun = { ok: boolean; stdout: string; stderr: string };

/** Runs a system program with fixed arguments, never through a shell, with a minimal environment. */
export type RunTool = (program: string, args: readonly string[]) => Promise<ToolRun>;
