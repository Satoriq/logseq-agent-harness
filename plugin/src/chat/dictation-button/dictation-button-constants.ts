import type { OrchestratorSetupPlatform } from '../../app/orchestrator-setup.ts';
import type { DictationPhase } from './types.ts';

export const DICTATION_CLASS = {
  button: 'lsai-round lsai-dictate',
  notice: 'lsai-dictation-notice',
  /** On the button while the mic is open. */
  recording: 'lsai-dictate-recording',
  /** On the button while the model loads or transcribes. */
  working: 'lsai-dictate-working',
} as const;

const SECONDS_PER_MINUTE = 60;
const TWO_DIGITS = 2;

export function formatDictationElapsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  return `${minutes}:${String(whole % SECONDS_PER_MINUTE).padStart(TWO_DIGITS, '0')}`;
}

/** Where each system lets apps use the microphone, and where its input is picked. */
export type SoundSettings = { access: string; input: string };

const DESKTOP_SOUND_SETTINGS: SoundSettings = {
  access: "your desktop's privacy settings",
  input: "your desktop's sound settings",
};

export const SOUND_SETTINGS: Readonly<Record<OrchestratorSetupPlatform, SoundSettings>> = {
  macos: {
    access: 'System Settings → Privacy & Security → Microphone',
    input: 'System Settings → Sound → Input',
  },
  windows: {
    access: 'Settings → Privacy & security → Microphone, with "Let desktop apps access your microphone" on',
    input: 'Settings → System → Sound → Input',
  },
  linux: DESKTOP_SOUND_SETTINGS,
  unknown: DESKTOP_SOUND_SETTINGS,
};

export type RecordingFacts = { device: string; decibels: number };

export const DICTATION_TEXT = {
  title: {
    idle: 'Dictate: speak, then click again. Transcribed on this computer; the text is not sent until you press Send.',
    starting: 'Opening the microphone…',
    recording: 'Stop and transcribe',
    transcribing: 'Transcribing…',
  } satisfies Record<DictationPhase, string>,
  listening: (seconds: number) => `Listening ${formatDictationElapsed(seconds)} · click the mic to stop`,
  transcribing: 'Transcribing on this computer…',
  notInstalled:
    'The voice model the mic uses is not installed. In the plugin settings, under Voice input, tick it or choose an installed one.',
  microphoneRefused: ({ access }: SoundSettings) =>
    `Logseq may not use the microphone. Allow it in ${access}, then try again.`,
  noMicrophone: 'No microphone was found.',
  microphoneFailed: 'Could not open the microphone.',
  tooShort: 'That recording was too short to transcribe.',
  /** On macOS the dialog explains it; this stays under the draft after the dialog is closed. */
  blockedByMacOS:
    'macOS gives Logseq no sound unless Logseq + Mic opens it. Set it up (see the guide), then open Logseq again from the Dock.',
  /** Exact zeros elsewhere: the system or another app holds the microphone. */
  noSound: ({ access }: SoundSettings) =>
    `The microphone sent no sound at all. Allow it in ${access}, check that no other app holds it, then try again.`,
  /** The recording's loudest moment was near silence: the mic gave nothing to transcribe. */
  silent: ({ device, decibels }: RecordingFacts, { input }: SoundSettings) =>
    `The microphone (${device}) recorded only silence, ${decibels} dB at its loudest. Check the input in ${input}, then try again.`,
  nothingHeard: ({ device, decibels }: RecordingFacts, { input }: SoundSettings) =>
    `No speech was recognized (microphone: ${device}, ${decibels} dB at its loudest). Speak closer to the microphone, or pick another input in ${input}.`,
  unknownDevice: 'unnamed input',
  failed: 'Transcription failed.',
  limitReached: (minutes: number) => `Dictation stops after ${minutes} minutes; transcribing what was said.`,
} as const;

/** How long the mic must stay all zeros before dictation stops and explains why. */
export const BLOCKED_MICROPHONE_CHECK_MS = 1500;

export const VOICE_INPUT_GUIDE_URL = 'https://github.com/Satoriq/logseq-agent-harness#voice-input';

/** What the dialog offers: the Orchestrator's one click, the launcher already built, or the Terminal command. */
export type LauncherOffer = 'orchestrator' | 'installed' | 'terminal';

export const MICROPHONE_BLOCKED_DIALOG = {
  instanceKey: 'microphone-blocked',
  class: {
    text: 'lsai-mic-help-text',
    command: 'lsai-mic-help-command',
    primaryButton: 'lsai-primary',
    secondaryButton: 'lsai-btn2',
  },
  text: {
    label: "macOS is blocking Logseq's microphone",
    title: "macOS blocks Logseq's microphone",
    close: 'Close',
    why: "Logseq's app signature lacks macOS's microphone permission. Opened from the Dock, Finder or Spotlight, Logseq is never asked and gets only silence. Your microphone and this plugin are fine.",
    offer: {
      orchestrator:
        'Logseq AI can fix this once: it builds "Logseq + Mic", a small app beside Logseq that opens Logseq with its own microphone permission, and puts it in the Dock in Logseq\'s place. Logseq itself is not changed.',
      installed:
        '"Logseq + Mic" is set up, but this Logseq was not opened by it. Quit Logseq (⌘Q) and open it from the Dock with Logseq + Mic. If it is gone from the Dock, set it up again.',
      terminal:
        'Fix it once: run this in Terminal. It builds "Logseq + Mic", a small app beside Logseq that opens Logseq with its own microphone permission, and puts it in the Dock in Logseq\'s place.',
    } satisfies Record<LauncherOffer, string>,
    noCommand:
      'Fix it once: in Terminal, run orchestrator/scripts/make-logseq-launcher-macos.sh from this plugin\'s folder. It builds "Logseq + Mic" and puts it in the Dock in Logseq\'s place.',
    relaunch:
      'Then quit Logseq (⌘Q) and open it again from the Dock. The first time you dictate, macOS asks once: click Allow.',
    setUp: 'Set up Logseq + Mic',
    setUpAgain: 'Set it up again',
    setUpHint: 'Builds Logseq + Mic in your Applications folder and puts it in the Dock in place of Logseq',
    working: 'Setting up Logseq + Mic…',
    done: 'Done: "Logseq + Mic" is in the Dock where Logseq was. Now quit Logseq (⌘Q) and open it again from the Dock. The first time you dictate, macOS asks once: click Allow.',
    noReason: 'it gave no reason.',
    failed: (reason: string) => `The Orchestrator could not set it up: ${reason} Run this in Terminal instead:`,
    copy: 'Copy command',
    copyHint: 'Copy the command for Terminal',
    copied: 'Command copied. Paste it into Terminal and press Return.',
    copyFallback: 'Select and copy the command shown above.',
    guide: 'Open the guide',
    guideHint: 'The voice-input guide in the Logseq AI README, in your browser',
  },
} as const;
