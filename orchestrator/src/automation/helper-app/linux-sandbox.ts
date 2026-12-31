import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ELECTRON_LAYOUT, LINUX_SANDBOX } from './helper-app-constants.ts';
import type { LinuxSandbox } from './types.ts';

/** What decides whether Electron's sandbox can start on this Linux system. */
export type LinuxSandboxFacts = {
  /** `chrome-sandbox` is owned by root and setuid, which works everywhere. */
  sandboxIsSetuidRoot: boolean;
  /** AppArmor (Ubuntu 24.04+) or Debian's switch refuses unprivileged user namespaces. */
  namespacesRestricted: boolean;
};

const ENABLED = '1';
const DISABLED = '0';

/** Quoted for a POSIX shell, for the command the user copies. */
function shellQuote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/**
 * Ready, or blocked with the one command that makes `chrome-sandbox` setuid root, which Electron's own docs
 * give. The user runs it with sudo; the Orchestrator never does, and never starts Electron with `--no-sandbox`.
 */
export function linuxSandboxState(facts: LinuxSandboxFacts, sandbox: string): LinuxSandbox {
  if (facts.sandboxIsSetuidRoot || !facts.namespacesRestricted) return { state: 'ready' };

  const path = shellQuote(sandbox);
  return { state: 'blocked', command: `sudo chown root:root ${path} && sudo chmod 4755 ${path}` };
}

async function readSetting(file: string): Promise<string | null> {
  try {
    return (await readFile(file, 'utf8')).trim();
  } catch {
    return null;
  }
}

async function isSetuidRoot(file: string): Promise<boolean> {
  try {
    const info = await stat(file);
    return info.uid === LINUX_SANDBOX.rootUser && (info.mode & LINUX_SANDBOX.setuidMode) !== 0;
  } catch {
    return false;
  }
}

/** Reads the facts for an installed Electron folder. */
export async function checkLinuxSandbox(runtime: string): Promise<LinuxSandbox> {
  const sandbox = join(runtime, ...ELECTRON_LAYOUT.linux.sandbox);
  const [apparmor, debian, sandboxIsSetuidRoot] = await Promise.all([
    readSetting(LINUX_SANDBOX.apparmorSetting),
    readSetting(LINUX_SANDBOX.debianSetting),
    isSetuidRoot(sandbox),
  ]);
  return linuxSandboxState(
    { sandboxIsSetuidRoot, namespacesRestricted: apparmor === ENABLED || debian === DISABLED },
    sandbox,
  );
}
