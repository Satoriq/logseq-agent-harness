import { createButton } from '../../../plugin/src/shared/dom/buttons.ts';
import { createElement } from '../../../plugin/src/shared/dom/element.ts';
import type { LocalModelState } from '../../../plugin/src/settings/native-model-settings/index.ts';
import type { HelperChecks, HelperWindowApi } from '../shared/helper-api.ts';
import {
  BYTES_PER_MB,
  HELPER_WINDOW_TEXT as TEXT,
  METER_GAIN,
  MICROPHONE_TEST_MS,
  PERCENT,
  SELF_CHECK_BUTTON_CLASS,
  SELF_CHECK_CLASS,
} from './helper-renderer-constants.ts';
import { createVoiceServices } from './voice-services.ts';
import type { VoiceServices } from './voice-services.ts';
import { prepareWindow } from './window-theme.ts';

function section(doc: Document, heading: string, ...children: Node[]): HTMLElement {
  return createElement(doc, 'section', { children: [createElement(doc, 'h2', { text: heading }), ...children] });
}

function paragraph(doc: Document, text: string): HTMLParagraphElement {
  return createElement(doc, 'p', { text });
}

function shortcutText(checks: HelperChecks): string {
  if (checks.shortcut === 'none') return TEXT.shortcutNone;

  return checks.shortcut === 'registered'
    ? TEXT.shortcutRegistered(checks.shortcutText)
    : TEXT.shortcutFailed(checks.shortcutText, checks.shortcutProblem ?? '');
}

function voiceShortcutText({ voiceShortcut, voiceShortcutText: keys, voiceShortcutProblem }: HelperChecks): string {
  if (voiceShortcut === 'none') return TEXT.voiceShortcutNone;

  return voiceShortcut === 'registered'
    ? TEXT.voiceShortcutRegistered(keys)
    : TEXT.shortcutFailed(keys, voiceShortcutProblem ?? '');
}

function rootMeanSquare(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;

  return Math.sqrt(sum / Math.max(samples.length, 1));
}

type MeterOutput = { level: (percent: number) => void; failed: (text: string) => void };

/** Listens for ten seconds and reports how loud the microphone hears the room. */
async function testMicrophone(view: Window, output: MeterOutput): Promise<void> {
  try {
    const stream = await view.navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const timer = view.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      output.level(Math.min(PERCENT, rootMeanSquare(samples) * METER_GAIN * PERCENT));
    }, PERCENT);
    view.setTimeout(() => {
      view.clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
      void context.close();
      output.level(0);
    }, MICROPHONE_TEST_MS);
  } catch (error) {
    output.failed(TEXT.microphoneFailed(error instanceof Error ? error.message : String(error)));
  }
}

function microphoneSection(doc: Document, checks: HelperChecks): HTMLElement {
  const status = paragraph(doc, TEXT.microphoneState(checks.microphone));
  const meter = createElement(doc, 'meter', { attributes: { min: 0, max: PERCENT, value: 0 } });
  const output: MeterOutput = {
    level: (percent) => {
      meter.value = percent;
    },
    failed: (text) => {
      status.textContent = text;
    },
  };
  const button = createButton(doc, {
    className: SELF_CHECK_BUTTON_CLASS,
    label: TEXT.microphoneTest,
    onClick: () => {
      if (doc.defaultView) void testMicrophone(doc.defaultView, output);
    },
  });
  return section(doc, TEXT.microphone, status, paragraph(doc, TEXT.microphoneHint), button, meter);
}

type GpuAdapter = { info?: { vendor?: string; description?: string } };
type GpuLike = { requestAdapter: () => Promise<GpuAdapter | null> };

async function gpuAdapter(view: Window | null): Promise<GpuAdapter | null> {
  const gpu = (view?.navigator as (Navigator & { gpu?: GpuLike }) | undefined)?.gpu;
  return gpu ? gpu.requestAdapter().catch(() => null) : null;
}

async function gpuSection(doc: Document): Promise<HTMLElement> {
  const adapter = await gpuAdapter(doc.defaultView);
  const name = [adapter?.info?.description, adapter?.info?.vendor].find(Boolean) ?? '';
  return section(doc, TEXT.gpu, paragraph(doc, adapter ? TEXT.gpuReady(name) : TEXT.gpuMissing));
}

function voiceText(state: LocalModelState, label: string): string {
  switch (state.state) {
    case 'installed':
      return TEXT.voiceInstalled(label);
    case 'installing':
      return TEXT.voiceProgress(Math.round(state.bytes / BYTES_PER_MB));
    case 'error':
      return TEXT.voiceFailed(state.detail);
    case 'missing':
    case 'partial':
    case 'removing':
      return TEXT.voiceMissing(label);
  }
}

function voiceSection(doc: Document, voice: VoiceServices): HTMLElement {
  const status = paragraph(doc, '');
  const install = createButton(doc, {
    className: SELF_CHECK_BUTTON_CLASS,
    label: TEXT.voiceInstall,
    onClick: () => voice.localModels.install(voice.modelId),
  });
  voice.localModels.subscribe((states) => {
    const state = states.get(voice.modelId) ?? { state: 'missing' };
    install.hidden = state.state === 'installed' || state.state === 'installing';
    status.textContent = voiceText(state, voice.modelLabel);
  });
  return section(doc, TEXT.voice, status, install);
}

/** What the app can do here: the Orchestrator, its shortcut, the microphone, WebGPU and the voice model. */
export async function showSelfCheck(doc: Document, api: HelperWindowApi): Promise<void> {
  prepareWindow(doc, []);
  const checks = await api.checks();
  const orchestrator = checks.orchestratorConnected ? TEXT.orchestratorConnected : TEXT.orchestratorMissing;
  doc.body.append(
    createElement(doc, 'div', {
      className: SELF_CHECK_CLASS,
      children: [
        createElement(doc, 'h1', { text: TEXT.title }),
        section(doc, TEXT.orchestrator, paragraph(doc, orchestrator)),
        section(doc, TEXT.shortcut, paragraph(doc, shortcutText(checks)), paragraph(doc, voiceShortcutText(checks))),
        microphoneSection(doc, checks),
        await gpuSection(doc),
        voiceSection(doc, createVoiceServices()),
        paragraph(doc, TEXT.version(checks.electronVersion)),
      ],
    }),
  );
}
