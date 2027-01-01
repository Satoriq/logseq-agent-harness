import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { SearchChoice } from '../../../core/src/contracts/search-settings.ts';
import { PAUSED_FEATURES } from '../../../core/src/contracts/paused-features.ts';
import { MARKDOWN_SAMPLE } from './markdown-sample.ts';
import {
  PANEL_MOUNT_CLASS,
  PANEL_MOUNT_ROLE,
  PANEL_MOUNT_TEXT,
  panelSideClass,
} from '../../src/app/panel-mount/panel-mount-constants.ts';
import { API_KEY_CLASS } from '../../src/settings/api-key-settings/api-key-settings-constants.ts';
import { SEARCH_SETTINGS_TEXT } from '../../src/chat/search-settings-dialog/search-settings-dialog-constants.ts';
import { CHAT_OPTIONS_TEXT } from '../../src/chat/chat-options-dialog-constants.ts';
import { TAB_STRIP_CLASS, TAB_STRIP_TEXT } from '../../src/panel/tab-strip/tab-strip-constants.ts';
import { classNames } from '../../src/shared/dom/class-names.ts';
import { INBOX_CLASS, jobStateClass } from '../../src/chat/inbox-view/inbox-view-constants.ts';
import { APPROVAL_CLASS, APPROVAL_TEXT } from '../../src/chat/approval-cards/approval-cards-constants.ts';
import { MESSAGE_TEXT, SETTINGS_ROW_TEXT } from '../../src/chat/chat-view/chat-view-constants.ts';
import { MODEL_CONTROLS_CLASS, MODEL_CONTROLS_TEXT } from '../../src/chat/model-controls/model-controls-constants.ts';
import { SHARE_CLASS, SHARE_TEXT } from '../../src/chat/share-question/share-question-constants.ts';
import {
  ATTACHMENT_CLASS,
  ATTACHMENT_TEXT,
  attachmentKindClass,
} from '../../src/chat/attachment-tray/attachment-tray-constants.ts';

/** A CSS selector for an element carrying every class in `className`. */
const at = (className: string): string => `.${className.split(' ').join('.')}`;

/** Open the Engine dialog from the toolbar or the gear menu in a narrow pane. */
async function openEngineControls(page: Page): Promise<void> {
  const engine = page.getByRole('button', { name: /Engine: Orchestrator/ });
  if (await engine.isVisible()) {
    await engine.click();
    return;
  }

  await page.locator('.lsai-open-settings').click();
  await page.getByRole('menuitem', { name: /Engine/ }).click();
}

const states = ['empty', 'working', 'detailed', 'review', 'queued', 'cancelling', 'complete', 'error'] as const;
const widths = [
  { name: 'rail', width: 420, height: 800, fixture: 'rail' },
  { name: 'wide', width: 1100, height: 800, fixture: 'wide' },
] as const;

for (const theme of ['dark', 'light'] as const) {
  for (const viewport of widths) {
    for (const state of states) {
      test(`${theme} ${viewport.name} ${state}`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        // A run shows how long it has taken: one fixed clock keeps those seconds the same.
        await page.clock.setFixedTime(new Date(1_794_000_000_000));
        await page.goto(`/harness.html?state=${state}&theme=${theme}&width=${viewport.fixture}`);
        await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
        if (state === 'empty') await expect(page.locator('.lsai-empty')).toBeVisible();
        await expect(page.locator('.lsai-orchestrator-status')).toHaveCount(0);
        // One row under the prompt: a narrow panel keeps the engine in the gear menu, not on the row.
        const engine = page.getByRole('button', { name: /Engine: Orchestrator/, includeHidden: true });
        if (viewport.name === 'wide') await expect(engine).toBeVisible();
        else await expect(engine).toBeHidden();
        await expect(page.locator('.lsai-ctx .lsai-ring')).toBeVisible();
        await expect(page.locator('.lsai-effort')).toHaveText('Auto');
        await expect(page.locator('.lsai-actions')).not.toContainText(MODEL_CONTROLS_TEXT.permission.review);
        // Let the browser paint the final grid geometry after the fixture signals that its
        // asynchronous view has mounted; otherwise a first locator screenshot can race it.
        await page.waitForTimeout(100);
        await expect(page.locator('#lsai-panel')).toHaveScreenshot(`${theme}-${viewport.name}-${state}.png`, {
          animations: 'disabled',
          caret: 'hide',
          // A one-percent allowance let a whole low-contrast palette change look "green" while
          // retaining stale reference images. These deterministic fixtures can be much stricter.
          maxDiffPixelRatio: 0.0001,
        });
      });
    }
  }
}

/** Pictures in the harness's graph. The address of the remote one is a website. */
const PICTURE = {
  first: '0a000000-0000-4000-8000-000000000001',
  remote: '0a000000-0000-4000-8000-000000000002',
  second: '0a000000-0000-4000-8000-000000000003',
} as const;

test('an empty chat stays at the top of a tall panel', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 1600 });
  await page.goto('/harness.html?state=empty&theme=light&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const placement = await page.locator('.lsai-empty').evaluate((empty) => {
    const log = empty.parentElement as HTMLElement;
    const emptyRect = empty.getBoundingClientRect();
    const logRect = log.getBoundingClientRect();
    return { offset: emptyRect.top - logRect.top, paddingTop: Number.parseFloat(getComputedStyle(log).paddingTop) };
  });
  expect(placement.offset).toBeCloseTo(placement.paddingTop, 1);
});

test('the composer shows Engine text, then an icon, then a Settings entry as it narrows', async ({ page }) => {
  await page.goto('/harness.html?state=working&theme=light&mic=blocked&versionedOpus');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('#lsai-panel').evaluate((panel) => panel.style.setProperty('--lsai-user-font', 'monospace'));
  const engine = page.getByRole('button', { name: 'Engine: Orchestrator CLI', includeHidden: true });
  const context = page.getByRole('button', { name: 'Context', exact: true });
  const model = page.locator('.lsai-model');
  const gear = page.locator('.lsai-open-settings');
  for (const width of [940, 820, 640, 480, 420, 390, 320, 940]) {
    await page.setViewportSize({ width, height: 750 });
    await expect(context.locator('.lsai-ring')).toBeVisible();
    await expect(context.locator('span')).toBeVisible({ visible: width >= 940 });
    await expect(engine.locator('svg').first()).toBeVisible({ visible: width > 420 && width < 640 });
    await expect(engine.getByText('Engine', { exact: true })).toBeVisible({ visible: width >= 640 });
    await expect(engine.locator('svg').last()).toBeVisible({ visible: width >= 640 });
    await expect(engine).toBeVisible({ visible: width > 420 });
    await expect(model).toHaveText(width > 480 ? 'Opus 5.6' : 'Opus', { useInnerText: true });
    await expect(model).toHaveAccessibleName('Opus 5.6');
    expect(await model.locator('> span').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.locator('.lsai-under')).not.toContainText('Review changes');
    await expect(gear).toBeInViewport({ ratio: 0.99 });
    expect(await page.locator('.lsai-under').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await gear.click();
    await expect(page.getByRole('menuitem', { name: /Engine/ })).toHaveCount(width <= 420 ? 1 : 0);
    await expect(page.getByRole('menuitem', { name: SETTINGS_ROW_TEXT.instructions.label })).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('clicking Engine opens Orchestrator status and restart controls', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await openEngineControls(page);
  await expect(page.locator('.lsai-engine-modal')).toBeVisible();
  await expect(page.locator('.lsai-engine-modal')).toContainText('Orchestrator service');
  await expect(page.getByRole('button', { name: 'Restart Orchestrator' })).toBeVisible();
  await expect(page.locator('.lsai-engine-modal')).toHaveScreenshot('dark-orchestrator-service-dialog.png', {
    animations: 'disabled',
  });
});

test('the panel mount attaches, moves, hides, and cleans up its host state', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const result = await page.evaluate(() => window.__lsaiFixture?.inspectPanelMount());
  expect(result).toEqual({
    initial: {
      parent: 'app-container',
      className: panelSideClass('right'),
      role: PANEL_MOUNT_ROLE.landmark,
      label: PANEL_MOUNT_TEXT.landmark,
      size: '320px',
    },
    hidden: {
      className: classNames(panelSideClass('right'), { [PANEL_MOUNT_CLASS.hidden]: true }),
      pageOpenRight: false,
    },
    top: {
      parent: 'BODY',
      className: classNames(panelSideClass('top'), { [PANEL_MOUNT_CLASS.hidden]: true }),
      size: '410px',
    },
    destroyed: { parent: null, pageOpenRight: false, pageSize: '' },
  });
});

test('keyboard focus remains visible and motion has a no-animation fallback', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/harness.html?state=review&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toBeVisible();
  await expect(page.locator('#lsai-panel')).toHaveScreenshot('dark-rail-review-reduced-motion.png', {
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
  });
});

test('a new tab warms the selected CLI filter before any message', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&warmFilter');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-ui-ready', 'true');
  await expect(root).toHaveAttribute('data-warmed', 'claude');
  await page.locator('.lsai-head-new').click();
  await expect(root).toHaveAttribute('data-warmed', 'claudeclaude');
});

test('the header plus opens a new chat beside the chats toggle', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await expect(page.locator('.lsai-tab')).toHaveCount(1);
  await page.locator('.lsai-head-new').click();
  await expect(page.locator('.lsai-tab')).toHaveCount(2);
  await expect(page.locator('.lsai-tab').last()).toHaveAttribute('aria-selected', 'true');
});

test('the tab strip labels icon controls and moves selection with arrow keys', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const tabs = page.locator(`.${TAB_STRIP_CLASS.tab}`);
  const newTabButton = page.locator(`.${TAB_STRIP_CLASS.newTabButton}`);
  await expect(newTabButton).toHaveAttribute('aria-label', TAB_STRIP_TEXT.newTab);
  await newTabButton.click();
  await expect(tabs).toHaveCount(2);
  const firstTab = tabs.first();
  const lastTab = tabs.last();
  await firstTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(lastTab).toHaveAttribute('aria-selected', 'true');
  await expect(lastTab).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(firstTab).toHaveAttribute('aria-selected', 'true');
  await expect(firstTab.getByRole('button')).toHaveCount(0);
  await expect(page.locator(`.${TAB_STRIP_CLASS.closeButton}`).first()).toHaveAttribute(
    'aria-label',
    TAB_STRIP_TEXT.closeTab,
  );
});

test('PDF drops render the same embedded glyphs in the host and plugin documents', async ({ page }) => {
  await page.setContent('<h1 style="font-family:serif">Resume Wi 2026</h1>');
  const data = (await page.pdf()).toString('base64');
  await page.goto('/harness.html?state=complete&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const result = await page.evaluate(async (bytes) => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const render = async (doc: Document) => {
      const items = await window.__lsaiFixture!.convertPdfs([{ type: 'pdf', name: 'resume.pdf', data: bytes }], {
        doc,
        images: true,
      });
      const image = items.find((item) => item.type === 'image');
      const text = items.find((item) => item.type === 'file');
      return { image: image?.data, text: text?.text };
    };
    const local = await render(document);
    const host = await render(frame.contentDocument!);
    return { same: !!local.image && local.image === host.image, text: host.text };
  }, data);
  expect(result.same).toBe(true);
  expect(result.text).toContain('Resume Wi 2026');
});

test('PDF drops accept buffers from the Logseq host window alongside images and notes', async ({ page }) => {
  await page.setContent('<p>Sample resume</p>');
  const pdf = await page.pdf();
  await page.goto('/harness.html?state=complete&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-input').evaluate((input, data) => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const host = frame.contentWindow as Window & typeof globalThis;
    const bytes = host.Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
    if (bytes.buffer instanceof ArrayBuffer) throw new Error('Expected a foreign buffer');
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        [
          Uint8Array.from(
            atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6ZwAAAABJRU5ErkJggg=='),
            (ch) => ch.charCodeAt(0),
          ),
        ],
        'pixel.png',
        { type: 'image/png' },
      ),
    );
    transfer.items.add(new File(['# Note'], 'test.md', { type: 'text/markdown' }));
    transfer.items.add(new File([bytes], 'Online Resume.pdf', { type: 'application/pdf' }));
    Object.defineProperty(transfer.files[2], 'arrayBuffer', { value: async () => bytes.buffer });
    input.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, pdf.toString('base64'));
  await expect(page.locator(at(ATTACHMENT_CLASS.name))).toHaveText(['pixel.png', 'test.md', 'Online Resume.pdf']);
  await expect(page.locator(at(ATTACHMENT_CLASS.notice))).toBeHidden();
  await page.locator('.lsai-input').press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns))
    .toMatchObject([
      {
        attachments: [{ type: 'image' }, { type: 'file' }, { type: 'pdf', data: pdf.toString('base64') }],
      },
    ]);
});

test('PDF drops preserve image-only pages and keep the draft if text extraction fails', async ({ page }) => {
  await page.setContent('<div style="background:black;height:300px;width:300px"></div>');
  const file = await page.pdf({ printBackground: true });
  await page.goto('/harness.html?state=complete&theme=dark&width=wide&pdfModels&legacyPdf');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-input').drop({ files: { name: 'scan.pdf', mimeType: 'application/pdf', buffer: file } });
  await expect(page.locator(at(ATTACHMENT_CLASS.name))).toHaveText('scan.pdf');
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="ollama/gemma4:12b"]').click();
  await page.locator('.lsai-input').press('Enter');
  await expect(page.locator(at(ATTACHMENT_CLASS.notice))).toContainText('No readable text');
  expect(await page.evaluate(() => window.__lsaiFixture?.sentTurns)).toEqual([]);
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="codex/default"]').click();
  await page.locator('.lsai-input').press('Enter');
  await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.length)).toBe(1);
  const pixel = await page.evaluate(async () => {
    const sent = window.__lsaiFixture?.sentTurns[0] as { attachments: { data: string }[] };
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + sent.attachments[0]?.data;
    await image.decode();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(100, 100, 1, 1).data[0];
  });
  expect(pixel).toBeLessThan(20);
});

for (const route of ['claude', 'codex', 'legacyCodex', 'ollama']) {
  test(`PDF drops use the selected ${route} format at send time`, async ({ page }) => {
    await page.setContent('<p>First page text</p><p style="break-before:page">Second page text</p>');
    const pdf = await page.pdf();
    await page.goto(
      '/harness.html?state=complete&theme=dark&width=wide&pdfModels' + (route === 'legacyCodex' ? '&legacyPdf' : ''),
    );
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    const drop = async (buffer: Buffer) =>
      page.locator('.lsai-input').drop({ files: { name: 'notes.PDF', mimeType: 'application/octet-stream', buffer } });
    await drop(Buffer.from('invalid'));
    await expect(page.locator(at(ATTACHMENT_CLASS.notice))).toContainText('Could not read this PDF');
    await page.locator('.lsai-input').press('Enter');
    await drop(pdf);
    await expect(page.locator(at(ATTACHMENT_CLASS.name))).toHaveText('notes.PDF');
    expect(await page.evaluate(() => window.__lsaiFixture?.sentTurns)).toEqual([]);
    if (route !== 'claude') {
      await page.locator('.lsai-model').click();
      const model = route === 'ollama' ? 'ollama/gemma4:12b' : 'codex/default';
      await page.locator(`.lsai-pop-item[data-value="${model}"]`).click();
    }
    await page.locator('.lsai-input').fill('Summarize');
    await page.locator('.lsai-input').press('Enter');
    await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.length)).toBe(1);
    const [message] = (await page.evaluate(() => window.__lsaiFixture?.sentTurns)) ?? [];
    if (route === 'claude' || route === 'codex') {
      expect(message).toMatchObject({
        provider: route,
        attachments: [{ type: 'pdf', name: 'notes.PDF', data: pdf.toString('base64') }],
      });
    } else if (route === 'legacyCodex') {
      expect(message).toMatchObject({
        provider: 'codex',
        attachments: [
          ...[1, 2].map((number) => ({
            type: 'image',
            name: `notes.PDF - page ${number}.jpg`,
            mediaType: 'image/jpeg',
            data: expect.stringMatching(/^\/9j\//),
          })),
          { type: 'file', name: 'notes.PDF.txt', text: '[Page 1]\nFirst page text\n\n[Page 2]\nSecond page text' },
        ],
      });
    } else {
      expect(message).toMatchObject({
        provider: route,
        attachments: [
          {
            type: 'file',
            name: 'notes.PDF.txt',
            text: '[Page 1]\nFirst page text\n\n[Page 2]\nSecond page text',
          },
        ],
      });
    }
  });
}

test('file drops anywhere in a chat stay out of the host and respect local model limits', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const files = [
    {
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6ZwAAAABJRU5ErkJggg==',
        'base64',
      ),
    },
    { name: 'note.md', mimeType: 'text/markdown', buffer: Buffer.from('# Note') },
  ];
  await page.evaluate(() => {
    document.addEventListener('drop', () => {
      document.body.dataset.hostDrop = 'true';
    });
  });
  const names = page.locator(at(ATTACHMENT_CLASS.name));
  await page.locator('.lsai-workspace').drop({ files });
  await expect(names).toHaveText(['pixel.png', 'note.md']);
  await expect(page.locator('body')).not.toHaveAttribute('data-host-drop', 'true');
  await expect(page.locator('.lsai-composer')).not.toHaveClass(new RegExp(ATTACHMENT_CLASS.dropTarget));
  for (const file of files) await page.getByRole('button', { name: ATTACHMENT_TEXT.remove(file.name) }).click();

  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="native-huggingface/onnx-community/Qwen3.5-0.8B-ONNX"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Browser local', includeHidden: true })).toBeAttached();
  await page.locator('.lsai-input').drop({ files });
  await expect(names).toHaveText(['pixel.png']);
  await expect(page.locator(at(ATTACHMENT_CLASS.notice))).toHaveText(ATTACHMENT_TEXT.imagesOnly);
  // An image alone does not go to the browser-local model: Enter leaves it attached.
  await page.locator('.lsai-input').press('Enter');
  await expect(names).toHaveText(['pixel.png']);
});

test('the composer stages dropped text files and pasted images locally', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const composer = page.locator('.lsai-composer');
  const notice = page.locator(at(ATTACHMENT_CLASS.notice));
  const staged = (type: 'file' | 'image') =>
    page.locator(`${at(attachmentKindClass(type))} ${at(ATTACHMENT_CLASS.name)}`);
  await composer.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['# A local Markdown note'], 'notes.md', { type: 'text/markdown' }));
    transfer.items.add(new File(['MZ'], 'tool.exe', { type: 'application/octet-stream' }));
    element.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await expect(composer).toHaveClass(new RegExp(ATTACHMENT_CLASS.dropTarget));
  await composer.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['# A local Markdown note'], 'notes.md', { type: 'text/markdown' }));
    transfer.items.add(new File(['MZ'], 'tool.exe', { type: 'application/octet-stream' }));
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await expect(composer).not.toHaveClass(new RegExp(ATTACHMENT_CLASS.dropTarget));
  await expect(staged('file')).toHaveText('notes.md');
  await expect(notice).toHaveText(/^tool\.exe is not supported\./u);
  await expect(page.locator(at(ATTACHMENT_CLASS.card)).first()).toHaveAttribute('title', 'File: notes.md');

  await page.getByRole('button', { name: ATTACHMENT_TEXT.remove('notes.md') }).click();
  await expect(staged('file')).toHaveCount(0);
  await expect(notice).toBeHidden();
  await expect(page.locator(at(ATTACHMENT_CLASS.tray))).toBeHidden();
  // Nothing typed or attached: Enter sends nothing.
  await page.locator('.lsai-input').press('Enter');
  expect(await page.evaluate(() => window.__lsaiFixture?.sentTurns)).toEqual([]);

  await page.locator('.lsai-input').evaluate((element) => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6ZwAAAABJRU5ErkJggg=='),
      (char) => char.charCodeAt(0),
    );
    transfer.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
  });
  await expect(staged('image')).toHaveText('pasted.png');
  await expect(page.locator(at(ATTACHMENT_CLASS.preview))).toHaveAttribute('src', /^data:image\/png;base64,/);
});

test('the single model picker labels Orchestrator Ollama and CLI choices by source', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-model').click();
  await expect(page.locator('.lsai-pop-group').filter({ hasText: 'Orchestrator · Ollama' })).toHaveCount(1);
  await page.locator('.lsai-pop-item[data-value="ollama/gemma4:12b"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Orchestrator · Ollama', includeHidden: true })).toBeAttached();
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="claude/opus"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Orchestrator CLI', includeHidden: true })).toBeAttached();
});

test('the model picker wraps enabled choices with arrows and restores focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');

  const picker = page.locator('button[data-value="claude/opus"]');
  const items = page.getByRole('menuitem');
  await picker.click();
  await page.keyboard.press('ArrowUp');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(picker).toBeFocused();
});

test('a new tab switches between browser-local and Orchestrator models from the same picker', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');

  await page.locator('.lsai-model').click();
  await expect(page.locator('.lsai-pop-group').filter({ hasText: 'Browser-local · Hugging Face' })).toHaveCount(1);
  await page.locator('.lsai-pop-item[data-value="native-huggingface/onnx-community/Qwen3.5-0.8B-ONNX"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Browser local', includeHidden: true })).toBeAttached();
  await expect(page.locator('.lsai-input')).toHaveAttribute('placeholder', 'Message local Plugin engine…');

  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="claude/opus"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Orchestrator CLI', includeHidden: true })).toBeAttached();
  await expect(page.locator('.lsai-input')).toHaveAttribute('placeholder', 'Message Logseq AI…');
});

test.describe('how a chat searches', () => {
  const searchButton = (page: Page) => page.locator('.lsai-search-settings');
  const searchDialog = (page: Page) => page.getByRole('dialog', { name: SEARCH_SETTINGS_TEXT.title });

  async function openSearch(page: Page, address = 'state=empty&theme=dark&width=rail'): Promise<Locator> {
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`/harness.html?${address}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await searchButton(page).click();
    await expect(searchDialog(page)).toBeVisible();
    return searchDialog(page);
  }

  async function pickMode(page: Page, name: string | RegExp): Promise<void> {
    await searchDialog(page).getByTitle(SEARCH_SETTINGS_TEXT.mode, { exact: true }).click();
    await page.getByRole('menuitem', { name }).click();
  }

  async function sentSearch(page: Page): Promise<SearchChoice> {
    await page.locator('.lsai-input').first().fill('What connects these ideas?');
    await page.locator('.lsai-input').first().press('Enter');
    await expect(page.locator('.lsai-input').first()).toHaveValue('');
    return page.evaluate(
      () => (window.__lsaiFixture?.sentTurns.at(-1) as { options: { search: SearchChoice } }).options.search,
    );
  }

  test('Kraken replaces every setting, stays on after a message, and Normal brings them back', async ({ page }) => {
    const dialog = await openSearch(page);
    await expect(searchButton(page)).toHaveAccessibleName('Search: Normal');
    await expect(searchButton(page)).not.toHaveClass(/lsai-on/);
    const rephrasings = dialog.getByRole('textbox', { name: 'Rephrasings' });
    await expect(rephrasings).toHaveValue('1');
    await expect(dialog.getByTitle('What the agent gets')).toHaveCount(0);

    await pickMode(page, /^Kraken/);
    await expect(rephrasings).toHaveValue('3');
    await expect(dialog.getByRole('switch', { name: 'Filter search results' })).toBeChecked();
    await expect(dialog.getByRole('textbox', { name: 'Summarize the chat above (%)' })).toHaveValue('25');
    await expect(dialog.getByRole('textbox', { name: 'Longest report (tokens)' })).toHaveValue('100 000');
    await page.keyboard.press('Escape');
    await expect(searchButton(page)).toHaveAccessibleName('Search: Kraken');
    await expect(searchButton(page)).toHaveClass(/lsai-on/);

    const sent = await sentSearch(page);
    expect([sent.mode, sent.settings.agent, sent.settings.searches]).toEqual(['kraken', true, 4]);
    await expect(searchButton(page)).toHaveAccessibleName('Search: Kraken');

    await searchButton(page).click();
    await pickMode(page, /^Normal/);
    await expect(rephrasings).toHaveValue('1');
  });

  test('Search saves only the past AI answer limit for Normal and Kraken', async ({ page }) => {
    const dialog = await openSearch(page);
    const answers = dialog.getByRole('textbox', { name: 'Past AI answers per search' }).first();
    await answers.fill('0');
    await dialog.getByRole('button', { name: 'Save answer limit as default' }).click();
    await pickMode(page, /^Kraken/);
    await expect(answers).toHaveValue('0');
    await answers.fill('3');
    await pickMode(page, /^Normal/);
    await expect(answers).toHaveValue('0');
  });

  test('Filter prompt is editable and shared between search modes', async ({ page }) => {
    const dialog = await openSearch(page);
    await dialog.getByTitle('Edit prompt for Filter').click();
    const editor = page.locator('dialog.lsai-mode-prompt');
    await expect(editor.getByRole('textbox')).toHaveValue('Default filter');
    await editor.getByRole('textbox').fill('Keep all conflicting dates.');
    await editor.getByRole('button', { name: 'Save' }).click();
    await pickMode(page, /^Kraken/);
    await dialog.getByTitle('Edit prompt for Filter').click();
    await expect(editor.getByRole('textbox')).toHaveValue('Keep all conflicting dates.');
    await editor.getByRole('button', { name: 'Cancel' }).click();
  });

  for (const provider of ['claude', 'codex']) {
    test(provider + ' relevance filter defaults and overrides in the Search menu', async ({ page }) => {
      const codex = provider === 'codex';
      const dialog = await openSearch(page, 'state=empty&theme=dark&width=rail&pdfModels&filterModels');
      if (codex) {
        await page.keyboard.press('Escape');
        await page.locator('.lsai-model').click();
        await page.locator('.lsai-pop-item[data-value="codex/default"]').click();
        await searchButton(page).click();
      }
      const model = dialog.getByTitle('Filter model');
      const effort = dialog.getByTitle('Filter effort');
      await expect(model).toContainText(codex ? 'GPT-6 Luna' : 'Haiku 5.5');
      await expect(effort).toContainText('medium');
      await model.click();
      await page
        .locator('.lsai-pop-item')
        .filter({ hasText: codex ? 'Haiku 5.5' : 'GPT-6 Luna' })
        .click();
      await effort.click();
      await page.locator('.lsai-pop-item[data-value="high"]').click();
      await pickMode(page, /^Kraken/);
      await pickMode(page, /^Normal/);
      await page.keyboard.press('Escape');
      expect((await sentSearch(page)).settings).toMatchObject({
        filterProvider: codex ? 'claude' : 'codex',
        filterModel: codex ? 'claude-haiku-5-5' : 'gpt-6-luna',
        filterEffort: 'high',
      });
    });
  }

  test('relevance filter has no minimum result count', async ({ page }) => {
    const dialog = await openSearch(page);
    const toggle = dialog.getByRole('switch', { name: 'Filter search results' });
    await expect(toggle).toBeChecked();
    await expect(dialog.getByRole('textbox', { name: 'Filter at' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect((await sentSearch(page)).settings).toMatchObject({
      filterResults: true,
      filterProvider: 'claude',
      filterModel: 'claude-haiku-5-5',
      filterEffort: 'medium',
    });
  });

  test('relevance filter model and effort can change independently of the chat model', async ({ page }) => {
    const dialog = await openSearch(page);
    await expect(dialog.getByRole('switch', { name: 'Filter search results' })).toBeChecked();
    await dialog.getByTitle('Filter model').click();
    await page.locator('.lsai-pop-item').filter({ hasText: 'gemma4:12b' }).click();
    await dialog.getByTitle('Filter effort').click();
    await page.locator('.lsai-pop-item[data-value="low"]').click();
    await page.keyboard.press('Escape');
    expect((await sentSearch(page)).settings).toMatchObject({
      filterResults: true,
      filterProvider: 'ollama',
      filterModel: 'gemma4:12b',
      filterEffort: 'low',
    });
  });

  test('hybrid limits survive switching to filtering and back', async ({ page }) => {
    const dialog = await openSearch(page);
    const filterSwitch = dialog.getByRole('switch', { name: 'Filter search results' });
    const words = dialog.getByRole('textbox', { name: 'Word results (BM25F)' });
    const vectors = dialog.getByRole('textbox', { name: 'Gemma results' });
    await expect(words).toHaveValue('');
    await expect(vectors).toHaveValue('');
    await expect(words).toHaveAttribute('placeholder', 'No limit');
    await expect(vectors).toHaveAttribute('placeholder', 'No limit');
    await words.fill('4');
    await vectors.fill('7');
    await dialog.getByRole('textbox', { name: 'Gemma cutoff' }).fill('0.81');
    await dialog.getByRole('textbox', { name: 'BM25F cutoff' }).fill('0.6');
    await expect(filterSwitch).toBeChecked();
    await expect(dialog.getByRole('textbox', { name: 'Fused results' })).toHaveCount(0);
    await filterSwitch.click();
    const fused = dialog.getByRole('textbox', { name: 'Fused results' });
    await expect(fused).toHaveValue('10');
    await fused.fill('45');
    await expect(words).toHaveValue('4');
    await expect(vectors).toHaveValue('7');
    await filterSwitch.click();
    await page.keyboard.press('Escape');
    expect((await sentSearch(page)).settings).toMatchObject({
      filterResults: true,
      rrfLimit: 45,
      hybridWords: 4,
      hybridVectors: 7,
      gemmaCutoff: 0.81,
      bm25Cutoff: 0.6,
    });
  });

  test('chat cutoffs accept decimal commas, preserve zero and clear back to plugin settings', async ({ page }) => {
    const dialog = await openSearch(page);
    const bm25 = dialog.getByRole('textbox', { name: 'BM25F cutoff' });
    const gemma = dialog.getByRole('textbox', { name: 'Gemma cutoff' });
    await expect(bm25).toHaveValue('');
    await expect(gemma).toHaveValue('');
    await bm25.fill('0,75');
    await gemma.fill('0.83');
    await expect(bm25).toHaveValue('0.75');
    await bm25.fill('1.5');
    await bm25.blur();
    await expect(bm25).toHaveValue('0.75');
    await bm25.fill('');
    await gemma.fill('0');
    await page.keyboard.press('Escape');
    expect((await sentSearch(page)).settings).toMatchObject({ bm25Cutoff: null, gemmaCutoff: 0 });
  });

  test('changes count for this chat at once, a wrong number does not, and Reset undoes them', async ({ page }) => {
    const dialog = await openSearch(page);
    const notes = dialog.getByRole('textbox', { name: 'Gemma results' });
    await notes.fill('12');
    await expect(dialog.getByText(SEARCH_SETTINGS_TEXT.changed('Normal'))).toBeVisible();
    await notes.fill('invalid');
    await notes.blur();
    await expect(notes).toHaveValue('12');
    await expect(dialog.getByText(/^Gemma results: enter a whole number from 0 to/)).toBeVisible();

    await dialog.getByRole('switch', { name: 'Separate search agent' }).click();
    await dialog.getByTitle('What the agent gets').click();
    await page.getByRole('menuitem', { name: 'Only my question' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Summarize the chat above (%)' })).toHaveCount(0);
    await dialog.getByTitle('What the agent returns').click();
    await page.getByRole('menuitem', { name: 'Only a summary' }).click();
    const tokens = dialog.getByRole('textbox', { name: 'Longest summary (tokens)' });
    await tokens.fill('');
    await tokens.pressSequentially('5000');
    await expect(tokens).toHaveValue('5 000');
    // A digit typed at the start keeps the cursor behind it, so the next one follows it.
    await tokens.evaluate((box: HTMLInputElement) => box.setSelectionRange(0, 0));
    await tokens.pressSequentially('12');
    await expect(tokens).toHaveValue('125 000');
    await dialog.getByTitle('Links up (backlinks)').click();
    await page.getByRole('menuitem', { name: 'Infinite' }).click();
    await page.keyboard.press('Escape');

    const { mode, settings } = await sentSearch(page);
    expect(mode).toBe('kraken');
    expect(settings).toMatchObject({
      ...{ hybridVectors: 12, agent: true, agentContext: 'question', agentResult: 'summary' },
      ...{ summaryTokens: 125_000, levelsUp: -1, chatSummaryPercent: 25 },
    });

    await searchButton(page).click();
    await searchDialog(page).getByRole('button', { name: 'Reset' }).click();
    await expect(notes).toHaveValue('');
    await expect(dialog.getByText(SEARCH_SETTINGS_TEXT.scope)).toBeVisible();
  });

  test('separate agent limits copy the current chat and survive collapse, editing and sending', async ({ page }) => {
    const dialog = await openSearch(page);
    await dialog.getByRole('switch', { name: 'Separate search agent' }).click();
    const separate = dialog.getByRole('switch', { name: 'Specify separate limits for agent' });
    const notes = dialog.getByRole('textbox', { name: 'Gemma results' }).first();
    await notes.fill('9');
    await separate.click();
    const panel = dialog.locator('details.lsai-agent-limits');
    const agentNotes = panel.getByRole('textbox', { name: 'Gemma results' });
    await expect(agentNotes).toHaveValue('9');
    await agentNotes.fill('3');
    await panel.getByRole('textbox', { name: 'Gemma cutoff' }).fill('0.73');
    await panel.getByRole('textbox', { name: 'BM25F cutoff' }).fill('0.8');
    await panel.getByRole('textbox', { name: 'Web pages to open' }).fill('7');
    await panel.getByTitle('Links up (backlinks)').click();
    await page.getByRole('menuitem', { name: 'Infinite' }).click();
    await panel.locator('summary').click();
    await expect(agentNotes).toBeHidden();
    await notes.fill('11');
    await panel.locator('summary').click();
    await expect(agentNotes).toHaveValue('3');
    await page.keyboard.press('Escape');
    const { settings } = await sentSearch(page);
    expect(settings).toMatchObject({
      hybridVectors: 11,
      levelsUp: 1,
      webPages: 0,
      agentLimits: { hybridVectors: 3, levelsUp: -1, webPages: 7, gemmaCutoff: 0.73, bm25Cutoff: 0.8 },
    });
    await searchButton(page).click();
    await separate.click();
    await expect(panel).toHaveCount(0);
    await separate.click();
    await expect(agentNotes).toHaveValue('11');
  });

  test('a new mode is named, saved, made the default and deleted', async ({ page }) => {
    const dialog = await openSearch(page);
    const isDefault = dialog.getByRole('checkbox', { name: 'Use as default for all chats', exact: true });
    await expect(isDefault).toBeChecked();
    await expect(isDefault).toBeDisabled();

    await dialog.getByTitle(SEARCH_SETTINGS_TEXT.mode, { exact: true }).click();
    await expect(page.getByRole('menuitem').first()).toContainText(SEARCH_SETTINGS_TEXT.addMode);
    await page.getByRole('menuitem').first().click();
    const name = dialog.getByRole('textbox', { name: SEARCH_SETTINGS_TEXT.name });
    await expect(name).toBeFocused();
    await expect(dialog.getByRole('switch', { name: 'Filter search results' })).toBeChecked();
    await page.keyboard.type('Deep notes');
    await dialog.getByRole('textbox', { name: 'Passes' }).fill('3');
    await expect(dialog.getByTitle(SEARCH_SETTINGS_TEXT.mode, { exact: true })).toHaveText('Deep notes');
    await expect(isDefault).not.toBeChecked();
    await isDefault.check();
    await dialog.getByRole('button', { name: SEARCH_SETTINGS_TEXT.save('Deep notes') }).click();
    await expect(dialog.getByText(SEARCH_SETTINGS_TEXT.scope)).toBeVisible();

    await pickMode(page, /^Normal/);
    await expect(isDefault).not.toBeChecked();
    await expect(isDefault).toBeEnabled();
    await pickMode(page, /^Deep notes/);
    await expect(dialog.getByRole('textbox', { name: 'Passes' })).toHaveValue('3');
    await expect(isDefault).toBeChecked();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    await dialog.getByRole('button', { name: SEARCH_SETTINGS_TEXT.delete }).click();
    await expect(dialog.getByText(SEARCH_SETTINGS_TEXT.noMode)).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Passes' })).toHaveValue('3');
    await expect(dialog.getByRole('button', { name: SEARCH_SETTINGS_TEXT.saveAsNew })).toBeVisible();
  });

  test('the search button fits every width and is hidden in browser-local chats', async ({ page }) => {
    await page.goto('/harness.html?state=working&theme=light&mic=blocked');
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    for (const width of [940, 420, 320]) {
      await page.setViewportSize({ width, height: 750 });
      await expect(searchButton(page)).toBeVisible();
      const row = page.locator('.lsai-under');
      expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }

    await page.goto('/harness.html?state=empty&theme=dark');
    await page.locator('.lsai-model').click();
    await page.locator('.lsai-pop-item[data-value="native-huggingface/onnx-community/Qwen3.5-0.8B-ONNX"]').click();
    await expect(page.getByRole('button', { name: 'Engine: Browser local', includeHidden: true })).toBeAttached();
    await expect(searchButton(page)).toBeHidden();
  });
});

test.describe('skills in the + menu', () => {
  async function openSkills(page: Page, mode = 'full'): Promise<void> {
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`/harness.html?state=empty&theme=dark&width=rail&skills=${mode}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await page.locator('.lsai-plus').click();
    await page.getByRole('menuitem', { name: /^Skills/ }).click();
  }

  /** No button for it: what is ticked counts. */
  async function closeMenu(page: Page): Promise<void> {
    await page.keyboard.press('Escape');
    await expect(page.locator('.lsai-pop')).toHaveCount(0);
  }

  const sent = (page: Page) => page.evaluate(() => window.__lsaiFixture?.sentTurns.at(-1));
  const skillId = (index: number) => `00000000-0000-4000-8000-0000000005${String(index).padStart(2, '0')}`;

  test('search and Enter pick a skill, which goes with one message only', async ({ page }) => {
    await openSkills(page);
    const search = page.getByPlaceholder('Search skills…');
    const rows = page.locator('.lsai-menu-list .lsai-pop-item');
    await expect(search).toBeFocused();
    await expect(rows).toHaveCount(11);
    await expect(page.locator('.lsai-pop')).toHaveScreenshot('skills-menu.png');

    const top = (await search.boundingBox())?.y;
    await search.fill('NOTES tasks');
    await expect(rows).toHaveText([/^Meeting notes to tasks/]);
    expect((await search.boundingBox())?.y, 'the search box stays where it is').toBe(top);
    await search.press('Enter');
    await closeMenu(page);

    const chip = page.locator('.lsai-composer .lsai-pinned');
    await expect(chip).toHaveText('✦ Meeting notes to tasks  ×');

    await page.locator('.lsai-input').fill('Sam ships it on Friday');
    await page.locator('.lsai-input').press('Enter');
    await expect(chip).toHaveCount(0);
    const turn = (await sent(page)) as Record<string, unknown>;
    expect(turn).toMatchObject({ text: 'Sam ships it on Friday', skills: [skillId(0)] });
    expect(turn.retrieved, 'note search still runs for a real question').toBeUndefined();
    await expect(page.locator('.lsai-skills-used')).toHaveText('✦ Meeting notes to tasks');

    await page.locator('.lsai-input').fill('And now without it');
    await page.locator('.lsai-input').press('Enter');
    await expect.poll(async () => (await sent(page)) as unknown).toMatchObject({ text: 'And now without it' });
    expect(await sent(page)).not.toHaveProperty('skills');
  });

  test('arrow keys reach the list, and a message can be only a skill', async ({ page }) => {
    await openSkills(page);
    const search = page.getByPlaceholder('Search skills…');
    await expect(page.locator('.lsai-menu-list .lsai-pop-item')).toHaveCount(11);
    await search.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitemcheckbox', { name: /^Draft reply/ })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(search).toBeFocused();
    await page.getByRole('menuitemcheckbox', { name: /^Draft reply/ }).click();
    await closeMenu(page);

    await page.locator('.lsai-input').press('Enter');
    await expect
      .poll(async () => (await sent(page)) as unknown)
      .toMatchObject({ text: 'Use the skill I picked.', skills: [skillId(1)], retrieved: [] });
    await expect(page.locator('.lsai-input')).toHaveValue('');
  });

  test('any number of skills can be picked, and each can be taken back', async ({ page }) => {
    await openSkills(page);
    const row = (name: string) => page.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) });
    const chips = page.locator('.lsai-composer .lsai-pinned');
    await row('Haiku').click();
    await expect(row('Haiku')).toHaveAttribute('aria-checked', 'true');
    for (const name of ['Weekly review', 'Draft reply', 'Meeting notes']) await row(name).click();
    await expect(chips).toHaveCount(4);
    await expect(page.locator('.lsai-pop')).toHaveScreenshot('skills-menu-picked.png');
    await closeMenu(page);
    await expect(page.locator('.lsai-composer')).toHaveScreenshot('skills-picked.png');

    await page.locator('.lsai-plus').click();
    await row('Haiku').click();
    await row('Meeting notes').click();
    await expect(chips).toHaveText(['✦ Weekly review  ×', '✦ Draft reply  ×']);
    await closeMenu(page);
    await chips.first().click();
    await expect(chips).toHaveText(['✦ Draft reply  ×']);
  });

  test('checklist keeps choices across searches and sends only the final selection', async ({ page }) => {
    await openSkills(page);
    const search = page.getByPlaceholder('Search skills…');
    await search.fill('Haiku');
    await search.press('Enter');
    await search.fill('Weekly review');
    await search.press('Enter');
    await search.fill('Draft reply');
    await search.press('Enter');
    await search.fill('Haiku');
    const haiku = page.getByRole('menuitemcheckbox', { name: /^Haiku/ });
    await expect(haiku).toBeChecked();
    await haiku.press('Space');
    await expect(haiku).not.toBeChecked();
    await closeMenu(page);
    await page.locator('.lsai-input').press('Enter');
    await expect.poll(() => sent(page)).toMatchObject({ skills: [skillId(2), skillId(1)] });
  });

  test('a refused message keeps its skill', async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto('/harness.html?state=empty&theme=dark&width=rail&skills=full&rejectSend=1');
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await page.locator('.lsai-plus').click();
    await page.getByRole('menuitem', { name: /^Skills/ }).click();
    await page.getByRole('menuitemcheckbox', { name: /^Haiku/ }).click();
    await closeMenu(page);
    await page.locator('.lsai-input').press('Enter');
    await expect(page.locator('.lsai-error')).toContainText('Could not send');
    await expect(page.locator('.lsai-composer .lsai-pinned')).toHaveText('✦ Haiku  ×');
    await expect(page.locator('.lsai-input')).toHaveValue('');
  });

  test('skills are one row until opened, and the row says how many are picked', async ({ page }) => {
    await openSkills(page);
    const head = page.getByRole('menuitem', { name: /^Skills/ });
    await page.getByRole('menuitemcheckbox', { name: /^Haiku/ }).click();
    await expect(page.getByRole('menuitem', { name: 'Done', exact: true })).toHaveCount(0);
    await head.click();
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    await expect(head).toContainText('1 picked');
    await expect(page.getByPlaceholder('Search skills…')).toHaveCount(0);
  });

  test('a new skill is written in a window, which stays open when that fails', async ({ page }) => {
    await openSkills(page, 'none');
    await expect(page.getByRole('menuitemcheckbox', { name: /^Investigate this page/ })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Add skill…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a skill' });
    const add = dialog.getByRole('button', { name: 'Add', exact: true });
    await expect(dialog.getByLabel('Name')).toBeFocused();
    await expect(dialog).toHaveScreenshot('skill-dialog.png');
    await add.click();
    await expect(dialog).toContainText('Fill in a name and the instructions.');

    await dialog.getByLabel('Name').fill('Broken');
    await dialog.getByLabel('Instructions').fill('Write short sentences.');
    await add.click();
    await expect(dialog).toContainText('Open a graph in Logseq first.');
    await expect(dialog.getByLabel('Instructions')).toHaveValue('Write short sentences.');

    await dialog.getByLabel('Name').fill('Letters');
    await add.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('menuitemcheckbox', { name: /^Letters/ })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Edit skills…' }).click();
    expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls)).toEqual(['add skill Letters', 'skills page']);
    await expect(page.getByRole('menuitem', { name: 'Edit skills…' })).toBeVisible();
  });

  test('the Logseq AI app says where to add skills, and a failed read says why', async ({ page }) => {
    await openSkills(page, 'app');
    await expect(page.locator('.lsai-pop')).toContainText('open the page “AI skills” in Logseq');
    await expect(page.getByRole('menuitem', { name: 'Add skill…' })).toHaveCount(0);
    await openSkills(page, 'failing');
    await expect(page.locator('.lsai-pop')).toContainText('Open a graph in Logseq first.');
    await closeMenu(page);
  });
});

test.describe('MCP servers in the + menu', () => {
  async function openServers(page: Page, mode = 'full'): Promise<void> {
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`/harness.html?state=empty&theme=dark&width=rail&mcp=${mode}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await page.locator('.lsai-plus').click();
    await page.getByRole('menuitem', { name: /^MCP servers/ }).click();
  }

  const calls = (page: Page) => page.evaluate(() => window.__lsaiFixture?.editorCalls);
  const server = (page: Page, name: string) =>
    page.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`, 'u') });

  test('a tick connects a server and another click disconnects it', async ({ page }) => {
    await openServers(page);
    const tracker = server(page, 'Tracker');
    await expect(tracker).toBeChecked();
    await expect(tracker).toContainText('2 tools · example.com');
    await expect(page.locator('.lsai-pop')).toHaveScreenshot('mcp-menu.png');
    await tracker.click();
    await expect(tracker).not.toBeChecked();
    await expect(tracker).toBeFocused();
    await tracker.click();
    await expect(tracker).toBeChecked();
    await expect(page.getByRole('menuitem', { name: /^MCP servers/ })).toContainText('1 on');
    await page.getByRole('menuitem', { name: 'Manage servers…' }).click();
    expect(await calls(page)).toEqual(['settings']);
  });

  test('a server is added in a window that keeps what was typed when it fails', async ({ page }) => {
    await openServers(page);
    await page.getByRole('menuitem', { name: 'Add server…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add an MCP server' });
    const token = dialog.getByLabel('Token');
    await expect(dialog.getByLabel('Name')).toBeFocused();
    await expect(token).toHaveAttribute('type', 'password');
    await expect(dialog).toHaveScreenshot('mcp-dialog.png');
    await dialog.getByRole('button', { name: 'Connect' }).click();
    await expect(dialog).toContainText('Fill in a name and an address.');

    await dialog.getByLabel('Name').fill('Broken');
    await dialog.getByLabel('Address').fill('https://example.com/other');
    await token.fill('secret-token');
    await token.press('Enter');
    await expect(dialog).toContainText('The server refused access.');
    await expect(token).toHaveValue('secret-token');

    await dialog.getByLabel('Name').fill('Files');
    await dialog.getByRole('button', { name: 'Connect' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(server(page, 'Files')).toBeChecked();
  });

  test('a sign-in shows its address first, and the server is there when the browser is done', async ({ page }) => {
    await openServers(page);
    await page.getByRole('menuitem', { name: 'Add server…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add an MCP server' });
    await dialog.getByLabel('Name').fill('Linear');
    await dialog.getByLabel('Address').fill('https://mcp.linear.app/mcp');
    await dialog.getByRole('button', { name: 'Connect' }).click();
    await expect(dialog).toContainText('You sign in at sign-in.example, in your browser.');
    expect(await calls(page), 'nothing opens by itself').toEqual([]);
    await dialog.getByRole('button', { name: 'Open sign-in.example' }).click();
    await expect(dialog).toContainText('Waiting for your browser…');
    expect(await calls(page)).toEqual(['browser https://sign-in.example/authorize?state=x']);
    await expect(dialog).toHaveCount(0);
    await expect(server(page, 'Linear')).toBeChecked();
  });

  test('a known service fills in its address, and a wrong token is stopped with a way to fix it', async ({ page }) => {
    await openServers(page);
    await page.getByRole('menuitem', { name: 'Add server…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add an MCP server' });
    const token = dialog.getByLabel('Token');
    await dialog.getByRole('button', { name: 'Linear' }).click();
    await expect(dialog.getByLabel('Address')).toHaveValue('https://mcp.linear.app/mcp');
    await expect(dialog).toContainText('Leave the token empty.');

    await token.fill('ghp_example');
    await token.press('Enter');
    await expect(dialog).toContainText('This looks like a GitHub token');
    await token.fill('hf_example');
    await dialog.getByRole('button', { name: 'Connect anyway' }).click();
    await expect(dialog, 'changed text is checked again').toContainText('This looks like a Hugging Face token');

    await dialog.getByRole('button', { name: 'Notion' }).click();
    await expect(token).toHaveValue('');
    await token.fill('ntn_example');
    await token.press('Enter');
    await expect(dialog).toHaveScreenshot('mcp-dialog-problem.png');
    await dialog.getByRole('button', { name: 'Fix and connect' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(server(page, 'Notion')).toBeChecked();
  });

  test('a sign-in that is over starts again from its row, and closing the window cancels it', async ({ page }) => {
    await openServers(page, 'ended');
    await expect(server(page, 'Notes')).toContainText('Sign in again · notes.example');
    await server(page, 'Notes').click();
    const dialog = page.getByRole('dialog', { name: 'Sign in to Notes' });
    await expect(dialog.getByRole('button', { name: 'Open sign-in.example' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await calls(page)).toEqual(['cancel sign-in s1']);
  });
});

test.describe('projects', () => {
  async function openChat(page: Page, parameters: string): Promise<void> {
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`/harness.html?theme=dark&width=rail&${parameters}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  }

  async function openList(page: Page): Promise<void> {
    await page.locator('.lsai-plus').click();
    await page.getByRole('menuitem', { name: /^Project/ }).click();
  }

  async function send(page: Page, text: string): Promise<void> {
    await page.locator('.lsai-input').fill(text);
    await page.locator('.lsai-input').press('Enter');
  }

  /** The reply ends, so the next message starts a turn of its own. */
  const endReply = (page: Page, seq: number) =>
    page.evaluate((number) => {
      window.__lsaiFixture?.dispatch({
        ...{ seq: number, epoch: 'fixture-epoch', ts: 0, chatId: 'fixture-chat', turnId: `sent-${number}` },
        ...{ type: 'turn.end', data: { stopReason: 'end' } },
      });
    }, seq);
  const sent = (page: Page) => page.evaluate(() => window.__lsaiFixture?.sentTurns.at(-1));
  const calls = (page: Page) => page.evaluate(() => window.__lsaiFixture?.editorCalls);
  const projectId = (index: number) => `00000000-0000-4000-8000-0000000006${String(index).padStart(2, '0')}`;
  const chip = (page: Page) => page.locator('.lsai-view:not([hidden]) .lsai-project');
  const menu = (page: Page) => page.locator('.lsai-pop');

  test('the first visible project menu includes the current page and stays still', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full&holdCandidate');
    await openList(page);
    const bounds = await menu(page).evaluate(async (popup) => {
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await frame();
      const hidden = getComputedStyle(popup).opacity === '0';
      window.dispatchEvent(new Event('candidateReady'));
      await frame();
      const first = popup.getBoundingClientRect().toJSON();
      const hasPage = popup.textContent?.includes('Shed notes');
      await Promise.all(popup.getAnimations().map((animation) => animation.finished));
      return { hidden, hasPage, first, last: popup.getBoundingClientRect().toJSON() };
    });
    expect(bounds.hidden).toBe(true);
    expect(bounds.hasPage).toBe(true);
    expect(bounds.first).toEqual(bounds.last);
    await expect(page.getByPlaceholder('Search projects…')).toBeFocused();
  });

  test('a slow page lookup leaves the visible search box and popup in place', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full&holdCandidate');
    await openList(page);
    const search = page.getByPlaceholder('Search projects…');
    await expect(search).toBeFocused();
    const box = await menu(page).boundingBox();
    const field = await search.boundingBox();
    await page.evaluate(() => window.dispatchEvent(new Event('candidateReady')));
    await expect(menu(page)).toContainText('Shed notes');
    expect(await menu(page).boundingBox()).toEqual(box);
    expect(await search.boundingBox()).toEqual(field);
    await expect(search).toBeFocused();
  });

  test('the open page has its own space and exposes the entire clipped name', async ({ page }) => {
    const name = 'Auto Electric Sprint 1 planning and follow-up notes';
    await openChat(
      page,
      `state=complete&projects=full&chatProject=0&holdCandidate&noInstructions&candidateName=${encodeURIComponent(name)}`,
    );
    await chip(page).click();
    const remove = page.getByRole('menuitem', { name: 'Remove project…' });
    const create = page.getByRole('menuitem', { name: 'New project…' });
    await expect(remove).toBeVisible();
    await create.focus();
    const before = await Promise.all([menu(page).boundingBox(), remove.boundingBox(), create.boundingBox()]);
    await page.evaluate(() => window.dispatchEvent(new Event('candidateReady')));
    const add = page.getByRole('menuitem', { name: `Add to projects · “${name}”` });
    await expect(add).toBeVisible();
    await expect(create).toBeFocused();
    expect(await Promise.all([menu(page).boundingBox(), remove.boundingBox(), create.boundingBox()])).toEqual(before);
    await add.hover();
    expect(await add.locator('.lsai-pop-label').evaluate((label) => label.scrollWidth > label.clientWidth)).toBe(true);
    await expect(add).toHaveAttribute(
      'title',
      `Add “${name}” to “AI Projects” and select it for chat. The page text stays unchanged.`,
    );
  });

  test('Escape dismisses a pending menu before its rows arrive', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full&holdCandidate');
    await openList(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.dispatchEvent(new Event('candidateReady')));
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('.lsai-plus')).toBeFocused();
  });

  test('search and Enter choose a project, and every message of the chat says so', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full');
    await expect(chip(page)).toHaveCount(0);
    await openList(page);
    const search = page.getByPlaceholder('Search projects…');
    await expect(search).toBeFocused();
    await expect(page.getByRole('menuitem', { name: 'Add to projects · “Shed notes”' })).toBeVisible();
    await expect(search, 'rows that arrive later leave the keyboard where it is').toBeFocused();
    await search.fill('AI log');
    await expect(page.locator('.lsai-menu-list .lsai-pop-item')).toHaveText(['Logseq AI']);
    await search.press('Enter');

    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('.lsai-input')).toBeFocused();
    await expect(chip(page)).toHaveText('Logseq AI');
    await send(page, 'What is open?');
    await expect.poll(() => sent(page)).toMatchObject({ text: 'What is open?', project: projectId(1) });
    await endReply(page, 1);
    await send(page, 'And now?');
    await expect.poll(() => sent(page)).toMatchObject({ text: 'And now?', project: projectId(1) });
    await expect(chip(page)).toHaveText('Logseq AI');
  });

  test('a new project needs a name and a second click, and a refused name can be corrected', async ({ page }) => {
    await openChat(page, 'state=empty&projects=none');
    await openList(page);
    await expect(menu(page)).toContainText('A project is a page in your notes.');
    await page.getByRole('menuitem', { name: 'New project…' }).click();
    const name = page.getByPlaceholder('Name of the project');
    await expect(name).toBeFocused();
    expect(await calls(page), 'nothing is written yet').toEqual([]);

    await name.fill('Garden/Shed');
    await name.press('Enter');
    await expect(menu(page)).toContainText('The name can’t have / # [ or ] in it.');
    await expect(name).toHaveValue('Garden/Shed');
    await expect(name).toBeFocused();
    await expect(menu(page)).toHaveScreenshot('projects-new.png');
    await name.fill('Garden');
    await page.getByRole('menuitem', { name: 'Create project' }).click();

    await expect(chip(page)).toHaveText('Garden');
    expect(await calls(page)).toEqual(['create project Garden']);
    await send(page, 'Hello');
    await expect.poll(() => sent(page)).toMatchObject({ project: projectId(9) });
  });

  test('the words of a search without a match become the name', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full');
    await openList(page);
    await page.getByPlaceholder('Search projects…').fill('Boat');
    await expect(menu(page)).toContainText('No project matches.');
    await page.getByRole('menuitem', { name: 'New project…' }).click();
    await expect(page.getByPlaceholder('Name of the project')).toHaveValue('Boat');
  });

  test('the open page can become a project, with a word about its instructions', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full');
    await openList(page);
    await expect(menu(page)).toContainText('“Shed notes” has AI instructions.');
    await page.getByRole('menuitem', { name: 'Add to projects · “Shed notes”' }).click();
    await expect(chip(page)).toHaveText('Shed notes');
    expect(await calls(page)).toEqual(['adopt project Shed notes']);
  });

  test('the instructions of a project open in the prompt editor, and an empty text removes them', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0&projectRule=Answer%20in%20Ukrainian.');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Edit instructions…' }).click();

    const editor = page.getByRole('dialog', { name: 'Instructions for “Garden 2027”' });
    const box = editor.getByRole('textbox');
    await expect(menu(page)).toHaveCount(0);
    await expect(box).toHaveValue('Answer in Ukrainian.');
    await box.fill('');
    await expect(box).toHaveAttribute('placeholder', /Save an empty text to remove the instructions/);
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(editor).toHaveCount(0);
    expect(await calls(page)).toEqual([`instructions ${projectId(0)} `]);
  });

  test('a saved chat shows its project, opens its page and can leave it', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await expect(chip(page)).toHaveText('Garden 2027');
    await chip(page).click();
    await expect(page.locator('.lsai-menu-list .lsai-pop-item').first()).toContainText('✓');
    await expect(page.getByRole('menuitem', { name: 'Add to projects · “Shed notes”' })).toBeVisible();
    await expect(menu(page)).toHaveScreenshot('projects-menu.png');
    await page.getByRole('menuitem', { name: 'Open “Garden 2027”' }).click();
    expect(await calls(page)).toEqual([`project ${projectId(0)}`]);

    await chip(page).click();
    await page.getByRole('button', { name: 'Take this chat out of the project' }).click();
    await expect(chip(page)).toHaveCount(0);
    await send(page, 'Something else');
    await expect.poll(() => sent(page)).toMatchObject({ project: null });
    await endReply(page, 1);
    await send(page, 'And more');
    await expect.poll(() => sent(page)).toMatchObject({ text: 'And more' });
    expect(await sent(page), 'the chat has left it, so there is nothing more to say').not.toHaveProperty('project');
  });

  test('Claude Code is connected to a project on a click, with a command to copy, and its access is a choice', async ({
    page,
  }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Connect Claude Code…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Claude Code and “Garden 2027”' });
    const access = dialog.getByTitle('Graph access');
    await expect(access).toHaveText('Project');
    await access.click();
    await page.getByRole('menuitem', { name: 'Full graph' }).click();
    await expect(access).toHaveText('Full graph');
    await access.click();
    await page.getByRole('menuitem', { name: 'Project', exact: true }).click();
    await expect(dialog.locator('code')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(dialog.locator('code')).toContainText('mcp claude-code --project');
    const savedChats = dialog.getByTitle('Saved chats');
    await expect(savedChats).toHaveText('This project');
    await savedChats.click();
    await page.getByRole('menuitem', { name: 'All chats' }).click();
    await expect(savedChats).toHaveText('All chats');
    await expect(dialog).toHaveScreenshot('projects-claude-code.png');
    await dialog.getByRole('button', { name: 'Disconnect' }).click();
    await expect(dialog.locator('code')).toHaveCount(0);
  });

  test('Codex has a connection of its own', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Connect Codex…' }).click();
    const codex = page.getByRole('dialog', { name: 'Codex and “Garden 2027”' });
    await codex.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(codex.locator('code')).toContainText('mcp codex --project');
    await page.keyboard.press('Escape');
    await expect(codex).toHaveCount(0);
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Connect Claude Code…' }).click();
    const claude = page.getByRole('dialog', { name: 'Claude Code and “Garden 2027”' });
    await expect(claude.getByRole('button', { name: 'Connect', exact: true })).toBeVisible();
  });

  test('paused newer notes leave the project overview available without a search action', async ({ page }) => {
    test.skip(!PAUSED_FEATURES.projectNewerNotes, 'the feature is on');
    await openChat(page, 'state=complete&projects=full&chatProject=0&review');
    const card = page.getByRole('region', { name: 'Where “Garden 2027” stands' });
    await expect(card).toContainText('No peat in the beds · 2026-11-03');
    await expect(card).not.toContainText('Compost ran out in one bed');
    await chip(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Look for newer notes…' })).toHaveCount(0);
  });

  test('coming back to a project shows its last decision, what is open and one newer note', async ({ page }) => {
    test.skip(PAUSED_FEATURES.projectNewerNotes, 'the feature is paused');
    await openChat(page, 'state=complete&projects=full&chatProject=0&review');
    const card = page.getByRole('region', { name: 'Where “Garden 2027” stands' });
    await expect(card).toContainText('No peat in the beds · 2026-11-03');
    await expect(card).toContainText('Compost ran out in one bed · 2026-12-02');
    await expect(card).toHaveScreenshot('projects-card.png');
    await card.getByRole('button', { name: 'Check this' }).click();
    await expect(page.locator('.lsai-view:not([hidden]) textarea')).toHaveValue(/newer note \[id:[^\]]+\] change/);
    await send(page, 'Go on');
    await expect(card).toBeHidden();
  });

  test('newer notes are looked for on a click, and a question about one goes into the text box', async ({ page }) => {
    test.skip(PAUSED_FEATURES.projectNewerNotes, 'the feature is paused');
    await openChat(page, 'state=complete&projects=full&chatProject=0&review');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Look for newer notes…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Newer notes about “Garden 2027”' });
    await expect(dialog).toContainText('Compost ran out in one bed');
    await expect(dialog).toHaveScreenshot('projects-newer-notes.png');
    await dialog.getByRole('button', { name: 'Check this' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.lsai-view:not([hidden]) textarea')).toHaveValue(/Could the newer note/);
  });

  test('files add up over several choices, and one can be taken off the list', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Import meetings or documents…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import into “Garden 2027”' });
    const add = async (button: string, names: string[]) => {
      const choosing = page.waitForEvent('filechooser');
      await dialog.getByRole('button', { name: button }).click();
      const chooser = await choosing;
      expect(chooser.isMultiple()).toBe(true);
      await chooser.setFiles(names.map((name) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from('Text') })));
    };
    await add('Choose files…', ['One.md', 'Two.md']);
    await expect(dialog.getByRole('button', { name: 'Import 2 files' })).toBeVisible();
    await add('Add more files…', ['Two.md', 'Three.md']);
    await expect(dialog.getByRole('button', { name: 'Import 3 files' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Take “One.md” off this list' }).click();
    await expect(dialog.getByRole('button', { name: 'Import 2 files' })).toBeVisible();
  });

  test('the + menu marks no row until the keyboard is used', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await page.locator('.lsai-plus').click();
    const rows = page.locator('.lsai-pop .lsai-pop-item');
    await page.mouse.move(0, 0);
    await expect(rows.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await page.keyboard.press('ArrowDown');
    const focused = page.locator('.lsai-pop .lsai-pop-item:focus');
    await expect(focused).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(focused).toHaveCSS('outline-style', 'none');
  });

  test('files are shown before they are imported, and a meeting generates notes with its own prompt', async ({
    page,
  }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Import meetings or documents…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import into “Garden 2027”' });
    const choosing = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: 'Choose files…' }).click();
    const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await (await choosing).setFiles([file('Weekly.txt', 'Ann: hello'), file('Empty.txt', '')]);
    await expect(dialog).toContainText('New on “Garden 2027 meetings”, 1 block');
    await expect(dialog).toHaveScreenshot('projects-import.png');
    await dialog.getByRole('button', { name: 'Import 1 file' }).click();
    await expect(dialog).toContainText('Imported to “Garden 2027 meetings”');
    const prompt = dialog.getByRole('textbox', { name: 'Meeting prompt' });
    await dialog.getByRole('button', { name: 'Edit prompt' }).click();
    const editor = page.locator('dialog.lsai-mode-prompt');
    await expect(editor.getByRole('textbox')).toHaveValue('Default meeting');
    await editor.getByRole('textbox').fill('Check source dates.');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(prompt).toHaveValue(/Decisions.*Open questions.*Tasks.*Summary for agents/s);
    await expect(dialog.getByRole('switch', { name: 'Save to chat' })).toHaveAttribute('aria-checked', 'false');
    await prompt.fill('Summarize deadlines');
    await dialog.getByRole('button', { name: 'Generate' }).click();
    await expect(dialog).toContainText('Generating notes');
    await expect(dialog).toContainText(/Summarize deadlines · .+ · false/);
    await expect(dialog).toContainText('Meeting date: 2026-11-03');
    await expect(dialog).not.toContainText('[[');
    await dialog.getByRole('button', { name: 'Open journal day' }).click();
    await expect
      .poll(() => page.evaluate(() => window.__lsaiFixture?.editorCalls))
      .toContainEqual('project 00000000-0000-4000-8000-000000000642');
  });

  test('meeting generation notifies after the import window closes', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Import meetings or documents…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import into “Garden 2027”' });
    const choosing = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: 'Choose files…' }).click();
    await (
      await choosing
    ).setFiles(
      ['Weekly', 'Review'].map((name) => ({
        name: name + '.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Ann: hello'),
      })),
    );
    await dialog.getByRole('button', { name: 'Import 2 files' }).click();
    const prompts = dialog.getByRole('textbox', { name: 'Meeting prompt' });
    await expect(prompts).toHaveCount(2);
    await prompts.first().fill('List next steps');
    await expect(prompts.last()).toHaveValue(/Decisions/);
    await dialog.getByRole('switch', { name: 'Save to chat' }).first().click();
    await expect(dialog.getByRole('switch').last()).toHaveAttribute('aria-checked', 'false');
    await dialog.getByRole('button', { name: 'Generate' }).first().click();
    await expect(dialog).toContainText('Generating notes');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.__lsaiFixture?.editorCalls))
      .toContain('Meeting notes ready for “Weekly”.');
  });

  test('an investigation is counted before it starts, and can be stopped and continued', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Investigations…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Investigations in “Garden 2027”' });
    await expect(dialog).toContainText('Stopped · 120 of 180 notes read, 14 findings');
    await dialog.getByRole('button', { name: 'Edit prompt' }).click();
    const editor = page.locator('dialog.lsai-mode-prompt');
    await expect(editor.getByRole('textbox')).toHaveValue('Default investigation');
    await editor.getByRole('textbox').fill('Check source dates.');
    await editor.getByRole('button', { name: 'Save' }).click();
    const examples = dialog.getByText('Examples', { exact: true });
    const questions = dialog.getByRole('listitem');
    await expect(questions).toHaveCount(0);
    await examples.click();
    await expect(questions).toHaveCount(6);
    await expect(questions.last()).toHaveText('Why do my personal projects usually stall?');
    await examples.click();
    await dialog.getByRole('button', { name: 'This project' }).click();
    await page.getByRole('menuitem', { name: 'The whole graph' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Keywords (optional)' })).toHaveValue('');
    await expect(dialog.getByRole('button', { name: 'Count notes' })).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Question' }).fill('What helps against slugs?');
    await dialog.getByRole('button', { name: 'Count notes' }).click();
    await expect(dialog).toContainText('312 notes, about 184,000 tokens');
    await expect(dialog).toHaveScreenshot('projects-investigations.png');
    await dialog.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(dialog).toContainText('Running · 24 of 312 notes read');
    await dialog.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Continue' })).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Continue' }).first().click();
    await expect(dialog).toContainText('Running · 24 of 312 notes read');
  });

  test('a page of a private part that cloud models can read is offered to be marked', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0&review=private');
    const card = page.getByRole('region', { name: 'Where “Garden 2027” stands' });
    await expect(card).toContainText('Cloud models can read “Garden 2027 meetings”');
    await card.getByRole('button', { name: 'Make private' }).click();
    await expect(card).toContainText('Marked #private.');
  });

  test('a project is taken off the list only after a second click', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Remove project…' }).click();
    await expect(page.getByText('Its pages and notes stay in your graph.')).toBeVisible();
    await page.getByRole('menuitem', { name: 'Remove “Garden 2027”' }).click();
    await expect(chip(page)).toHaveCount(0);
  });

  test('forgetting a note lists its copies, and removes only the ones that are switched on', async ({ page }) => {
    await page.goto('/harness.html?state=complete&theme=dark&forget');
    const dialog = page.getByRole('dialog', { name: 'Forget this note' });
    await expect(dialog).toContainText('with 1 block under it, and 1 waiting suggestion');
    await dialog.getByRole('switch', { name: 'Chat “Colors”' }).click();
    await expect(dialog).toHaveScreenshot('projects-forget.png');
    await dialog.getByRole('button', { name: 'Forget', exact: true }).click();
    await expect(dialog).toContainText('Forgotten.');
  });

  test('another project gets a chat of its own', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await expect(page.locator('.lsai-tab')).toHaveCount(1);
    await openList(page);
    await page.getByRole('menuitem', { name: 'Move to Lviv' }).click();
    await expect(page.locator('.lsai-tab')).toHaveCount(2);
    await expect(page.locator('.lsai-view:not([hidden]) .lsai-empty')).toBeVisible();
    await expect(chip(page)).toHaveText('Move to Lviv');
    await page.locator('.lsai-tab').first().click();
    await expect(chip(page)).toHaveText('Garden 2027');
  });

  test('a project of another graph is shown as such, and nothing about it is sent', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=7');
    await expect(chip(page)).toHaveText('Project not in this graph');
    await expect(chip(page)).toHaveClass(/lsai-project-elsewhere/);
    await send(page, 'What is open?');
    await expect.poll(() => sent(page)).toMatchObject({ text: 'What is open?' });
    expect(await sent(page)).not.toHaveProperty('project');
    await expect(chip(page)).toHaveText('Project not in this graph');
  });

  test('the Logseq AI app offers projects without making them, and a failed read still lets a chat leave', async ({
    page,
  }) => {
    await openChat(page, 'state=empty&projects=app');
    await openList(page);
    await expect(page.locator('.lsai-menu-list .lsai-pop-item')).toHaveCount(3);
    await expect(menu(page)).toContainText('New projects are made in Logseq.');
    await expect(page.getByRole('menuitem', { name: /New project|Add to projects/ })).toHaveCount(0);

    await openChat(page, 'state=complete&projects=failing&chatProject=0');
    await expect(chip(page)).toHaveText('Project');
    await chip(page).click();
    await expect(menu(page)).toContainText('Open a graph in Logseq first.');
    await page.getByRole('button', { name: 'Take this chat out of the project' }).click();
    await expect(chip(page)).toHaveCount(0);
  });

  test('the project, skills and the text box share the composer', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full&skills=full');
    await openList(page);
    await page.getByRole('menuitem', { name: 'Garden 2027' }).click();
    await page.locator('.lsai-plus').click();
    await page.getByRole('menuitem', { name: /^Skills/ }).click();
    await page.getByRole('menuitemcheckbox', { name: /^Haiku/ }).click();
    await page.keyboard.press('Escape');
    await page.locator('.lsai-input').focus();
    await expect(page.locator('.lsai-composer')).toHaveScreenshot('projects-composer.png');
  });
});

test('web search lives in Search and unavailable models explain why', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  const search = page.locator('.lsai-search-settings');
  const dot = () => search.evaluate((button) => getComputedStyle(button, '::after').content);
  await expect.poll(dot).toBe('""');
  await search.click();
  const web = page.getByRole('switch', { name: 'Web search', exact: true });
  await expect(web).toBeChecked();
  await web.click();
  await expect(web).not.toBeChecked();
  const limit = page.getByRole('textbox', { name: 'Web searches', exact: true });
  await expect(limit).toHaveValue('');
  await expect(limit).toHaveAttribute('placeholder', 'No minimum');
  await limit.fill('5');
  await page.keyboard.press('Escape');
  await expect.poll(dot).toBe('none');
  await search.click();
  await expect(web).not.toBeChecked();
  await expect(limit).toHaveValue('5');
  await limit.clear();
  await page.keyboard.press('Escape');
  await search.click();
  await expect(limit).toHaveValue('');
  await web.click();
  await expect.poll(dot).toBe('""');
  await page.keyboard.press('Escape');
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="ollama/gemma4:12b"]').click();
  await search.click();
  await expect.poll(dot).toBe('none');
  await expect(web).toBeDisabled();
  await expect(web).not.toBeChecked();
  await expect(page.getByText(/unavailable for Ollama/)).toBeVisible();
});

test('the composer gear clears its highlight after closing even with automatic writes', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=wide&autoWrites');
  const gear = page.locator('.lsai-open-settings');
  const clear = 'rgba(0, 0, 0, 0)';
  await expect(gear).toHaveAttribute('data-approval', 'additions');
  await expect(gear).toHaveCSS('background-color', clear);
  await gear.click();
  await page.mouse.move(1, 1);
  await expect(gear).not.toHaveCSS('background-color', clear);
  await page.keyboard.press('Escape');
  await expect(gear).toBeFocused();
  await expect(gear).toHaveCSS('background-color', clear);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.locator('.lsai-input').click();
  await expect(gear).toHaveCSS('background-color', clear);
});

test('a chat saved with approval rules of its own follows the plugin settings', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=wide&chatAuto=all');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const settings = page.locator(`${at(MODEL_CONTROLS_CLASS.settings)}:visible`);
  await page.getByRole('button', { name: TAB_STRIP_TEXT.closeTab }).click();
  await page.getByRole('button', { name: 'Show or hide your chats' }).click();
  await page
    .getByText(/^Review current page/)
    .last()
    .click();
  await expect(settings).toHaveAttribute('data-approval', 'review');
  await settings.click();
  const menu = page.getByRole('menu');
  await expect(menu).toContainText(SETTINGS_ROW_TEXT.plugin.label);
  await expect(menu).not.toContainText(MODEL_CONTROLS_TEXT.permission.review);
  await expect(menu).not.toContainText(MODEL_CONTROLS_TEXT.permission.additions);
  await page.keyboard.press('Escape');

  await page.locator('textarea:visible').fill('Go on');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns))
    .toMatchObject([
      { options: { auto: { writes: false, edits: false, deletes: false }, search: { mode: 'normal' } } },
    ]);
});

for (const state of ['empty', 'complete']) {
  test(`slow send keeps the request visible with chat state ${state}`, async ({ page }) => {
    await page.clock.install();
    await page.goto(`/harness.html?state=${state}&slowSend`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await page.locator('textarea:visible').fill('Keep this message visible');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.length)).toBe(1);
    await page.clock.runFor(3200);
    await expect(page.getByText('Keep this message visible', { exact: true })).toBeVisible({ timeout: 500 });
    await expect(page.locator('.lsai-empty')).toHaveCount(0);
  });
}

test('each message carries the effort, fast mode and web choices the composer shows', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const pick = async (control: string, value: string): Promise<void> => {
    await page.locator(at(control)).click();
    await page.getByRole('menu').locator(`[data-value="${value}"]`).click();
  };
  await pick(MODEL_CONTROLS_CLASS.effort, 'high');
  await expect(page.locator(at(MODEL_CONTROLS_CLASS.effort))).toHaveText('High');
  await page.locator('.lsai-search-settings').click();
  await page.getByRole('switch', { name: 'Web search', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator(at(MODEL_CONTROLS_CLASS.fast)).click();
  await expect(page.getByText(/^Fast mode is on for this chat/)).toBeVisible();

  await page.locator('textarea:visible').fill('Go on');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.length)).toBe(1);
  const [sent] = (await page.evaluate(() => window.__lsaiFixture?.sentTurns)) ?? [];
  expect(sent).toMatchObject({
    provider: 'claude',
    model: 'opus',
    effort: 'high',
    options: { fast: true, auto: { writes: false, edits: false, deletes: false } },
  });
  expect(sent).not.toHaveProperty('web');
});

test('the Context picker keeps left and right page choices separate', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');

  const contextButton = page.getByRole('button', { name: 'Context' });
  await contextButton.click();
  const picker = page.locator('.lsai-context-pop');
  await expect(picker).toBeVisible();
  await expect(picker).toContainText('Full text is shared only with your next message.');
  await expect(picker).toContainText('Only blocks your privacy rules allow');
  await expect(picker).toContainText('Main page');
  await expect(picker).toContainText('Right sidebar');
  await expect(picker).toContainText('Open side page');
  await expect(picker).toContainText('Collapsed side page (collapsed)');
  await expect(page.locator('.lsai-context-right')).toHaveCSS('border-left-width', '1px');

  const switches = picker.getByRole('switch');
  await expect(switches).toHaveCount(5);
  await expect(switches.nth(0)).toHaveAttribute('aria-checked', 'true');
  await expect(switches.nth(1)).toHaveAttribute('aria-checked', 'false');
  await expect(switches.nth(2)).toHaveAttribute('aria-checked', 'true');
  await expect(switches.nth(3)).toHaveAttribute('aria-checked', 'false');
  await expect(switches.nth(4)).toHaveAttribute('aria-checked', 'false');
  await expect(contextButton).toHaveAttribute('aria-expanded', 'true');

  await switches.nth(1).click();
  await switches.nth(4).click();
  await expect(picker).toBeVisible();
  await expect(switches.nth(1)).toHaveAttribute('aria-checked', 'true');
  await expect(switches.nth(4)).toHaveAttribute('aria-checked', 'true');

  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(contextButton).toHaveAttribute('aria-expanded', 'false');
  await contextButton.click();
  await expect(picker.getByRole('switch').nth(1)).toHaveAttribute('aria-checked', 'true');
  await expect(picker.getByRole('switch').nth(4)).toHaveAttribute('aria-checked', 'true');
});

for (const { width, dateRows } of [
  { width: 'wide', dateRows: 1 },
  { width: 'rail', dateRows: 2 },
]) {
  test(`the Context window cuts off no hint and no date in a ${width} panel`, async ({ page }) => {
    await page.setViewportSize({ width: width === 'wide' ? 600 : 420, height: 800 });
    await page.goto(`/harness.html?state=empty&width=${width}`);
    // A wide font, as some Logseq themes set.
    await page.addStyleTag({ content: '#lsai-panel * { font-family: monospace !important; }' });
    await page.getByRole('button', { name: 'Context' }).click();

    const hints = page.locator('.lsai-context-pop .lsai-context-toggle-hint');
    expect(await hints.evaluateAll((all) => all.every((hint) => hint.scrollWidth <= hint.clientWidth))).toBe(true);
    await expect(hints.first()).toHaveCSS('white-space', 'normal');

    const scope = page.locator('.lsai-search-scope');
    const fields = [scope.getByTitle('Date field'), scope.getByLabel('From'), scope.getByLabel('Through')];
    const [date, from, through] = await Promise.all(fields.map((field) => field.boundingBox()));
    expect(from!.width).toBeGreaterThanOrEqual(140);
    expect(through!.width).toBeCloseTo(from!.width, 0);
    expect(through!.y).toBeCloseTo(from!.y, 0);
    expect(from!.y > date!.y + date!.height ? 2 : 1).toBe(dateRows);
  });
}

test('full page text lasts for one send and metadata stays enabled', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=wide');
  const context = page.locator('.lsai-under-page button').first();
  await context.click();
  const switches = page.locator('.lsai-context-pop').getByRole('switch');
  await switches.nth(1).click();
  await switches.nth(3).click();
  await page.keyboard.press('Escape');
  await page.locator('.lsai-input').fill('Summarize');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.length)).toBe(1);
  const [sent] = (await page.evaluate(() => window.__lsaiFixture?.sentTurns)) ?? [];
  expect(sent).toMatchObject({
    context: {
      items: [
        { source: 'main', metadata: true, text: true },
        { source: 'sidebar', metadata: true, text: true },
      ],
    },
  });
  await context.click();
  for (const index of [0, 1, 2, 3]) {
    await expect(switches.nth(index)).toHaveAttribute('aria-checked', String(index % 2 === 0));
  }
});

test('the right gear edits instructions for this chat only', async ({ page }) => {
  await page.goto('/harness.html?state=complete&width=rail');
  const open = async () => {
    await page.locator('.lsai-open-settings').click();
    await page.getByRole('menuitem', { name: CHAT_OPTIONS_TEXT.instructions }).click();
  };
  const input = page.getByRole('textbox', { name: CHAT_OPTIONS_TEXT.instructions });
  await open();
  await input.fill('Answer in Ukrainian');
  await page.getByRole('button', { name: CHAT_OPTIONS_TEXT.apply }).click();
  await open();
  await expect(input).toHaveValue('Answer in Ukrainian');
  await input.fill('Discard this');
  await page.keyboard.press('Escape');
  await open();
  await expect(input).toHaveValue('Answer in Ukrainian');
  await input.fill('');
  await page.getByRole('button', { name: CHAT_OPTIONS_TEXT.apply }).click();
  await open();
  await expect(input).toHaveValue('');
});

test('a long dialog keeps its controls visible and its content inside a small panel', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 360 });
  await page.goto('/harness.html?theme=light&state=complete&jobs=full');
  await page.locator('.lsai-head-jobs').click();
  const dialog = page.getByRole('dialog', { name: 'Jobs' });
  await dialog.getByRole('button', { name: 'New job' }).click();
  const body = dialog.locator('.lsai-modal-body');
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  const create = dialog.getByRole('button', { name: 'Create job' });
  for (const width of [320, 420, 1000]) {
    await page.setViewportSize({ width, height: 360 });
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect(create).toBeInViewport({ ratio: 1 });
    const overflow = await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return { x: el.scrollWidth - el.clientWidth, y: el.scrollTop };
    });
    expect(overflow.x).toBe(0);
    expect(overflow.y).toBeGreaterThan(0);
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect(create).toBeInViewport({ ratio: 1 });
  }
  await create.focus();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(create).toBeFocused();

  await page.setViewportSize({ width: 320, height: 360 });
  await create.click();
  await expect(dialog.locator('.lsai-modal-notice .lsai-bad')).toBeInViewport({ ratio: 1 });
  await expect(create).toBeInViewport({ ratio: 1 });
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`dialog uses its natural height and respects motion preference (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 960, height: 800 });
    await page.goto('/harness.html?state=empty&theme=light');
    const gear = page.locator('.lsai-open-settings');
    await gear.click();
    await page.getByRole('menuitem', { name: CHAT_OPTIONS_TEXT.instructions }).click();
    const shell = page.locator('.lsai-modal-wrap');
    const layout = await shell.evaluate(async (el) => {
      await Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished));
      const dialog = el.querySelector<HTMLElement>('[role="dialog"]')!;
      const rect = dialog.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      const centered = Math.abs(rect.top + rect.bottom - bounds.top - bounds.bottom) < 2;
      const fits = rect.height < bounds.height / 2 && rect.width < bounds.width;
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { centered, fits, inert: el.inert, fading: el.isConnected && el.getAnimations().length > 0 };
    });
    expect(layout).toEqual({ centered: true, fits: true, inert: true, fading: reducedMotion === 'no-preference' });
    await expect(shell).toHaveCount(0);
    await expect(gear).toBeFocused();
  });
}

test('Engine controls show every runtime and close with Escape, the close button, or the backdrop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dialog = page.getByRole('dialog', { name: 'Engine status and controls' });

  await openEngineControls(page);
  await expect(dialog).toMatchAriaSnapshot(`
    - dialog "Engine status and controls":
      - strong: Engine
      - button "Close engine controls"
      - text: "Current chat engine: Orchestrator CLI. Pick any available model from the single Model menu; this panel only shows engine status and controls."
      - strong: Browser-local Hugging Face
      - text: Not loaded Install models in Logseq AI settings, then choose one from the Model menu.
      - strong: Ollama connection
      - text: "Connected 1 local model via Orchestrator: gemma4:12b."
      - strong: Orchestrator service
      - text: Connected Orchestrator fixture is available. Its Ollama and CLI models appear in the same Model menu.
      - button "Restart Orchestrator"
      - strong: Claude
      - text: Signed in · Pro
      - radiogroup "Which Claude the Orchestrator runs":
        - radio "Claude Desktop 2.1.347" [checked]
        - radio "Standalone CLI 2.1.317"
      - text: /desktop/claude
      - strong: Codex
      - text: Program missing
      - radiogroup "Which Codex the Orchestrator runs":
        - radio "ChatGPT extension Found, 26.5.1"
        - radio "Standalone CLI Not found" [checked]
      - text: "No standalone Codex CLI was found. To install it, run one of these in a terminal, then press Refresh status:"
      - code: npm install --global @openai/codex
      - button "Copy"
      - button "Refresh status"
  `);
  const group = dialog.getByRole('radiogroup', { name: 'Which Claude the Orchestrator runs' });
  const columns = () => group.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
  expect(await columns()).toBe(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // Opened from the gear menu in a narrow panel, so focus goes back to the gear.
  await expect(page.locator('.lsai-open-settings')).toBeFocused();

  await openEngineControls(page);
  await dialog.getByTitle('Close engine controls').click();
  await expect(dialog).toHaveCount(0);

  await openEngineControls(page);
  await dialog.locator('xpath=..').click({ position: { x: 4, y: 4 } });
  await expect(dialog).toHaveCount(0);
});

test('Engine controls stack three installations and select an editor extension', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=rail&extraSources=1');
  await openEngineControls(page);
  const group = page.getByRole('radiogroup', { name: 'Which Claude the Orchestrator runs' });
  await expect(group.getByRole('radio')).toHaveCount(3);
  expect(await group.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(1);
  const editor = group.getByRole('radio', { name: /VS Code Insiders extension 2.1.348/ });
  await editor.click();
  await expect(editor).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('dialog')).toContainText('/editor/claude');
});

test('Engine controls copy the Codex install command, switch Codex, and restart the Orchestrator', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await openEngineControls(page);
  const dialog = page.getByRole('dialog', { name: 'Engine status and controls' });
  await expect(dialog).toContainText('Program missing');

  const claude = dialog.getByRole('radiogroup', { name: 'Which Claude the Orchestrator runs' });
  await claude.getByRole('radio', { name: /Standalone/ }).click();
  await expect(dialog).toContainText('Signed out');
  await expect(dialog.locator('.lsai-dot[data-state="offline"]')).toHaveCount(2);
  await expect(dialog).toContainText('/bin/claude');
  await claude.getByRole('radio', { name: /Claude Desktop/ }).click();
  await expect(dialog).toContainText('Signed in · Pro');
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('npm install --global @openai/codex');
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeVisible();

  const extension = dialog.getByRole('radio', { name: /ChatGPT extension/ });
  await extension.click();
  await expect(extension).toHaveAttribute('aria-checked', 'true');
  await expect(dialog).toContainText('Signed in · Plus');
  await expect(dialog.locator('.lsai-dot[data-state="online"]')).toHaveCount(4);
  await expect(dialog).toContainText('Your choice: /Applications/Fixture.app/codex');
  await expect(dialog.getByRole('radio', { name: /Standalone CLI Not found/ })).toHaveAttribute(
    'title',
    'No standalone cli on this computer',
  );
  await expect(dialog.getByRole('button', { name: 'Copy' })).toHaveCount(0);

  const restart = dialog.getByRole('button', { name: 'Restart Orchestrator' });
  await restart.click();
  await expect(restart).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Refresh status' })).toBeDisabled();
  await expect(restart).toBeEnabled();
  await expect(dialog).toContainText('Orchestrator fixture is available.');
  await expect(dialog).toContainText('Restart Orchestrator finished.');
});

const SERVICE_BUTTONS = {
  missing: ['Start', 'Install'],
  session: ['Install', 'Restart', 'Stop'],
  stopped: ['Turn on', 'Uninstall'],
  disconnected: ['Connect', 'Reinstall', 'Uninstall'],
  running: ['Reinstall', 'Restart', 'Uninstall'],
} as const;

async function openWithService(page: Page, state: string): Promise<void> {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto(`/harness.html?state=empty&theme=dark&width=rail&service=${state}`);
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
}

for (const [state, buttons] of Object.entries(SERVICE_BUTTONS)) {
  test(`a ${state} Orchestrator shows Open Error logs only in settings`, async ({ page }) => {
    await openWithService(page, state);
    await openEngineControls(page);
    const dialog = page.getByRole('dialog', { name: 'Engine status and controls' });
    const inEngine = dialog.getByRole('region', { name: 'Orchestrator service' });
    await expect(inEngine.getByRole('button')).toHaveText([...buttons]);
    await expect(inEngine.locator('strong > .lsai-dot[data-state="online"]')).toHaveCount(
      state === 'running' || state === 'session' ? 1 : 0,
    );
    if (state === 'running') {
      await expect(inEngine.getByRole('button', { name: 'Reinstall' })).toHaveClass(/lsai-btn2/);
      await expect(dialog.locator('strong > .lsai-dot[data-state="online"]')).toHaveCount(3);
    }
    await expect(dialog.getByRole('button', { name: 'Restart Orchestrator' })).toHaveCount(0);
    const dialogBox = await dialog.boundingBox();
    for (const button of await inEngine.getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box?.height).toBeLessThan(40);
      expect((box?.x ?? Infinity) + (box?.width ?? 0)).toBeLessThanOrEqual(
        (dialogBox?.x ?? 0) + (dialogBox?.width ?? 0),
      );
    }

    await page.evaluate(() => window.__lsaiFixture?.openOrchestratorServiceCard());
    const settings = page.locator('[data-fixture="orchestrator-service-card"]');
    await expect(settings.getByRole('link', { name: 'How the Orchestrator starts' })).toHaveAttribute(
      'href',
      'https://github.com/Satoriq/logseq-agent-harness#how-the-orchestrator-starts',
    );
    await expect(settings.getByRole('button')).toHaveText([...buttons, 'Open Error logs']);
    await settings.getByRole('button', { name: 'Open Error logs' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-opened-logs', 'yes');
  });
}

test('on Linux Install shows that it is working, and only a failure brings the setup command', async ({ page }) => {
  await openWithService(page, 'missing&system=linux');
  await openEngineControls(page);
  const card = page.getByRole('region', { name: 'Orchestrator service' });
  await expect(card.getByRole('button')).toHaveText(['Start', 'Install']);
  await card.getByRole('button', { name: 'Install' }).click();
  await expect(card).toContainText('Installing…');
  await expect(card).toContainText('press OK');
  await expect(card.getByRole('button')).toHaveText(['Start', 'Install']);
  await page.evaluate(() =>
    window.__lsaiFixture?.finishService({
      error: 'Could not install the Orchestrator: this system did not start the setup program.',
      actions: ['install', 'command'],
    }),
  );
  await expect(card).toContainText('did not start the setup program');
  await card.getByRole('button', { name: 'Copy setup command' }).click();
  await expect(card).toContainText('paste this command and press Enter');
  await expect(card.locator('code')).toHaveText("bash '/plugin/scripts/install-linux.sh'");
  await card.getByRole('button', { name: 'Stop waiting' }).click();
  await expect(card.locator('code')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Install' })).toBeEnabled();
});

test('Install shows its progress, explains a failure, and turns into Reinstall when done', async ({ page }) => {
  await openWithService(page, 'missing');
  await openEngineControls(page);
  const card = page.getByRole('region', { name: 'Orchestrator service' });
  const install = card.getByRole('button', { name: 'Install' });
  await expect(card).toContainText('nothing is downloaded');

  await install.click();
  await expect(card).toContainText('Installing…');
  await expect(install).toBeDisabled();
  await page.evaluate(() => window.__lsaiFixture?.finishService({ error: 'Could not install the Orchestrator: no.' }));
  await expect(card).toContainText('Could not install the Orchestrator: no.');

  await install.click();
  await page.evaluate(() => window.__lsaiFixture?.finishService({ state: 'running', version: '1.2.3' }));
  await expect(card).toContainText('Running · 1.2.3');
  await expect(card.getByRole('button', { name: 'Reinstall' })).toBeEnabled();
  expect(await page.evaluate(() => window.__lsaiFixture?.serviceActions)).toEqual(['install', 'install']);
});

test('Orchestrator settings highlight an outdated version until the update finishes', async ({ page }) => {
  await openWithService(page, 'running');
  await page.evaluate(() => window.__lsaiFixture?.openOrchestratorServiceCard());
  const card = page.locator('[data-fixture="orchestrator-service-card"]');
  const background = () => card.evaluate((element) => getComputedStyle(element).backgroundColor);
  const normal = await background();
  await page.evaluate(() => window.__lsaiFixture?.finishService({ version: '0.1.0', isOutdated: true }));
  await expect(card).toContainText('Orchestrator is out of date · Running · 0.1.0 · Available version');
  expect(await background()).not.toBe(normal);
  await page.evaluate(() => window.__lsaiFixture?.finishService({ version: '1.2.3', isOutdated: false }));
  await expect(card).not.toContainText('out of date');
  expect(await background()).toBe(normal);
});

test('after a plugin update the card asks to reinstall the old Orchestrator', async ({ page }) => {
  await openWithService(page, 'running');
  await openEngineControls(page);
  const card = page.getByRole('region', { name: 'Orchestrator service' });
  await page.evaluate(() => window.__lsaiFixture?.finishService({ version: '0.1.0', isOutdated: true }));
  await expect(card).toContainText('On, but it needs an update · 0.1.0');
  await expect(card).toContainText('An older Orchestrator is still running');
  await card.getByRole('button', { name: 'Reinstall' }).click();
  await expect(card).toContainText('Reinstalling…');
  await page.evaluate(() => window.__lsaiFixture?.finishService({ version: '1.2.3', isOutdated: false }));
  await expect(card).toContainText('Running · 1.2.3');
});

test('an Orchestrator that works with another window says which graph has it and moves here on a click', async ({
  page,
}) => {
  await openWithService(page, 'running');
  await openEngineControls(page);
  const card = page.getByRole('region', { name: 'Orchestrator service' });
  await page.evaluate(() =>
    window.__lsaiFixture?.finishService({ state: 'elsewhere', version: '1.2.3', otherWindow: { graph: 'Demo' } }),
  );
  await expect(card).toContainText('On, but it works with the window that shows "Demo" · 1.2.3');
  await expect(card.getByRole('button')).toHaveText(['Use in this window']);
  await card.getByRole('button', { name: 'Use in this window' }).click();
  await expect(card).toContainText('Moving the Orchestrator…');
  await page.evaluate(() => window.__lsaiFixture?.finishService({ state: 'running' }));
  await expect(card).toContainText('Works with this window and the graph it shows');
  expect(await page.evaluate(() => window.__lsaiFixture?.serviceActions)).toEqual(['take']);
});

test('the graph of the Orchestrator is shown in Engine and on the settings page, and another open one can be chosen', async ({
  page,
}) => {
  await openWithService(page, 'running');
  await openEngineControls(page);
  const engine = page.getByRole('region', { name: 'Orchestrator service' });
  const demo = { id: 'demo', graph: 'Demo', isConnected: true, isHere: true };
  const notes = { id: 'notes', graph: 'Notes', isConnected: false, isHere: false };
  const show = (change: object) => page.evaluate((next) => window.__lsaiFixture?.finishService(next), change);
  await expect(engine.getByLabel('Graph of the Orchestrator')).toHaveCount(0);

  await show({ state: 'running', windows: [demo] });
  const choice = engine.getByLabel('Graph of the Orchestrator');
  await expect(choice.getByRole('option')).toHaveText(['Demo (this window)']);
  await expect(choice).toBeDisabled();
  await expect(engine).toContainText('To choose another graph, open it here');

  await show({ windows: [demo, notes] });
  await expect(choice).toHaveValue('demo');
  await choice.selectOption({ label: 'Notes (another window)' });
  await expect(engine).toContainText('Moving the Orchestrator…');
  expect(await page.evaluate(() => window.__lsaiFixture?.serviceActions)).toEqual(['window notes']);

  const moved = [
    { ...demo, isConnected: false },
    { ...notes, isConnected: true },
  ];
  await show({ state: 'elsewhere', running: null, otherWindow: { graph: 'Notes' }, windows: moved });
  await expect(choice).toHaveValue('notes');
  await page.evaluate(() => window.__lsaiFixture?.openOrchestratorServiceCard());
  await expect(
    page.locator('[data-fixture="orchestrator-service-card"]').getByLabel('Graph of the Orchestrator'),
  ).toHaveValue('notes');
});

test('Uninstall asks first in Engine', async ({ page }) => {
  await openWithService(page, 'running');
  await openEngineControls(page);
  const dialog = page.getByRole('region', { name: 'Orchestrator service' });
  const actions = (): Promise<unknown> => page.evaluate(() => window.__lsaiFixture?.serviceActions);

  page.once('dialog', (question) => void question.dismiss());
  await dialog.getByRole('button', { name: 'Uninstall', exact: true }).click();
  expect(await actions()).toEqual([]);
  page.once('dialog', (question) => void question.accept());
  await dialog.getByRole('button', { name: 'Uninstall', exact: true }).click();
  expect(await actions()).toEqual(['uninstall']);

  await page.evaluate(() => window.__lsaiFixture?.finishService({ state: 'missing' }));
  await expect(dialog.getByRole('button', { name: 'Install', exact: true })).toBeVisible();
});

test('on macOS a microphone of exact zeros stops dictation and explains the launcher', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&mic=blocked');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const mic = page.getByRole('button', { name: /^Dictate/u });
  const dialog = page.getByRole('dialog', { name: "macOS is blocking Logseq's microphone" });

  await mic.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('code')).toHaveText("bash '/plugin/orchestrator/scripts/make-logseq-launcher-macos.sh'");
  await expect(dialog).toHaveScreenshot('dark-microphone-blocked-dialog.png', { animations: 'disabled' });
  await dialog.getByRole('button', { name: 'Copy command' }).click();
  await expect(dialog).toContainText('Command copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "bash '/plugin/orchestrator/scripts/make-logseq-launcher-macos.sh'",
  );
  await dialog.getByRole('button', { name: 'Open the guide' }).click();
  expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls.at(-1))).toBe(
    'external https://github.com/Satoriq/logseq-agent-harness#voice-input',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // The recording stopped by itself; the notice stays under the draft and the mic is ready again.
  await expect(page.getByRole('status').filter({ hasText: 'Logseq + Mic' })).toBeVisible();
  await expect(mic).toBeEnabled();
});

test('with an Orchestrator, one click sets up Logseq + Mic and asks to reopen Logseq from the Dock', async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&mic=blocked&launcher=orchestrator');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dialog = page.getByRole('dialog', { name: "macOS is blocking Logseq's microphone" });

  await page.getByRole('button', { name: /^Dictate/u }).click();
  await expect(dialog.getByRole('button', { name: 'Set up Logseq + Mic' })).toBeVisible();
  await expect(dialog.locator('code')).toHaveCount(0);
  await expect(dialog).toHaveScreenshot('dark-microphone-blocked-orchestrator-dialog.png', { animations: 'disabled' });

  await dialog.getByRole('button', { name: 'Set up Logseq + Mic' }).click();
  await expect(dialog).toContainText('Now quit Logseq (⌘Q) and open it again from the Dock.');
  expect(await page.evaluate(() => window.__lsaiFixture?.launcherSetUps)).toEqual(['set up']);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(dialog).toHaveCount(0);
});

test('when the Orchestrator cannot set up Logseq + Mic, the dialog falls back to the Terminal command', async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&mic=blocked&launcher=failing');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dialog = page.getByRole('dialog', { name: "macOS is blocking Logseq's microphone" });

  await page.getByRole('button', { name: /^Dictate/u }).click();
  await dialog.getByRole('button', { name: 'Set up Logseq + Mic' }).click();
  await expect(dialog).toContainText(
    'The Orchestrator could not set it up: Logseq was not found at /Applications/Logseq.app.',
  );
  await expect(dialog.locator('code')).toHaveText("bash '/plugin/orchestrator/scripts/make-logseq-launcher-macos.sh'");
  await expect(dialog.getByRole('button', { name: 'Copy command' })).toBeVisible();
});

test('Global prompt has a top-level way back to the chat', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-side-toggle').click();
  await page.getByRole('button', { name: 'Global prompt' }).click();
  const instructions = page.locator('.lsai-instr');
  await expect(instructions).toBeVisible();
  const back = instructions.getByRole('button', { name: 'Back to chat' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(instructions).toBeHidden();
  await expect(page.locator('.lsai-area')).toBeVisible();
});

test('Markdown tables and common Mermaid diagrams render without a library, while source metadata stays horizontal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dispatch = (seq: number, type: string, data: Record<string, unknown>) =>
    page.evaluate(
      ([s, t, d]) => {
        type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
        (window as FixtureWindow).__lsaiFixture?.dispatch({
          seq: s,
          epoch: 'fixture-epoch',
          type: t,
          ts: 1_794_000_000_000 + Number(s),
          turnId: 'fixture-turn',
          data: d,
        });
      },
      [seq, type, data] as const,
    );

  await dispatch(1, 'rag.context', {
    sources: [
      { uuid: '11111111-1111-1111-1111-111111111111', label: 'Long source one' },
      { uuid: '22222222-2222-2222-2222-222222222222', label: 'Long source two' },
    ],
  });
  await dispatch(2, 'text.delta', {
    text: '### Circuit\n\n- Valve\n- Gripper\n\n```mermaid\nflowchart TD\n  A[Question] --> B{Relevant?}\n',
  });
  await expect(page.locator('.lsai-answer .lsai-h').last()).toHaveText('Circuit');
  await expect(page.locator('.lsai-answer li').last()).toHaveText('Gripper');
  await expect(page.locator('.lsai-mermaid-svg')).toHaveCount(0);
  await dispatch(3, 'text.delta', { text: '  B -->|Yes| C[Answer]\n```\n\n' });
  await expect(page.locator('.lsai-mermaid-svg')).toBeVisible();
  const firstDiagram = await page.locator('.lsai-mermaid-svg').elementHandle();
  await dispatch(4, 'text.delta', {
    text: '| Model | RAM |\n| :--- | ---: |\n| Qwen 0.6B | 8 GB |\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Check context\n  Bob-->>Alice: Ready\n```',
  });
  await expect(page.locator('.lsai-mermaid-svg')).toHaveCount(2);
  expect(await firstDiagram?.evaluate((node) => node.isConnected)).toBe(true);
  await dispatch(5, 'turn.end', { stopReason: 'end' });

  const table = page.locator('.lsai-table');
  await expect(table).toHaveCount(1);
  await expect(table).toContainText('Qwen 0.6B');
  await expect(table.locator('th').nth(1)).toHaveCSS('text-align', 'right');
  const diagrams = page.locator('.lsai-mermaid-svg');
  await expect(diagrams).toHaveCount(2);
  await expect(diagrams.nth(0)).toHaveAttribute('role', 'img');
  await expect(diagrams.nth(0)).toContainText('Question');
  await expect(diagrams.nth(0)).toContainText('Answer');
  await expect(diagrams.nth(1)).toHaveAttribute('aria-label', 'Mermaid sequence diagram');
  await expect(diagrams.nth(1)).toContainText('Alice');
  await expect(diagrams.nth(1)).toContainText('Ready');

  const metadata = page.locator('.lsai-reply-meta');
  const geometry = await metadata.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  expect(geometry.width).toBeGreaterThan(45);
  expect(geometry.height).toBeLessThanOrEqual(24);
  await expect(page.locator('.lsai-rag-sources-title')).toBeVisible();
});

test('a starting run has no empty activity divider or inactive chevron', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await expect(page.locator('.lsai-run-trace')).toBeHidden();
  await expect(page.locator('.lsai-run-head')).toBeDisabled();
});

for (const enabled of [false, true])
  test('the turn inspector respects its setting and keeps usage visible ' + enabled, async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`/harness.html?state=starting&theme=dark&width=rail${enabled ? '&inspector=1' : ''}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await page.evaluate(() => {
      type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
      (window as FixtureWindow).__lsaiFixture?.dispatch({
        seq: 1,
        epoch: 'fixture-epoch',
        type: 'turn.trace',
        ts: 1_794_000_000_500,
        turnId: 'fixture-turn',
        data: {
          trace: {
            version: 1,
            chatId: 'fixture-chat',
            turnId: 'fixture-turn',
            provider: 'ollama',
            model: 'qwen3-embedding:0.6b',
            locality: 'local',
            effort: 'auto',
            startedAt: 1_794_000_000_000,
            durationMs: 6_800,
            steps: [
              {
                id: 'retrieval',
                kind: 'retrieval',
                operation: 'retrieve_notes',
                status: 'ok',
                startedAt: 1_794_000_000_000,
                durationMs: 240,
                label: 'private note title',
              },
              {
                id: 'model:chat-1',
                kind: 'model',
                operation: 'chat',
                status: 'ok',
                startedAt: 1_794_000_000_300,
                durationMs: 6_200,
                ttftMs: 5_000,
                usage: { inputTokens: 1_200, outputTokens: 80, cacheReadTokens: 900 },
                counts: { contextTokens: 1_200, contextWindowTokens: 4_096 },
                prompt: 'private prompt text',
              },
            ],
          },
        },
      });
    });
    await expect(page.locator('.lsai-step-tokens')).toHaveText('Tokens: 1.2k/80, Cache: 900/–');
    const inspector = page.locator('.lsai-turn-inspector');
    if (!enabled) {
      await expect(inspector).toBeHidden();
      return;
    }
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText('Turn inspector');
    // Collapsed by default: only the summary shows until the header is opened.
    await expect(inspector).not.toContainText('Model response');
    await inspector.locator('.lsai-turn-inspector-head').click();
    await expect(inspector).toContainText('Model response');
    await expect(inspector).toContainText('first token 5s');
    await expect(inspector).toContainText('1,200 in');
    await expect(inspector).toContainText('Context 1,200 / 4,096 tokens (29%)');
    await expect(inspector.locator('.lsai-turn-context-meter')).toHaveAttribute('aria-valuenow', '1200');
    await expect(inspector).not.toContainText('private note title');
    await expect(inspector).not.toContainText('private prompt text');

    const contextButton = page.getByRole('button', { name: /Context: 1,200 of 4,096 tokens/ });
    await expect(contextButton).toContainText('Context 1.2k');
    await contextButton.click();
    const contextPopover = page.locator('.lsai-run-context-pop');
    await expect(contextPopover).toContainText('1,200 / 4,096 tokens');
    await expect(contextPopover.locator('[role="meter"]')).toHaveAttribute('aria-valuenow', '1200');
    await page.keyboard.press('Escape');
    await expect(contextPopover).toBeHidden();
  });

test('the gear of a reply sets what every reply shows', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?mounted&state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dispatch = (seq: number, type: string, data: unknown) =>
    page.evaluate(
      (event) => {
        type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
        (window as FixtureWindow).__lsaiFixture?.dispatch(event);
      },
      { seq, type, data, epoch: 'fixture-epoch', ts: 1_794_000_000_000 + seq * 100, turnId: 'fixture-turn' },
    );
  const gear = page.locator('.lsai-run-settings');
  const setting = (name: string) => page.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) });
  const thinking = page.locator('.lsai-thought');
  const trace = page.locator('.lsai-run-trace');

  await gear.click();
  const autoFold = setting('Fold when the answer finishes');
  await expect(autoFold).toHaveAttribute('aria-checked', 'true');
  await autoFold.click();
  await expect(autoFold).toHaveAttribute('aria-checked', 'false');
  await expect(setting('Thinking')).toHaveAttribute('aria-checked', 'true');
  await setting('Thinking').click();
  await dispatch(1, 'thinking.delta', { text: '**Reading the page*' });
  await expect(thinking).toBeHidden();
  await expect(trace, 'hidden thinking leaves no empty area').toBeHidden();

  // The menu is still open, and what was thought meanwhile is not lost.
  await setting('Thinking').click();
  await expect(thinking).toBeVisible();
  await expect(thinking).toContainText('Reading the page');

  await dispatch(2, 'thinking.delta', { text: '* 2 * 3' });
  await expect(thinking).toHaveText('Reading the page 2 * 3');

  await dispatch(2, 'tool.start', { callId: 'a', name: 'read_page', label: 'reading page "Plan"' });
  const action = page.locator('.lsai-step').first();
  await expect(action).toBeVisible();
  await setting('Actions').click();
  await expect(action).toBeHidden();
  await expect(thinking).toBeVisible();
  await expect(page.locator('.lsai-run-summary')).not.toContainText('Plan');
  await dispatch(3, 'tool.end', { callId: 'a', ok: true });
  await dispatch(4, 'text.delta', { text: 'Done.' });
  await dispatch(5, 'turn.end', { stopReason: 'end', usage: { inputTokens: 1200, outputTokens: 80 } });
  const tokens = page.locator('.lsai-step-tokens');
  const steps = page.locator('.lsai-steps-body');
  await expect(tokens).toBeVisible();
  await setting('Token counts').click();
  await expect(tokens, 'a finished reply follows too').toBeHidden();

  await setting('Fold details in docked chat').click();
  await expect(trace).toBeHidden();
  await setting('Fold details in docked chat').click();
  await expect(trace).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(gear).toBeFocused();
  await expect(steps).toBeAttached();
  await page.locator('.lsai-steps-head').click();
  await expect(action).toBeHidden();
  await gear.click();
  await setting('Actions').click();
  await expect(action).toBeVisible();
});

test('empty thinking markers do not create a blank reasoning card', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=working&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await expect(page.locator('.lsai-thought')).toHaveCount(0);
});

test('the current action group opens, then folds when work moves on', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dispatch = (seq: number, type: string, data: Record<string, unknown>) =>
    page.evaluate(
      ([s, t, d]) => {
        type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
        (window as FixtureWindow).__lsaiFixture?.dispatch({
          seq: s,
          epoch: 'fixture-epoch',
          type: t,
          ts: 1_794_000_000_000 + Number(s),
          turnId: 'fixture-turn',
          data: d,
        });
      },
      [seq, type, data] as const,
    );
  const steps = page.locator('.lsai-steps');
  const rows = steps.locator('.lsai-step');

  await dispatch(1, 'tool.start', { callId: 'search', name: 'searching', label: 'searching pages "sprint"' });
  await expect(steps).toHaveClass(/lsai-steps-expanded/);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('.lsai-step-icon')).toHaveCount(1);
  await dispatch(2, 'tool.end', { callId: 'search', ok: true });
  await expect(rows.first()).toBeVisible();

  await dispatch(3, 'thinking.delta', { text: 'I found the relevant pages.' });
  // What was thought stays in sight while the run goes on, after the one step before it.
  await expect(steps.locator('.lsai-thought')).toHaveText('I found the relevant pages.');
  await expect(rows.first()).toBeVisible();
  await expect(steps.locator('.lsai-steps-head')).toHaveText('1 action');

  await dispatch(4, 'tool.start', { callId: 'read', name: 'reading', label: 'proposing a plan' });
  await expect(steps).toHaveClass(/lsai-steps-expanded/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toBeVisible();
  await expect(rows.nth(1)).toBeVisible();

  await dispatch(5, 'text.delta', { text: 'Here is the summary.' });
  const answer = page.locator('.lsai-answer').last();
  await expect(answer).toBeVisible();
  await expect(answer).toContainText('Here is the summary.');
  await expect(page.locator('.lsai-run .lsai-body')).toHaveCount(0);
  await dispatch(6, 'turn.end', { stopReason: 'end' });
  await expect(steps).toHaveClass(/lsai-collapsed/);
  await expect(rows.nth(0)).toBeHidden();
  await expect(rows.nth(1)).toBeHidden();
  await page.locator('.lsai-run-head').click();
  await steps.locator('.lsai-steps-head').click();
  await expect(steps).toHaveClass(/lsai-steps-expanded/);
  await expect(rows.nth(0)).toBeVisible();
  await expect(rows.nth(1)).toBeVisible();
  for (const row of await rows.all()) {
    const iconBox = (await row.locator('.lsai-step-icon').boundingBox())!;
    const verb = row.locator('.lsai-step-verb');
    await verb.evaluate((el) => {
      el.style.fontFamily = 'monospace';
    });
    expect(await verb.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const verbBox = (await verb.boundingBox())!;
    expect(Math.abs(iconBox.y + iconBox.height / 2 - verbBox.y - verbBox.height / 2)).toBeLessThan(1);
  }
});

test('retrieved sources start folded and can be opened', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dispatch = (seq: number, type: string, data: Record<string, unknown>) =>
    page.evaluate(
      ([s, t, d]) => {
        type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
        (window as FixtureWindow).__lsaiFixture?.dispatch({
          seq: s,
          epoch: 'fixture-epoch',
          type: t,
          ts: 1_794_000_000_000 + Number(s),
          turnId: 'fixture-turn',
          data: d,
        });
      },
      [seq, type, data] as const,
    );

  await dispatch(1, 'rag.context', {
    sources: [
      { uuid: '11111111-1111-1111-1111-111111111111', label: 'Project roadmap' },
      { uuid: '22222222-2222-2222-2222-222222222222', label: 'Design review' },
    ],
  });
  await dispatch(2, 'text.delta', { text: 'Here is the summary.' });
  await dispatch(3, 'turn.end', { stopReason: 'end' });

  const sources = page.locator('.lsai-rag-sources');
  const title = sources.locator('.lsai-rag-sources-title');
  const chips = sources.locator('.lsai-rag-source');
  await expect(title).toHaveAttribute('aria-expanded', 'false');
  await expect(chips).toHaveCount(2);
  await expect(chips.first()).toBeHidden();

  await title.click();
  await expect(title).toHaveAttribute('aria-expanded', 'true');
  await expect(chips.nth(0)).toBeVisible();
  await expect(chips.nth(1)).toBeVisible();
});

test('streamed formulas render as MathML and preserve literal examples', async ({ page }) => {
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  let seq = 0;
  const send = async (type: string, data: Record<string, unknown>) => {
    seq += 1;
    await page.evaluate(
      (event) => window.__lsaiFixture!.dispatch(event as Parameters<typeof window.__lsaiFixture.dispatch>[0]),
      { seq, epoch: 'fixture-epoch', type, ts: 1_794_000_000_000 + seq, turnId: 'fixture-turn', data },
    );
  };
  const answer = page.locator('.lsai-answer').last();
  const delta = (text: string) => send('text.delta', { text });
  await delta('Force\n\\[\nF=P\\times A\n\\]\nExercise\n\\[\nF=600000\\times\\frac{\\pi(0.032)^2}{4}');
  await expect(answer.locator('math')).toHaveText('F=P×A');
  await delta('\n\\approx483\\ N\n\\]\n\n');
  await expect(answer.locator('math[display="block"]')).toHaveCount(2);
  await expect(answer.locator('mfrac msup')).toHaveText(')2');
  await expect(answer.locator('math').last()).toContainText('≈483N');
  await delta('Inline \\(x_1\\) and $\\sqrt{y}$, prices $5 and $10.\n\n$$a^2$$\n\n');
  await delta('`$x$` and $\\unknown{x}$\n\n```text\n$$x$$\n```');
  await expect(answer.locator('msub')).toHaveText('x1');
  await expect(answer.locator('msqrt')).toHaveText('y');
  await send('turn.end', { stopReason: 'end' });
  await expect(answer.locator('math')).toHaveCount(5);
  await expect(answer.locator('code')).toHaveText(['$x$', '$$x$$']);
  await expect(answer).toContainText('prices $5 and $10');
  await expect(answer).toContainText('$\\unknown{x}$');
});

test('web searches show early and late query labels together', async ({ page }) => {
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  let seq = 0;
  const send = async (type: string, data: Record<string, unknown>) => {
    seq += 1;
    await page.evaluate(
      (event) => window.__lsaiFixture!.dispatch(event as Parameters<typeof window.__lsaiFixture.dispatch>[0]),
      { seq, epoch: 'fixture-epoch', type, ts: 1_794_000_000_000 + seq, turnId: 'fixture-turn', data },
    );
  };
  await send('tool.start', { name: 'web_search', callId: 'a', label: 'searching the web: "valve diagram"' });
  await send('tool.end', { callId: 'a', ok: true });
  await send('tool.start', { name: 'web_search', callId: 'b', label: 'searching the web' });
  await send('tool.end', { callId: 'b', ok: true, label: 'searching the web: "gripper force"' });
  const queries = 'the web: "valve diagram", "gripper force"';
  await expect(page.locator('.lsai-step-text').first()).toHaveText(queries);
  for (const callId of ['one', 'two', 'three']) {
    const label = `Fetch example.org/${callId}`;
    await send('tool.start', { name: 'WebFetch', callId, label });
    if (callId === 'one') await expect(page.locator('.lsai-step-text').last()).toHaveText('example.org/one');
    await send('tool.end', { callId, ok: callId !== 'three' });
  }
  const rows = page.locator('.lsai-step:not([hidden])');
  await expect(rows.locator('.lsai-step-text')).toHaveText([
    queries,
    'example.org/one, example.org/two',
    'example.org/three: failed',
  ]);
  await expect(rows.nth(1)).toHaveAttribute('title', /example.org\/one/);
});

test('streamed progress stays inside activity and the answer appears once', async ({ page }) => {
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  let seq = 0;
  const send = async (type: string, data: Record<string, unknown>) => {
    seq += 1;
    await page.evaluate(
      (event) => window.__lsaiFixture!.dispatch(event as Parameters<typeof window.__lsaiFixture.dispatch>[0]),
      { seq, epoch: 'fixture-epoch', type, ts: 1_794_000_000_000 + seq, turnId: 'fixture-turn', data },
    );
  };
  const preview = page.locator('.lsai-run .lsai-run-preview');
  const answer = page.locator('.lsai-answer').last();
  await send('text.preview', { text: 'Checking ' });
  await send('text.preview', { text: 'the plan.' });
  await expect(preview).toHaveText('Checking the plan.');
  await expect(answer).toBeHidden();
  await page.locator('.lsai-run-head').click();
  await expect(preview).toBeHidden();
  await page.locator('.lsai-run-head').click();
  await send('text.preview', { text: '' });
  await send('thinking.delta', { text: 'Checking the plan.' });
  await send('tool.start', { name: 'read_page', callId: '1', label: 'reading page "Plan"' });
  await send('tool.end', { callId: '1', ok: true });
  await expect(page.locator('.lsai-run .lsai-thought')).toHaveText('Checking the plan.');
  await send('text.preview', { text: '**Done.' });
  await send('text.preview', { text: '**' });
  await expect(preview.locator('strong')).toHaveText('Done.');
  await send('text.preview', { text: '' });
  await send('text.delta', { text: '**Done.**' });
  await expect(answer.locator('strong')).toHaveText('Done.');
  await send('turn.end', { stopReason: 'end' });
  await expect(preview).toBeEmpty();
  await expect(answer.locator('.lsai-body')).toHaveText('Done.');
});

test('long activity rows expand without obscuring privacy notices or repeating the status', async ({ page }) => {
  await page.setViewportSize({ width: 630, height: 820 });
  await page.goto('/harness.html?state=starting&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  let seq = 0;
  const dispatch = async (type: string, data: Record<string, unknown>) => {
    seq += 1;
    await page.evaluate(
      (event) => window.__lsaiFixture!.dispatch(event as Parameters<typeof window.__lsaiFixture.dispatch>[0]),
      { seq, epoch: 'fixture-epoch', type, ts: 1_794_000_000_000 + seq * 100, turnId: 'fixture-turn', data },
    );
  };
  const pages = Array.from({ length: 8 }, (_, i) => `"Workshop practice and electrical systems, week ${i + 1}"`);
  await dispatch('thinking.delta', { text: 'I’ll check the workshop notes and the training plan.\n\n' });
  await dispatch('tool.start', { callId: 'a', name: 'search_pages', label: 'searching pages "training plan"' });
  await dispatch('tool.end', { callId: 'a', ok: true });
  await dispatch('tool.start', { callId: 'b', name: 'get_pages', label: `reading pages ${pages.join(', ')}` });
  await dispatch('status', { text: 'Working' });
  await expect(page.locator('.lsai-run-summary')).toHaveText(/^\d+s$/);
  await expect(page.locator('.lsai-run-count')).toBeHidden();
  await page.locator('.lsai-step-group-head').click();
  const toggle = page.locator('.lsai-step-toggle').last();
  const detail = page.locator('.lsai-step-text').last();
  await expect(toggle).toBeVisible();
  if (process.env.LSAI_CARD_SHOT) await page.locator('.lsai-run').screenshot({ path: process.env.LSAI_CARD_SHOT });
  await toggle.click();
  await expect(detail).toHaveAttribute('data-expanded', '');
  await toggle.click();
  await dispatch('tool.end', { callId: 'b', ok: true, hiddenCount: 1 });
  await expect(toggle).toBeHidden();
  await expect(detail).toContainText('hidden by your privacy settings');
  expect(await detail.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
});

test('thoughts stand between the steps, which fold to one line each', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?mounted&state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  let seq = 0;
  const dispatch = async (type: string, data: Record<string, unknown>) => {
    seq += 1;
    await page.evaluate(
      (event) => window.__lsaiFixture!.dispatch(event as Parameters<typeof window.__lsaiFixture.dispatch>[0]),
      { seq, epoch: 'fixture-epoch', type, ts: 1_794_000_000_000 + seq * 100, turnId: 'fixture-turn', data },
    );
  };
  const step = async (callId: string, name: string, label: string) => {
    await dispatch('tool.start', { callId, name, label });
    await dispatch('tool.end', { callId, ok: true });
  };
  const body = page.locator('.lsai-steps-body');
  const lines = page.locator('.lsai-step-group-head');
  const rows = page.locator('.lsai-step');

  await dispatch('thinking.delta', { text: 'I will look for the plan first.' });
  const thought = body.locator('.lsai-thought').first();
  await expect(thought).toBeVisible();
  const height = await thought.evaluate((el) => el.clientHeight);
  await dispatch('thinking.delta', { text: '\n\n' });
  expect(await thought.evaluate((el) => el.clientHeight)).toBe(height);
  await dispatch('thinking.delta', { text: 'Then the notes.\n\n' });
  expect(await thought.textContent()).toBe('I will look for the plan first.\n\nThen the notes.');
  await step('a', 'search_pages', 'searching pages "plan"');
  const firstIcon = rows.first().locator('.lsai-step-icon');
  const soloX = (await firstIcon.boundingBox())!.x;
  expect(soloX).toBeGreaterThan((await body.boundingBox())!.x);
  await step('b', 'read_page', 'reading page "Plan"');
  await expect(rows.nth(1), 'the steps of now are open').toBeVisible();
  expect((await firstIcon.boundingBox())!.x).toBe(soloX);
  expect((await rows.nth(1).locator('.lsai-step-icon').boundingBox())!.x).toBe(soloX);
  await dispatch('thinking.delta', { text: 'The plan names two projects, ' });
  await dispatch('thinking.delta', { text: 'so I read both.' });
  await expect(rows.first()).toBeHidden();
  await expect(lines.first()).toHaveText('Search, Read');
  await dispatch('tool.start', { callId: 'c', name: 'WebFetch', label: 'Fetch example.org/page' });
  const fetchIcon = rows.nth(2).locator('.lsai-step-icon');
  expect((await fetchIcon.boundingBox())!.x).toBe(soloX);
  await dispatch('tool.end', { callId: 'c', ok: true });
  await step('d', 'list_tasks', 'listing todo tasks');
  await dispatch('text.delta', { text: 'Here is the answer.' });
  await expect(body.locator('.lsai-thought, .lsai-step-group:not([hidden])')).toHaveText([
    'I will look for the plan first. Then the notes.',
    /^Search, Read · 2 actions/,
    'The plan names two projects, so I read both.',
    /^Fetch, List · 2 actions/,
  ]);
  await lines.first().click();
  await expect(rows.first()).toBeVisible();
  await expect(rows.nth(2)).toBeHidden();
  if (process.env.LSAI_SHOT) await page.screenshot({ path: process.env.LSAI_SHOT });

  // The answer is there: one line stays, and it opens to the same list.
  await dispatch('turn.end', { stopReason: 'end', elapsedMs: 8000 });
  await expect(body).toBeHidden();
  const activity = page.locator('.lsai-steps-head');
  await page.locator('.lsai-run-head').click();
  await expect(activity).toHaveText('Activity · 8s · 4 actions');
  await activity.click();
  await expect(page.locator('.lsai-thought').last()).toBeVisible();

  await page.locator('.lsai-run-settings').click();
  await page.getByRole('menuitemcheckbox', { name: /^Thinking/ }).click();
  await expect(page.locator('.lsai-thought').last(), 'without thoughts the steps are one list').toBeHidden();
  await expect(lines.first()).toBeHidden();
  await expect(rows.nth(3)).toBeVisible();
});

test('a long thought expands from a three-line preview, and a long draft grows before it scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=working&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.evaluate(() => {
    const event = { epoch: 'fixture-epoch', turnId: 'fixture-turn', ts: 1_794_000_000_000, seq: 20 };
    window.__lsaiFixture!.dispatch({
      ...event,
      type: 'thinking.delta',
      data: { text: 'A long thought.\n'.repeat(400) },
    });
  });
  const thought = page.locator('.lsai-thought');
  await expect(thought).toBeVisible();
  const box = await thought.evaluate((el) => ({
    height: el.clientHeight,
    chars: el.textContent!.length,
    toEnd: el.scrollHeight - el.scrollTop - el.clientHeight,
  }));
  expect(box.height).toBeCloseTo(59, 0);
  expect(box.chars).toBe('A long thought.\n'.repeat(400).trimEnd().length);
  expect(box.toEnd).toBeGreaterThan(0);
  const more = page.locator('.lsai-thought-toggle');
  await expect(more).toHaveText('Show more');
  await more.click();
  await expect(more).toHaveText('Show less');
  expect(await thought.evaluate((el) => el.clientHeight)).toBeGreaterThan(box.height);
  await more.click();
  await expect(more).toHaveText('Show more');

  const input = page.locator('.lsai-input');
  await input.fill(Array.from({ length: 12 }, (_, index) => `Draft line ${index + 1}`).join('\n'));
  const draft = await input.evaluate((el) => {
    const textarea = el as HTMLTextAreaElement;
    return {
      clientHeight: textarea.clientHeight,
      scrollHeight: textarea.scrollHeight,
      overflowY: getComputedStyle(textarea).overflowY,
    };
  });
  expect(draft.overflowY).toBe('auto');
  expect(draft.scrollHeight).toBeGreaterThan(draft.clientHeight);
  expect(draft.clientHeight).toBeLessThanOrEqual(136);
});

for (const { state, status, color } of [
  { state: 'working', status: 'working', color: 'rgb(160, 158, 150)' },
  { state: 'review', status: 'waiting', color: 'rgb(189, 150, 125)' },
  { state: 'banned', status: 'banned', color: 'rgb(182, 123, 122)' },
  { state: 'error', status: 'failed', color: 'rgb(182, 123, 122)' },
]) {
  test(`a tab shows the status "${status}" before its name`, async ({ page }) => {
    await page.goto(`/harness.html?state=${state}&theme=dark&width=rail`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    const dot = page.locator('.lsai-tab-status');
    await expect(dot).toHaveAttribute('data-status', status);
    await expect(dot).toHaveCSS('background-color', color);
    await expect(dot).toHaveCSS('animation-name', 'none');
  });
}

const TURN_EVENT = { seq: 1, epoch: 'fixture-epoch', ts: Date.now(), turnId: 'next-turn' };
const TURN_START = { ...TURN_EVENT, type: 'turn.start', data: { provider: 'claude', model: 'opus' } };
const TURN_END = { ...TURN_EVENT, type: 'turn.end', data: { stopReason: 'end' } };

test('a reply that ends in another tab turns green until you open its chat', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 740 });
  await page.goto('/harness.html?state=complete&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dot = page.locator('.lsai-tab .lsai-tab-status');
  await expect(dot).toHaveCount(0);
  await page.evaluate((event) => window.__lsaiFixture!.dispatch(event), TURN_START);
  await expect(dot).toHaveAttribute('data-status', 'working');
  for (let count = 0; count < 5; count++) await page.locator('.lsai-head-new').click();
  const left = page.getByRole('button', { name: 'Scroll tabs left' });
  await expect(left).toBeVisible();
  await expect(left.locator('.lsai-tab-edge')).toHaveCount(0);

  await page.evaluate((event) => window.__lsaiFixture!.dispatch(event), TURN_END);
  await expect(dot).toHaveAttribute('data-status', 'finished');
  const edge = left.locator('.lsai-tab-edge');
  await expect(edge).toHaveAttribute('data-status', 'finished');
  await expect(edge).toHaveCSS('animation-name', 'none');
  await page.locator('.lsai-tab-strip').screenshot({ path: test.info().outputPath('edge.png') });

  await page.getByRole('tablist').evaluate((row) => (row.scrollLeft = 0));
  await expect(page.locator('.lsai-tab-edge')).toHaveCount(0);
  await page.locator('.lsai-tab').first().click();
  await expect(dot).toHaveCount(0);
});

test('the close button of a tab appears over its name on hover', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await expect(page.locator('.lsai-tab-status')).toHaveCount(0);
  const close = page.locator('.lsai-tab-close');
  await expect(close).toHaveCSS('opacity', '0');
  await page.locator('.lsai-tab').hover();
  await expect(close).toHaveCSS('opacity', '1');
});

test('a cropped tab reveals its full title on hover', async ({ page }) => {
  await page.setViewportSize({ width: 150, height: 800 });
  await page.goto('/harness.html?state=complete&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const tab = page.locator('.lsai-tab').first();
  await expect.poll(() => tab.locator('.lsai-tab-label').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await tab.hover();
  await expect(page.locator('.lsai-tab-hover')).toHaveText('Review current page');
  await expect(tab).toHaveAttribute('aria-label', 'Review current page');
  await page.locator('.lsai-head').hover();
  await expect(page.locator('.lsai-tab-hover')).toBeHidden();
});

test('composer focus is quiet and its changing status row never changes height', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const composer = page.locator('.lsai-composer');
  const under = page.locator('.lsai-under');
  const before = await composer.evaluate((el) => el.getBoundingClientRect().toJSON());
  await page.locator('.lsai-composer .lsai-input').focus();
  const after = await composer.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      top: rect.top,
      height: rect.height,
      transitionDuration: style.transitionDuration,
      boxShadow: style.boxShadow,
    };
  });
  expect(after.top).toBeCloseTo(before.y, 5);
  expect(after.height).toBeCloseTo(before.height, 5);
  expect(after.transitionDuration).toBe('0s');
  expect(after.boxShadow).not.toContain('0px 0px 0px 1px');
  const row = await under.evaluate((el) => ({
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
    overflowX: getComputedStyle(el).overflowX,
  }));
  expect(row.overflowX).toBe('auto');
  expect(row.scrollHeight).toBeLessThanOrEqual(row.clientHeight + 1);
});

test('weekly usage dismissal follows the last close in this chat across reloads', async ({ page }) => {
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  const ready = () => expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await ready();
  const usage = (seq: number, used: number) =>
    page.evaluate(
      (event) => window.__lsaiFixture!.dispatch(event as Parameters<typeof window.__lsaiFixture.dispatch>[0]),
      {
        seq,
        epoch: 'fixture-epoch',
        type: 'plan.usage',
        ts: 1_794_000_000_000 + seq,
        turnId: 'fixture-turn',
        data: { window: 'seven_day', status: 'allowed_warning', used, resetsAt: 2_000_000_000 },
      },
    );
  const close = page.locator('.lsai-banner-close');
  await usage(1, 0.86);
  await close.click({ timeout: 3000 });
  await page.reload();
  await ready();
  await usage(2, 0.9);
  await expect(close).toBeHidden();
  await usage(3, 0.91);
  await close.click({ timeout: 3000 });
  await usage(4, 0.95);
  await close.click({ timeout: 3000 });
  await usage(5, 0.96);
  await expect(close).toBeHidden();
});

test('Reject sends the decision without a note field', async ({ page }) => {
  await page.goto('/harness.html?state=review');
  const card = page.locator('.lsai-card');
  await expect(card.getByRole('button', { name: 'Reject' })).toBeVisible();
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await card.getByRole('button', { name: 'Reject' }).click();
  const decisions = await page.evaluate(() => window.__lsaiFixture!.decisions);
  expect(decisions).toMatchObject([{ id: 'fixture-approval', decision: 'reject' }]);
  expect(decisions[0]?.note).toBeUndefined();
});

test('link additions offer both one-answer and chat-wide approval', async ({ page }) => {
  await page.goto('/harness.html?state=review&linkBlocks=1');
  const card = page.locator('.lsai-card');
  await expect(card.getByText('Apply all')).toBeVisible();
  await card.getByRole('button', { name: 'Always allow links in this chat' }).click();
  expect(await page.evaluate(() => window.__lsaiFixture!.decisions)).toMatchObject([
    { id: 'fixture-approval', decision: 'apply-chat' },
  ]);
});

test('pending changes stay on their original card without a bell or review dock', async ({ page }) => {
  await page.goto('/harness.html?state=review&theme=dark&width=rail');
  const card = page.locator('.lsai-card:visible');
  const mirrors = page.locator('.lsai-review-bell, .lsai-review-dock, .lsai-review-tray');
  await expect(card).toHaveCount(1);
  await expect(mirrors).toHaveCount(0);
  await page.locator('.lsai-head-new').click();
  await expect(page.locator('.lsai-tab')).toHaveCount(2);
  await expect(mirrors).toHaveCount(0);
  await page.locator('.lsai-tab').first().click();
  await expect(card.getByRole('button', { name: 'Apply', exact: true })).toBeVisible();
  await expect(mirrors).toHaveCount(0);
});

test('a slow local model says what it is doing, how long it has taken, and what it thinks', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dispatch = (seq: number, type: string, data: Record<string, unknown>) =>
    page.evaluate(
      ([s, t, d]) => {
        type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
        (window as FixtureWindow).__lsaiFixture?.dispatch({
          seq: s,
          epoch: 'fixture-epoch',
          type: t,
          ts: 1_794_000_000_000 + Number(s),
          turnId: 'fixture-turn',
          data: d,
        });
      },
      [seq, type, data] as const,
    );
  const summary = page.locator('.lsai-run-summary').first();
  await dispatch(40, 'status', { text: 'Loading gemma4:12b into memory' });
  await expect(summary).toHaveText(/^Loading gemma4:12b into memory · \d+s$/);
  await expect(summary).not.toHaveText(/· 1s$/, { timeout: 4000 });

  await dispatch(41, 'thinking.delta', { text: 'The user asks for a summary. ' });
  await dispatch(42, 'thinking.delta', { text: 'I will read the page first.' });
  const said = page.locator('.lsai-thought');
  await expect(said).toHaveCount(1);
  await expect(said).toHaveText('The user asks for a summary. I will read the page first.');
  // Text from a model is shown as text, never as markup.
  await dispatch(43, 'thinking.delta', { text: ' <img src=x onerror="document.title=1">' });
  await expect(said).toContainText('<img src=x');
  await expect(page.locator('.lsai-thought img')).toHaveCount(0);
});

test('in a chat longer than the window, a running reply keeps its full height', async ({ page }) => {
  // The log is a flex column: anything in it that hides overflow could be squeezed to a line.
  await page.setViewportSize({ width: 800, height: 400 });
  await page.goto('/harness.html?state=starting&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.evaluate(() => {
    const log = document.querySelector('.lsai-log') as HTMLElement;
    for (let i = 0; i < 30; i += 1) {
      log.prepend(Object.assign(document.createElement('div'), { className: 'lsai-msg', textContent: `earlier ${i}` }));
    }
  });
  const run = page.locator('.lsai-run').first();
  await expect(run.locator('.lsai-run-summary')).toHaveText(/^Still working · \d+s$/);
  const [box, head] = await run.evaluate((el) => [
    el.getBoundingClientRect().height,
    (el.querySelector('.lsai-run-head') as HTMLElement).getBoundingClientRect().height,
  ]);
  expect(box).toBeGreaterThanOrEqual(head);
});

test('saved reviews start folded and stay open when inspected immediately', async ({ page }) => {
  await page.clock.install();
  for (const history of ['single', 'group']) {
    await page.goto(`/harness.html?state=complete&reviewHistory=${history}&keepOpen&theme=light&width=wide`);
    const group = page.locator(at(APPROVAL_CLASS.group));
    const review = group.locator(at(APPROVAL_CLASS.card)).first();
    await expect(group).toBeVisible();
    // A retrying visibility assertion would also pass after the unwanted one-second flash.
    if (history === 'group') {
      expect(await group.locator(at(APPROVAL_CLASS.groupBody)).isVisible()).toBe(false);
      await group.locator(at(APPROVAL_CLASS.groupHead)).click();
    }
    await expect(review).toBeVisible();
    expect(await review.locator(at(APPROVAL_CLASS.body)).isVisible()).toBe(false);
    await review.locator(at(APPROVAL_CLASS.head)).click();
    await page.clock.fastForward(1_100);
    await expect(review.locator(at(APPROVAL_CLASS.status))).toBeVisible();
    await expect(review.locator(at(APPROVAL_CLASS.status))).toHaveText('1 accepted, 1 denied');
  }
});

test('a banned-words card sends only the blocks you accepted, and ⌘↩ never accepts one', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 420, height: 900 });
  await page.goto('/harness.html?state=banned&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const card = page.locator('.lsai-card').first();
  await expect(card.locator('.lsai-ban-item')).toHaveCount(2);
  await expect(card.locator('.lsai-ban-matches')).toHaveText([
    'Matches the banned word “bank”',
    'Matches the banned words “/passport/”, “Kyiv”',
  ]);
  // ⌘↩ answers the oldest Apply button; a banned-words card has none.
  await expect(card.locator('.lsai-apply')).toHaveCount(0);
  const send = card.getByRole('button', { name: 'Send', exact: true });
  await expect(send).toBeDisabled();
  await card.locator('.lsai-ban-item').nth(0).getByRole('button', { name: 'Deny' }).click();
  await expect(send).toBeDisabled();
  await card.locator('.lsai-ban-item').nth(1).getByRole('button', { name: 'Accept' }).click();
  await expect(send).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('banned-card.png') });
  await send.click();
  const decisions = await page.evaluate(() => window.__lsaiFixture?.decisions);
  expect(decisions).toEqual([{ id: 'fixture-banned', decision: 'apply', accepted: ['1'] }]);

  await page.evaluate(() => {
    window.__lsaiFixture!.dispatch({
      seq: 1,
      epoch: 'fixture-epoch',
      ts: Date.now(),
      turnId: 'fixture-turn',
      type: 'approval.resolved',
      data: { id: 'fixture-banned', outcome: 'applied', detail: '1 accepted, 1 denied' },
    });
  });
  await expect(card.locator(at(APPROVAL_CLASS.status))).toBeVisible();
  await page.clock.fastForward(1_100);
  await expect(card.locator(at(APPROVAL_CLASS.body))).toBeHidden();
});

test('Abort question on a banned-words card stops the question', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 900 });
  await page.goto('/harness.html?state=banned&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.getByRole('button', { name: 'Abort question' }).click();
  const decisions = await page.evaluate(() => window.__lsaiFixture?.decisions);
  expect(decisions).toEqual([{ id: 'fixture-banned', decision: 'abort' }]);
});

async function openSettingsFixture(page: Page): Promise<void> {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
}

test('API keys card saves a key on Enter and explains each failure', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="api-key-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('saved'));
  await expect(card).toMatchAriaSnapshot(`
    - text: Anthropic Saved
    - textbox "Anthropic API key":
      - /placeholder: Paste a new key to replace it
    - button "Save"
    - button "Remove"
    - button "Get a key"
    - text: OpenAI Not set
    - textbox "OpenAI API key":
      - /placeholder: Paste a key
    - button "Save"
    - button "Get a key"
  `);
  const openAiKey = card.getByRole('textbox', { name: 'OpenAI API key' });
  await openAiKey.fill('  sk-test  ');
  await openAiKey.press('Enter');
  await expect(card.getByRole('status')).toHaveText('OpenAI key saved. It appears in the Model menu now.');
  await expect(card.getByRole('textbox', { name: 'OpenAI API key' })).toHaveValue('');

  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('unencrypted'));
  await card.getByRole('textbox', { name: 'OpenAI API key' }).fill('sk-fixture-1234');
  await card.getByRole('textbox', { name: 'OpenAI API key' }).press('Enter');
  await expect(card).toContainText('Saved, not encrypted');
  await expect(card.getByRole('status')).toContainText('in a plain file that only your user account can open');

  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('failing'));
  const anthropicKey = card.getByRole('textbox', { name: 'Anthropic API key' });
  await anthropicKey.fill('sk-test');
  await card.getByRole('button', { name: 'Save' }).first().click();
  await expect(card.getByRole('status')).toHaveText('The Keychain is locked.');
  await expect(anthropicKey).toHaveValue('sk-test');

  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('outdated-orchestrator'));
  await expect(card.getByRole('status')).toContainText('This Orchestrator is older than the panel.');
  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('no-orchestrator'));
  await expect(card.getByRole('status')).toHaveText('Set up the Orchestrator first: it keeps your keys.');
});

test('a new API keys card shows the last known rows at once, also while the Orchestrator is offline', async ({
  page,
}) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="api-key-card"]');
  const openAiKey = card.getByRole('textbox', { name: 'OpenAI API key' });
  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('saved'));
  await expect(openAiKey).toBeVisible();

  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('waiting'));
  await expect(card.locator(at(API_KEY_CLASS.status))).toBeEmpty();
  await openAiKey.fill('sk-half');
  await page.evaluate(() => window.__lsaiFixture?.answerApiKeyList());
  await expect(openAiKey, 'an unchanged list leaves typed text alone').toHaveValue('sk-half');

  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('offline-orchestrator'));
  await expect(card.getByRole('status')).toContainText('The Orchestrator is not answering.');
  await expect(openAiKey).toBeVisible();
});

test('MCP servers card turns off and removes servers, and says where to add them', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="mcp-server-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openMcpServerCard(true));
  await expect(card).toMatchAriaSnapshot(`
    - text: Tracker On, 2 tools · token saved · https://example.com/mcp
    - button "Check"
    - button "Turn off"
    - button "Remove"
  `);
  const status = card.getByRole('status');
  await expect(card.getByRole('textbox')).toHaveCount(0);
  await card.getByRole('button', { name: 'Turn off' }).click();
  await expect(status).toHaveText('Tracker is off. Chats can no longer use it.');
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(card).not.toContainText('Tracker On');
  await page.evaluate(() => window.__lsaiFixture?.openMcpServerCard(true));
  await expect(status).toHaveText('No servers yet. Add one from the + menu of a chat.');
  await page.evaluate(() => window.__lsaiFixture?.openMcpServerCard(false));
  await expect(status).toHaveText('Set up the Orchestrator first: it connects to the servers.');
});

test('system prompt card: one is picked, saved at once and can be read', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="system-prompt-card"]');
  const status = card.getByRole('status');
  const saved = () => page.evaluate(() => window.__lsaiFixture?.systemPrompt?.saves);
  await page.evaluate(() => window.__lsaiFixture?.openSystemPromptCard());

  const radios = card.getByRole('radio');
  await expect(radios).toHaveCount(3);
  const companion = card.getByRole('radio', { name: 'Thinking companion The default' });
  const both = card.getByRole('radio', { name: 'Thinking companion + task assistant' });
  const tasks = card.getByRole('radio', { name: /^Task assistant/ });
  await expect(companion).toBeChecked();
  await expect(status).toBeHidden();

  await card.getByText('Task assistant', { exact: true }).click();
  await expect(tasks).toBeChecked();
  await expect(status).toHaveText('Saved. Used from your next message.');
  await tasks.press('ArrowUp');
  await expect(both).toBeChecked();
  await expect(both).toBeFocused();
  await expect(both).toBeEnabled();
  expect(await saved()).toEqual(['tasks', 'companion-and-tasks']);

  await card.getByRole('button', { name: 'Read this prompt' }).click();
  const dialog = page.getByRole('dialog', { name: 'Thinking companion + task assistant' });
  const text = dialog.getByRole('textbox');
  await expect(text).toHaveValue(/^Rules of companion-and-tasks\./);
  await expect(text).not.toBeEditable();
  await expect(dialog.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(dialog).toContainText('open Global prompt in the chat panel');

  // Logseq's settings window cancels wheel events outside itself, and this dialog is outside.
  await page.evaluate(() => {
    document.addEventListener('wheel', (event) => event.preventDefault(), { passive: false });
  });
  expect(await text.evaluate((box) => box.scrollTop)).toBe(0);
  await expectWheelScrolls(page, text);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.evaluate(() => window.__lsaiFixture?.openSystemPromptCard({ chosen: 'tasks', isEdited: true }));
  await card.getByRole('button', { name: 'Read this prompt' }).click();
  await expect(page.getByRole('dialog', { name: 'Task assistant (edited)' })).toBeVisible();
});

test('system prompt card: the choices show before the Orchestrator answers', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="system-prompt-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openSystemPromptCard());
  await expect(card.getByRole('radio', { name: 'Thinking companion The default' })).toBeEnabled();
  const answered = await card.boundingBox();

  await page.evaluate(() => window.__lsaiFixture?.openSystemPromptCard({ isSilent: true, lastChosen: 'tasks' }));
  await expect(card.getByRole('radio')).toHaveCount(3);
  await expect(card.getByRole('radio', { name: /^Task assistant/ })).toBeChecked();
  await expect(card.getByRole('radio', { name: /^Task assistant/ })).toBeDisabled();
  await expect(card.getByRole('status')).toBeHidden();
  expect((await card.boundingBox())?.height).toBe(answered?.height);
});

test('system prompt card: a refused save keeps the choice, and the card waits for an Orchestrator', async ({
  page,
}) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="system-prompt-card"]');
  const setOnline = (isOnline: boolean) =>
    page.evaluate((online) => {
      const fixture = window.__lsaiFixture?.systemPrompt;
      if (fixture) fixture.isOnline = online;
    }, isOnline);
  await page.evaluate(() => window.__lsaiFixture?.openSystemPromptCard());
  await expect(card.getByRole('radio')).toHaveCount(3);
  await setOnline(false);
  await card.getByRole('radio', { name: /^Task assistant/ }).click();
  await expect(card.getByRole('status')).toHaveText('Not saved: Failed to fetch');
  await expect(card.getByRole('radio', { name: 'Thinking companion The default' })).toBeChecked();
  await card.getByRole('button', { name: 'Read this prompt' }).click();
  await expect(card.getByRole('status')).toHaveText('Could not load it: Failed to fetch');

  await page.evaluate(() => window.__lsaiFixture?.openSystemPromptCard({ isOnline: false }));
  await expect(card.getByRole('status')).toContainText('The Orchestrator is not answering.');
  await expect(card.getByRole('radio')).toHaveCount(0);
  await setOnline(true);
  await expect(card.getByRole('radio')).toHaveCount(3, { timeout: 7_000 });
  await expect(card.getByRole('status')).toBeHidden();
});

test('the system prompt editor names the prompt it shows and saves to that one', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-side-toggle').click();
  await page.getByRole('button', { name: 'Global prompt' }).click();
  await page.getByText('System prompt “Task assistant”: replaces').click();
  const rules = page.locator('.lsai-rules-text');
  await rules.fill('Finish my tasks.');
  await page.getByRole('button', { name: 'Save system prompt' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-saved-rules', 'tasks: Finish my tasks.');
  await expect(page.locator('.lsai-instr-builtin summary')).toHaveText(/“Task assistant”.*\(edited\)$/);
});

test('connected apps card: a line for each graph, live statuses, and typed text that a status update keeps', async ({
  page,
}) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="connected-apps-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openConnectedAppsCard(false));
  await expect(card).toContainText('Set up the Orchestrator first: these apps reach your notes through it.');
  await expect(card.getByRole('group')).toHaveCount(0);
  await page.evaluate(() => window.__lsaiFixture?.openConnectedAppsCard(true));

  const claude = card.getByRole('group', { name: 'Claude Desktop and claude.ai' });
  const chatgpt = card.getByRole('group', { name: 'ChatGPT site' });
  await expect(card).toContainText('In a chat, name the graph: "Find my trip notes in Demo".');
  await expect(claude.getByRole('status')).toHaveText('Not connected.');
  await expect(card.getByRole('group', { name: 'Codex' }).getByRole('status')).toContainText('not found');
  await expect(claude.getByRole('button')).toHaveText(['Connect "Demo"']);
  await expect(chatgpt).toContainText('tunnel-client 0.0.23 (29 MB) from its GitHub releases');

  const demo = { server: 'logseq-Demo', graph: 'Demo', isOpenGraph: true, needsRepair: false, isRunning: false };
  const notes = { ...demo, server: 'logseq-Notes', graph: 'Notes', isOpenGraph: false };
  const setReply = (id: string, connections: object[], tunnel: object = {}) =>
    page.evaluate(
      ([appId, shown, tunnelChange]) => {
        const fixture = window.__lsaiFixture?.connectedApps;
        if (!fixture || fixture.reply instanceof Error) return;
        const { reply } = fixture;
        fixture.reply = {
          ...reply,
          apps: reply.apps.map((each) => (each.id === appId ? { ...each, connections: shown as [] } : each)),
          tunnel: { ...reply.tunnel, ...tunnelChange },
        };
      },
      [id, connections, tunnel] as const,
    );
  const release = () => page.evaluate(() => window.__lsaiFixture?.connectedApps?.release());

  await claude.getByRole('button', { name: 'Connect "Demo"' }).click();
  await expect(claude.getByRole('status')).toHaveText('Connecting…');
  await expect(claude.getByRole('button', { name: 'Connect "Demo"' })).toBeDisabled();
  await setReply('claude-desktop', [demo, notes]);
  await release();
  const demoLine = claude.getByRole('group', { name: 'logseq-Demo' });
  const notesLine = claude.getByRole('group', { name: 'logseq-Notes' });
  await expect(demoLine.getByRole('status')).toHaveText(/^Waiting for Claude Desktop/);
  await expect(notesLine.getByRole('status')).toHaveText(/^Paused while this window shows "Demo"/);
  await expect(claude.getByRole('button')).toHaveText(['Disconnect', 'Disconnect']);

  // The user opens the app: the page notices it, and keeps what is typed.
  await chatgpt.getByLabel('Tunnel id').fill('tunnel_typed');
  await setReply('claude-desktop', [{ ...demo, isRunning: true }, notes]);
  await expect(demoLine.getByRole('status')).toHaveText('Connected. The app is open.', { timeout: 6_000 });
  await expect(chatgpt.getByLabel('Tunnel id')).toHaveValue('tunnel_typed');

  await notesLine.getByRole('button', { name: 'Disconnect' }).click();
  await setReply('claude-desktop', [{ ...demo, isRunning: true }]);
  await release();
  await expect(notesLine).toHaveCount(0);

  // Pasted into the wrong fields: each value goes to its own, and the second one connects.
  const tunnelId = `tunnel_${'0a'.repeat(16)}`;
  const paste = (label: string, text: string) =>
    chatgpt.getByLabel(label).evaluate((input, pasted) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', pasted);
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, text);
  await paste('OpenAI key for the tunnel', ` ${tunnelId}\n`);
  await expect(chatgpt.getByLabel('Tunnel id')).toHaveValue(tunnelId);
  await expect(chatgpt.getByLabel('OpenAI key for the tunnel')).toHaveValue('');
  await paste('Tunnel id', 'sk-typed');
  await expect(chatgpt.getByRole('status')).toHaveText(/^Downloading OpenAI's tunnel program/);
  await setReply('chatgpt', [demo], {
    ...{ state: 'failed', problem: 'key-refused', hasKey: true, tunnelId, download: undefined },
  });
  await release();
  await expect(chatgpt.getByRole('status')).toHaveText('OpenAI refused the key. Paste a new one.');
  await expect(chatgpt.getByLabel('OpenAI key for the tunnel')).toHaveValue('');

  await chatgpt.getByRole('button', { name: 'Connect "Demo"' }).click();
  await setReply('chatgpt', [notes], { state: 'connected', problem: undefined });
  await release();
  await expect(chatgpt.getByRole('status')).toContainText('Paused while this window shows "Demo"');
  await expect(chatgpt.getByLabel('Tunnel id')).toBeHidden();
  await chatgpt.getByRole('button', { name: 'Use "Demo" instead' }).click();
  await setReply('chatgpt', [demo]);
  await release();
  await expect(chatgpt.getByRole('status')).toContainText('Connected to OpenAI.');
  await chatgpt.getByRole('button', { name: 'Copy id and open ChatGPT' }).click();
  await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.connectedApps?.links.length)).toBe(1);
  const seen = await page.evaluate(() => {
    const { requests = [], links = [] } = window.__lsaiFixture?.connectedApps ?? {};
    return { requests, links };
  });
  expect(seen.links).toEqual(['https://chatgpt.com/plugins']);
  const connect = { action: 'connect', graph: 'Demo' };
  expect(seen.requests).toEqual([
    { id: 'claude-desktop', request: connect },
    { id: 'claude-desktop', request: { action: 'disconnect', server: 'logseq-Notes' } },
    { id: 'chatgpt', request: { ...connect, tunnelId, tunnelKey: 'sk-typed' } },
    { id: 'chatgpt', request: { ...connect, tunnelId } },
    { id: 'chatgpt', request: { ...connect, tunnelId } },
  ]);

  await page.evaluate(() => {
    const fixture = window.__lsaiFixture?.connectedApps;
    if (fixture) fixture.reply = new Error("claude_desktop_config.json isn't valid JSON");
  });
  await demoLine.getByRole('button', { name: 'Disconnect' }).click();
  await release();
  await expect(card).toContainText('The Orchestrator is not answering.');
});

test('browser-local models card shows each model state and asks before deleting', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="native-model-card"]');
  await page.evaluate(() => {
    window.__lsaiFixture?.openNativeModelCard();
    window.__lsaiFixture?.showNativeModelState({
      rag: { state: 'working', phase: 'prepare', detail: 'Compiling shaders' },
      models: {
        missing: { state: 'missing' },
        installed: { state: 'installed' },
        partial: { state: 'partial', bytes: 1_234_567_890 },
        installing: { state: 'installing', bytes: 1_000_000_000 },
        removing: { state: 'removing' },
        error: { state: 'error', detail: 'Fingerprint mismatch for model.onnx' },
      },
    });
  });
  await expect(card).toMatchAriaSnapshot(`
    - checkbox "Model missing"
    - text: Model missing 700 MB · Note 0
    - checkbox "Model installed" [checked]
    - text: Model installed 1.4 GB · Note 1
    - status: Installed
    - checkbox "Model partial"
    - text: Model partial 2.1 GB · Note 2
    - status: Partly downloaded (1.2 GB). Tick to finish.
    - checkbox "Model installing" [checked] [disabled]
    - text: Model installing 2.8 GB · Note 3
    - status: Downloading… 35% of 2.8 GB
    - button "Cancel"
    - checkbox "Model removing" [disabled]
    - text: Model removing 3.5 GB · Note 4
    - status: Deleting…
    - checkbox "Model error"
    - text: Model error 4.2 GB · Note 5
    - status: Fingerprint mismatch for model.onnx
    - paragraph: Fixture credits.
    - paragraph
    - text: 1. Load 2. Prepare 3. Build index
    - status: Compiling shaders
    - button "Preparing embedding…" [disabled]
    - button "Reinstall & rebuild" [disabled]
  `);
  const size = card.getByRole('combobox', { name: 'RAG piece size' });
  await expect(size).toHaveValue('200');
  await expect(size).toBeDisabled();
  await expect(card.getByRole('table')).toBeHidden();
  await card.getByText('Compare indexing time and search accuracy').click();
  await expect(size.locator('option')).toHaveCount(5);
  await expect(size.locator('option[value="0"]')).toHaveCount(0);
  await expect(card.getByRole('row')).toHaveCount(6);
  await expect(card.locator('.lsai-piece-table tbody td:first-of-type')).toHaveText([
    '0% (baseline)',
    '+1%',
    '+2%',
    '+5%',
    '+10%',
  ]);
  await expect(card.getByRole('row').filter({ hasText: 'recommended' })).toContainText('73%');
  const installed = card.getByRole('checkbox', { name: 'Model installed' });
  await installed.click();
  await expect(installed).toBeChecked();
  await expect(installed).toBeDisabled();
  await expect(card.getByText('Delete its files? You can download it again later.')).toBeVisible();
  await card.getByRole('button', { name: 'Keep' }).click();
  await expect(installed).toBeEnabled();
  await expect(card.getByRole('button', { name: 'Keep' })).toHaveCount(0);
  await installed.click();
  await card.getByRole('button', { name: 'Delete 1.4 GB' }).click();
  await card.getByRole('checkbox', { name: 'Model missing' }).click();
  expect(await page.evaluate(() => window.__lsaiFixture?.decisions.map((entry) => entry.decision))).toEqual([
    'remove',
    'install',
  ]);
  await page.evaluate(() =>
    window.__lsaiFixture?.showNativeModelState({
      rag: { state: 'ready', phase: 'ready', detail: 'Ready' },
      models: {},
    }),
  );
  await size.selectOption('140');
  expect(await page.evaluate(() => window.__lsaiFixture?.decisions.at(-1))).toEqual({
    id: '140',
    decision: 'pieceSize',
  });
});

test('privacy card hides rules from local or cloud models, and warns about a rule that hides nothing', async ({
  page,
}) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="privacy-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openPrivacyCard('loaded'));
  const local = card.getByRole('checkbox', { name: 'Hide #journal from local models' });
  const cloud = card.getByRole('checkbox', { name: 'Hide #journal from cloud models' });
  const savedPills = () => page.evaluate(() => window.__lsaiFixture?.privacySaves.at(-1));
  await expect(cloud).toBeChecked();
  await expect(local).not.toBeChecked();

  await local.click();
  await expect(local).toBeChecked();
  await expect(cloud).toBeDisabled();
  expect(await savedPills()).toMatchObject({ pills: { local: ['#private'], cloud: ['work'], none: ['#journal'] } });

  await local.click();
  await expect(cloud).toBeEnabled();
  await expect(cloud).toBeChecked();
  await cloud.click();
  await expect(card).toContainText('Hides nothing now, so it is not saved.');
  expect(await savedPills()).toMatchObject({ pills: { local: ['#private'], none: [] } });
  await cloud.click();
  await expect(card).not.toContainText('Hides nothing now');

  const rule = card.getByRole('textbox', { name: 'Add a privacy rule' });
  await rule.fill(' #new ');
  await rule.press('Enter');
  await expect(card.getByRole('checkbox', { name: 'Hide #new from cloud models' })).toBeChecked();
  await expect(rule).toHaveValue('');

  await card.getByRole('button', { name: 'Remove #private' }).click();
  await expect(card).toContainText('Notes tagged #private are not hidden');
  await expect(card).toContainText('WARNING: words inside pictures cannot be found.');
});

test('privacy card saves edited older rules and removes a rule without focusing the field', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="privacy-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openPrivacyCard('loaded'));
  // Clicking Save moves focus to the button, and the first redraw refills both fields from the stored policy.
  // The edits must be read before that, or the old rules are saved again.
  await card.getByRole('textbox', { name: 'Older deny rules' }).fill('a\n\n  b  ');
  await card.getByRole('textbox', { name: 'Older allow rules' }).fill('c');
  await card.getByRole('button', { name: 'Save older rules' }).click();
  await expect(card.getByRole('textbox', { name: 'Older deny rules' })).toHaveValue('a\nb');
  await expect(card.getByRole('textbox', { name: 'Older allow rules' })).toHaveValue('c');
  expect(await page.evaluate(() => window.__lsaiFixture?.privacySaves.at(-1))).toMatchObject({
    staticRules: { deny: ['a', 'b'], allow: ['c'] },
  });

  await card.getByRole('button', { name: 'Remove #journal' }).click();
  await expect(card.getByRole('button', { name: 'Remove #journal' })).toHaveCount(0);
  await expect(card.getByRole('textbox', { name: 'Add a privacy rule' })).not.toBeFocused();
  await page.evaluate(() => window.__lsaiFixture?.openPrivacyCard('graph-changed'));
  const rule = card.getByRole('textbox', { name: 'Add a privacy rule' });
  await rule.fill('#new');
  await rule.press('Enter');
  await expect(card.getByRole('alert')).toHaveText(
    'The active graph changed. Reopen Settings before changing its privacy policy.',
  );
  await expect(rule).toHaveValue('#new');
});

test('settings cards follow Logseq re-rendering its settings page and the active graph', async ({ page }) => {
  await openSettingsFixture(page);
  expect(await page.evaluate(() => window.__lsaiFixture?.inspectSettingsSection())).toEqual({
    opened: { shownFor: 'Demo', isAfterHeading: true, destroyed: 0 },
    rerendered: { shownFor: 'Demo', isAfterHeading: true, destroyed: 0 },
    closed: { shownFor: null, isAfterHeading: false, destroyed: 1 },
    graphChanged: { shownFor: 'Other', isAfterHeading: true, destroyed: 2 },
    noGraph: { shownFor: null, isAfterHeading: false, destroyed: 3 },
    stopped: { shownFor: null, isAfterHeading: false, destroyed: 4 },
  });
});

test('model Markdown renders without links, images or markup, and chips open only what they show', async ({ page }) => {
  await openSettingsFixture(page);
  await page.evaluate((markdown) => window.__lsaiFixture?.showMarkdown(markdown), MARKDOWN_SAMPLE);
  const output = page.locator('[data-fixture="markdown"]');
  await expect(output.locator('a, img, script, style, iframe, video, audio, link')).toHaveCount(0);
  await expect(output).toContainText('<script>alert(1)</script> <img src=x onerror=alert(1)>');
  await expect(output).toContainText('[bad](javascript:alert(1))');
  await expect(output).toContainText('[image: a cat]');
  await expect(output.locator('svg[role="img"]')).toHaveCount(2);
  for (const chip of await output
    .getByRole('button')
    .filter({ hasNotText: /Load image|Open in browser/ })
    .all())
    await chip.click();
  expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls)).toEqual([
    'external https://example.com/a?b=1',
    'page Project Alpha',
    'block 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
    'page  6F1C2D3E-4A5B-4C6D-8E9F-0A1B2C3D4E5F',
    'external https://example.com/docs',
  ]);
});

test('graph pictures load automatically and web pictures require a click', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await openSettingsFixture(page);
  await page.evaluate(
    (markdown) => window.__lsaiFixture?.showMarkdown(markdown),
    [
      `![Palm trees](${PICTURE.first})`,
      `![Flag](((${PICTURE.second})))`,
      `![Refused](${PICTURE.remote})`,
      '![Gone](0a000000-0000-4000-8000-00000000ffff)',
      '![Web](https://img.example/cat.png)',
    ].join('\n\n'),
  );
  const output = page.locator('[data-fixture="markdown"]');
  await expect(output.locator('img')).toHaveCount(2);
  await expect(output.getByAltText('Palm trees')).toHaveJSProperty('naturalWidth', 600);
  await expect(output).toContainText('Palm trees[1]');
  for (const words of ['[image: Refused]', '[image: Gone]', '[image: Web]']) await expect(output).toContainText(words);
  const viewer = page.locator('dialog.lsai-picture-viewer');
  await output.getByAltText('Flag').click();
  await expect(viewer).toHaveJSProperty('clientWidth', 420);
  await expect(viewer.getByAltText('Flag')).toHaveJSProperty('naturalWidth', 600);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await output.getByAltText('Palm trees').click();
  await viewer.click();
  await expect(viewer).toHaveCount(0);
  expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls)).toEqual([]);
  await output.getByRole('button', { name: '[2]' }).click();
  await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.editorCalls)).toEqual([`block ${PICTURE.second}`]);
  expect(requests.filter((url) => url.includes('img.example'))).toEqual([]);
  await page.route('https://img.example/cat.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await output.getByRole('button', { name: 'Load image from img.example' }).click();
  await expect(output.getByAltText('Web')).toHaveJSProperty('naturalWidth', 1);
});

test('internet previews respect reply, chat and global permissions', async ({ page }) => {
  await openSettingsFixture(page);
  const requests: string[] = [];
  await page.route('https://img.example/**', (route) => {
    requests.push(route.request().url());
    return route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  let id = 0;
  const show = async (chatId: string, allowInternetImages = false) => {
    await page.evaluate(
      ({ chatId, allowInternetImages, id }) => {
        const text = ['a', 'b'].map((name) => `![${name}](https://img.example/${id}/${name}.png)`).join('\n\n');
        window.__lsaiFixture!.showMarkdown(text, undefined, { chatId, allowInternetImages });
      },
      { chatId, allowInternetImages, id: ++id },
    );
  };
  const output = page.locator('[data-fixture="markdown"]');
  const click = (name: string) => output.getByRole('button', { name }).click();
  await show('first');
  await click('Allow all in this reply');
  await expect(output.locator('img')).toHaveCount(2);
  await show('first');
  await expect(output.locator('img')).toHaveCount(0);
  await click('Always allow for this chat');
  await expect(output.locator('img')).toHaveCount(2);
  await show('other');
  await expect(output.locator('img')).toHaveCount(0);
  await show('first');
  await expect(output.locator('img')).toHaveCount(2);
  await click('Stop automatic previews for this chat');
  await show('first');
  await expect(output.locator('img')).toHaveCount(0);
  await show('other', true);
  await expect(output.locator('img')).toHaveCount(2);
  expect(requests).toHaveLength(8);
});

test('a chat drawn again during a reply keeps the text from before', async ({ page }) => {
  await page.goto('/harness.html?state=midway&theme=dark&width=rail');
  const answer = page.locator('.lsai-answer');
  await expect(answer).toContainText('The first half and');
  await page.evaluate((event) => window.__lsaiFixture?.dispatch(event as never), {
    seq: 8,
    type: 'text.delta',
    data: { text: 'the second.' },
    epoch: 'fixture-epoch',
    ts: 1_794_000_000_000,
    turnId: 'fixture-turn',
  });
  await expect(answer).toHaveText('The first half and the second.');
});

test('cited and found pictures stay inside Sources unless explicitly embedded', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=working&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const send = (seq: number, type: string, data: Record<string, unknown>) =>
    page.evaluate((event) => window.__lsaiFixture?.dispatch(event as never), {
      seq,
      type,
      data,
      epoch: 'fixture-epoch',
      ts: 1_794_000_000_000 + seq,
      turnId: 'fixture-turn',
    });
  await send(1, 'rag.context', { sources: [{ uuid: PICTURE.second, label: 'Picture: Trip' }] });
  await send(2, 'text.delta', { text: `You saw palm trees. ((${PICTURE.first}))` });
  await send(3, 'turn.end', { stopReason: 'end' });

  await expect(page.locator('.lsai-answer img:visible')).toHaveCount(0);
  await page.locator('.lsai-rag-sources-title').click();
  await expect(page.locator('.lsai-source-picture img:visible')).toHaveCount(2);
  await page.locator('.lsai-rag-sources-title').click();
  await expect(page.locator('.lsai-answer img:visible')).toHaveCount(0);
  const log = page.locator('.lsai-log');
  await expect.poll(() => log.evaluate((box) => box.scrollHeight - box.scrollTop - box.clientHeight)).toBeLessThan(96);
});

test('the Inbox shows each request state, keeps a failed decision retryable, and opens notes and chats', async ({
  page,
}) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await page.waitForFunction(() => Boolean(window.__lsaiFixture));
  await page.evaluate(() => window.__lsaiFixture!.openInbox());
  const inbox = page.locator('[data-fixture="inbox"]');
  const job = (id: string) => inbox.locator(`[data-job="${id}"]`);

  await expect(inbox.locator(at(INBOX_CLASS.head))).toHaveText('Inbox8');
  await expect(inbox.locator(at(INBOX_CLASS.head))).not.toHaveAttribute('aria-label');
  await expect(job('job-01')).toHaveClass(new RegExp(jobStateClass('queued')));
  await expect(job('job-01').locator(at(INBOX_CLASS.openChat))).toHaveCount(0);
  await expect(job('job-04').locator(at(INBOX_CLASS.jobText))).toHaveAttribute('title', 'Open this note');
  await expect(job('job-06').locator(`${at(INBOX_CLASS.warnings)} li`)).toHaveCount(2);
  await expect(job('job-08').locator(at(INBOX_CLASS.state))).toHaveText('waiting for you');

  await inbox.locator(at(INBOX_CLASS.head)).click();
  await expect(inbox).toHaveClass(new RegExp(INBOX_CLASS.collapsed));
  await inbox.locator(at(INBOX_CLASS.head)).click();
  await job('job-06').locator(at(INBOX_CLASS.openChat)).click();
  await job('job-04').locator(at(INBOX_CLASS.jobText)).click();

  await job('job-07').locator(at(INBOX_CLASS.apply)).click();
  await expect(job('job-07').locator(at(INBOX_CLASS.status)).last()).toHaveText(
    'The Orchestrator could not save the reply.',
  );
  await expect(job('job-07').locator(at(INBOX_CLASS.apply))).toBeEnabled();

  await job('job-06').locator(at(INBOX_CLASS.reject)).click();
  await expect(job('job-06')).toHaveCount(0);
  await expect(inbox.locator(at(INBOX_CLASS.head))).toHaveText('Inbox7');

  const record = await page.evaluate(() => ({
    decisions: window.__lsaiFixture!.decisions,
    editorCalls: window.__lsaiFixture!.editorCalls,
    inboxEvents: window.__lsaiFixture!.inboxEvents,
  }));
  expect(record.decisions).toEqual([
    { id: 'job-07', decision: 'apply' },
    { id: 'job-06', decision: 'reject' },
  ]);
  expect(record.editorCalls).toEqual(['block 00000000-0000-4000-8000-000000000204']);
  expect(record.inboxEvents).toEqual(['changed', 'closed true', 'closed false', 'open chat-d', 'changed']);
});

test('change cards answer, count and fold by kind, and a failed answer can be sent again', async ({ page }) => {
  await page.clock.install({ time: new Date(1_794_000_000_000) });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await page.waitForFunction(() => Boolean(window.__lsaiFixture));
  await page.evaluate(() => window.__lsaiFixture!.openApprovalCards());
  const cards = page.locator('[data-fixture="approval-cards"]');
  const card = (title: string) => cards.locator(at(APPROVAL_CLASS.card), { hasText: title });
  const event = async (type: string, data: Record<string, unknown>) =>
    page.evaluate(([eventType, eventData]) => window.__lsaiFixture!.approvalCardEvent(eventType, eventData), [
      type,
      data,
    ] as const);

  await expect(cards.locator(at(APPROVAL_CLASS.groupHead)).first()).toHaveText('5 changes · 5 in progress');
  await expect(card('Delete 1 block').locator(at(APPROVAL_CLASS.apply))).toHaveText(APPROVAL_TEXT.action.delete);
  await expect(card('Add 3 blocks').locator(at(APPROVAL_CLASS.applyAll))).toHaveCount(0);
  await page.clock.runFor(1000);
  await expect(card('Delete 2 pages').locator(at(APPROVAL_CLASS.state))).toHaveText(APPROVAL_TEXT.applyingIn(2));

  const failing = card('Update a failing block');
  await failing.locator(at(APPROVAL_CLASS.apply)).click();
  await expect(failing.locator(at(APPROVAL_CLASS.status))).toHaveText(
    APPROVAL_TEXT.sendFailed('The Orchestrator went away.'),
  );
  await expect(failing.locator(at(APPROVAL_CLASS.apply))).toBeEnabled();

  const review = card('Review 2 blocks');
  await expect(review.locator(at(APPROVAL_CLASS.banSend))).toBeDisabled();
  await review.locator(at(APPROVAL_CLASS.banAccept)).first().click();
  await review.locator(at(APPROVAL_CLASS.banDeny)).nth(1).click();
  await review.locator(at(APPROVAL_CLASS.banSend)).click();

  expect(await event('approval.resolved', { id: 'card-batch', outcome: 'applied', detail: '2 blocks' })).toBe(true);
  expect(await event('approval.resolved', { id: 'card-auto', outcome: 'aborted', detail: 'stopped after 1' })).toBe(
    true,
  );
  await expect(card('Update 2 blocks').locator(at(APPROVAL_CLASS.status))).toHaveText(APPROVAL_TEXT.done('2 blocks'));
  await expect(card('Delete 2 pages').locator(at(APPROVAL_CLASS.state))).toHaveText('aborted (stopped after 1)');
  await expect(cards.locator(at(APPROVAL_CLASS.groupHead)).first()).toHaveText('5 changes · 1 applied · 4 in progress');

  await card('Update 2 blocks').locator(at(APPROVAL_CLASS.dismiss)).click();
  await expect(card('Update 2 blocks')).toHaveCount(0);
  const decisions = await page.evaluate(() => window.__lsaiFixture!.decisions);
  expect(decisions).toEqual([
    { id: 'card-fail', decision: 'apply' },
    { id: 'card-banned-two', decision: 'apply', accepted: ['0'] },
  ]);
});

test('consecutive applied page creations fold into a counted row', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await page.waitForFunction(() => Boolean(window.__lsaiFixture));
  await page.evaluate(() => window.__lsaiFixture!.openApprovalCards());
  const cards = page.locator('[data-fixture="approval-cards"]');
  const addPage = (id: string) =>
    page.evaluate((id) => {
      const { approvalCardEvent } = window.__lsaiFixture!;
      approvalCardEvent('approval.request', {
        id,
        chatId: 'fixture-chat',
        turnId: 'fixture-turn',
        createdAt: Date.now(),
        tool: 'create_page',
        title: 'Create a page',
        target: id,
        warnings: [],
        body: { kind: 'text', text: id },
      });
      approvalCardEvent('approval.resolved', { id, outcome: 'applied', detail: id });
    }, id);
  const single = cards.getByText('Create “one”', { exact: true });
  await addPage('one');
  await expect(single).toBeVisible();
  await addPage('two');
  const row = cards.getByRole('button', { name: /Create pages \(2\)/ });
  await expect(row).toBeVisible();
  await expect(single.first()).toBeHidden();
  await row.click();
  await expect(single).toBeVisible();
  await expect(cards.getByText('Create “two”')).toBeVisible();
  await expect(cards.locator(at(APPROVAL_CLASS.pageChild))).toHaveCount(2);
  await row.click();
  await addPage('three');
  await expect(cards.getByText('Create pages (3)')).toBeVisible();
  await page.evaluate(() => window.__lsaiFixture!.approvalCardCalls.drop('two'));
  await expect(row).toBeVisible();
  await page.evaluate(() => window.__lsaiFixture!.approvalCardCalls.drop('one'));
  await expect(row).toHaveCount(0);
  await expect(cards.getByText('Create “three”')).toBeVisible();
  await expect(cards.locator(at(APPROVAL_CLASS.pageChild))).toHaveCount(0);
});

test('Undo fits the applied change row without shifting or growing it', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=review&theme=light&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const row = page.locator(at(APPROVAL_CLASS.top));
  const initialHeight = await row.evaluate((el) => el.clientHeight);
  await page.evaluate(() => {
    const event = { epoch: 'fixture-epoch', turnId: 'fixture-turn', ts: Date.now() };
    const id = 'fixture-approval';
    window.__lsaiFixture!.dispatch({
      ...event,
      seq: 1,
      type: 'approval.resolved',
      data: { id, outcome: 'applied', detail: 'Updated' },
    });
    window.__lsaiFixture!.dispatch({ ...event, seq: 2, type: 'approval.undoable', data: { id } });
  });

  const undo = row.getByRole('button', { name: APPROVAL_TEXT.action.undo.label, exact: true });
  await expect(undo).toBeVisible();
  // Measure both elements in the same frame while the reply slides into view.
  const { height, top, bottom, right } = await undo.evaluate((el, selector) => {
    const header = el.closest(selector)!;
    const box = header.getBoundingClientRect();
    const button = el.getBoundingClientRect();
    return {
      height: header.clientHeight,
      top: button.top - box.top,
      bottom: box.bottom - button.bottom,
      right: box.right - button.right,
    };
  }, at(APPROVAL_CLASS.top));
  expect(height).toBe(initialHeight);
  expect(top).toBeCloseTo(bottom);
  expect(top).toBeCloseTo(right);
});

test('a memory saved without asking is one line with Undo, outside the group of changes', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await page.waitForFunction(() => Boolean(window.__lsaiFixture));
  await page.evaluate(() => window.__lsaiFixture!.openApprovalCards());
  const cards = page.locator('[data-fixture="approval-cards"]');
  const memory = cards.locator(at(APPROVAL_CLASS.card), { hasText: 'Remembered: Likes short answers' });
  await expect(memory.getByRole('button', { name: APPROVAL_TEXT.action.undo.label })).toHaveCount(0);
  await page.evaluate(() =>
    window.__lsaiFixture!.approvalCardEvent('approval.resolved', {
      id: 'card-memory',
      outcome: 'applied',
      detail: 'remembered',
    }),
  );

  const undo = memory.getByRole('button', { name: APPROVAL_TEXT.action.undo.label, exact: true });
  await expect(undo).toBeVisible();
  await expect(memory).toHaveClass(new RegExp(APPROVAL_CLASS.collapsed, 'u'));
  await expect(cards.locator(at(APPROVAL_CLASS.groupHead)).nth(1)).toHaveText('5 changes · 5 in progress');

  // A refusal opens the card to say why, and Undo can be tried again.
  await undo.click();
  await expect(memory.locator(at(APPROVAL_CLASS.status))).toHaveText('This memory was changed since.');
  await undo.click();
  await expect(memory.locator(at(APPROVAL_CLASS.state))).toHaveText(APPROVAL_TEXT.undone);
  await expect(undo).toHaveCount(0);
  const decisions = await page.evaluate(() => window.__lsaiFixture!.decisions);
  expect(decisions).toEqual([{ id: 'card-memory', decision: 'undo' }]);
});

test('applied changes can be taken back one by one or all at once, newest first', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await page.waitForFunction(() => Boolean(window.__lsaiFixture));
  await page.evaluate(() => window.__lsaiFixture!.openApprovalCards());
  const cards = page.locator('[data-fixture="approval-cards"]');
  const applied = ['card-banned-two', 'card-auto', 'card-fail'];
  await page.evaluate((ids) => {
    for (const id of ids) {
      window.__lsaiFixture!.approvalCardEvent('approval.resolved', { id, outcome: 'applied', detail: 'done' });
      window.__lsaiFixture!.approvalCardEvent('approval.undoable', { id });
    }
  }, applied);

  const undoAll = cards.getByRole('button', { name: APPROVAL_TEXT.action.undoAll.label, exact: true });
  await expect(undoAll).toHaveCount(1);
  await expect(undoAll).toBeVisible();
  // The first refusal ends it, so an earlier change is never taken back from under a later one.
  await undoAll.click();
  await expect(cards.locator(at(APPROVAL_CLASS.status), { hasText: 'was changed since' })).toHaveCount(1);
  await expect(undoAll).toBeEnabled();
  await undoAll.click();
  await expect(undoAll).toBeHidden();
  const decisions = await page.evaluate(() => window.__lsaiFixture!.decisions);
  expect(decisions).toEqual(applied.toReversed().map((id) => ({ id, decision: 'undo' })));
});

test('a model that has not seen the chat asks first, holds Send, and keeps a failed answer retryable', async ({
  page,
}) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=rail&share=3&shareLocal&shareFails');
  const share = page.locator(at(SHARE_CLASS.root));
  const sent = () => page.evaluate(() => window.__lsaiFixture!.sentTurns.length);
  await expect(share.locator(at(SHARE_CLASS.text))).toHaveText(
    /^Share this chat with .+\? It hasn't seen 3 earlier messages\. They may quote your #private notes\.$/u,
  );
  await page.locator('textarea').first().fill('Next question');
  // Held while the question is open: Enter sends nothing and keeps the draft.
  await page.locator('textarea').first().press('Enter');
  expect(await sent()).toBe(0);
  await expect(page.locator('textarea').first()).toHaveValue('Next question');

  const no = share.getByRole('button', { name: SHARE_TEXT.no, exact: true });
  await expect(no).toHaveAttribute('title', /^Keep the earlier messages from /u);
  await no.click();
  await expect(share.locator(at(SHARE_CLASS.text))).toHaveText(SHARE_TEXT.saveFailed('The orchestrator is offline.'));
  await expect(no).toBeEnabled();
  await page.locator('textarea').first().press('Enter');
  expect(await sent()).toBe(0);

  await share.getByRole('button', { name: SHARE_TEXT.yes, exact: true }).click();
  await expect(share).toBeHidden();
  await page.locator('textarea').first().press('Enter');
  await expect.poll(sent).toBe(1);
  expect(await page.evaluate(() => window.__lsaiFixture!.shareAnswers)).toEqual(['claude yes']);

  await page.goto('/harness.html?state=complete&theme=dark&width=rail&share=1');
  await expect(page.locator(at(SHARE_CLASS.text))).toHaveText(/ It hasn't seen 1 earlier message\.$/u);
});

test('a failed Stop is visible and can be retried', async ({ page }) => {
  await page.goto('/harness.html?state=working&theme=dark&width=rail&failStop');
  const stop = page.locator('.lsai-stop');
  await stop.click();
  await expect(page.getByText('Could not stop the reply. Try Stop again.')).toBeVisible();
  await expect(stop).toBeEnabled();
  await stop.click();
  await expect(page.getByText('Could not stop the reply. Try Stop again.')).toHaveCount(2);
});

test('an Inbox outage keeps pending requests visible and warns about stale data', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&failRefresh');
  await page.waitForFunction(() => Boolean(window.__lsaiFixture));
  await page.evaluate(() => window.__lsaiFixture!.openInbox());
  await expect(page.locator('[data-fixture="inbox"] [data-job]')).toHaveCount(8);
  expect(await page.evaluate(() => window.__lsaiFixture!.inboxEvents)).toEqual([
    'changed',
    'Could not refresh the Inbox. Pending requests may be out of date.',
  ]);
});

test('a rejected send clears the temporary run and restores the draft', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=wide&rejectSend');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const composer = page.locator('textarea:visible');
  await composer.fill('say hello');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  const popup = page.getByRole('alert').filter({ hasText: 'Unknown model.' });
  await expect(popup).toBeVisible();
  await popup.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByText('Could not send: Unknown model.')).toBeVisible();
  await expect(composer).toHaveValue('say hello');
  await expect(page.getByText('Working', { exact: true })).toHaveCount(0);
  await expect(page.getByText('say hello', { exact: true })).toHaveCount(0);
});

test('the model picker discovers new models without reopening the panel or changing the selection', async ({
  page,
}) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&newModel');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const picker = page.locator('.lsai-model');
  await picker.click();
  const fresh = page.getByRole('menuitem', { name: 'Fresh' });
  await expect(fresh).toBeVisible();
  await expect(picker).toHaveAttribute('data-value', 'claude/opus');
  await fresh.click();
  await expect(picker).toHaveAttribute('data-value', 'ollama/fresh');
});

test('the model picker checks again while open and preserves keyboard focus', async ({ page }) => {
  await page.clock.install();
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&newModel=later');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-model').click();
  const fresh = page.getByRole('menuitem', { name: 'Fresh' });
  await expect(fresh).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  const focused = page.getByRole('menuitem', { name: 'gemma4:12b' });
  await expect(focused).toBeFocused();
  await page.clock.fastForward(31_000);
  await expect(fresh).toBeVisible();
  await expect(focused).toBeFocused();
});

test('a live context limit shows a dismissible explanation and leaves the transcript intact', async ({ page }) => {
  await page.goto('/harness.html?state=error&limitError=1');
  const warning = page.getByRole('alert').filter({ hasText: 'context window limit' });
  await expect(page.locator('html')).toHaveAttribute('data-limit-toast', /Context limit reached.*warnings.jsonl/);
  await expect(page.locator('html')).toHaveAttribute('data-warning-file', 'warnings.jsonl');
  const line = await page.locator('html').getAttribute('data-warning-data');
  expect(JSON.parse(line!)).toMatchObject({
    source: 'chat',
    message: 'The context window limit was reached. Reduce attachments.',
  });
  expect(line).not.toContain('private-token');
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByText('The context window limit was reached. Reduce attachments.')).toBeVisible();
});

for (const [label, decision] of [
  ['Allow', 'apply'],
  ['Allow for this chat', 'apply-chat'],
  ['Deny', 'reject'],
] as const) {
  test(`the card of a local model that writes openly: ${label}`, async ({ page }) => {
    await page.goto('/harness.html?state=review&cloudReaders=1');
    const card = page.locator('.lsai-card');
    await expect(card.getByText('Cloud models can read this place.')).toBeVisible();
    await expect(card.getByText('Apply all')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Reject' })).toHaveCount(0);
    await card.getByRole('button', { name: label, exact: true }).click();
    expect(await page.evaluate(() => window.__lsaiFixture!.decisions)).toMatchObject([
      { id: 'fixture-approval', decision },
    ]);
  });
}

for (const [tool, label, alternate] of [
  ['continue_api_rounds', 'Continue', 'Stop'],
  ['retry_api_request', 'Retry', 'Stop'],
  ['retry_graph_read', 'Retry', 'Skip'],
] as const) {
  test(`limit card for ${tool} requires an explicit decision`, async ({ page }) => {
    await page.goto('/harness.html?state=review&limitAction=' + tool);
    const card = page.locator('.lsai-card');
    await expect(card.getByRole('button', { name: alternate, exact: true })).toBeVisible();
    await expect(card.getByText('Apply all')).toHaveCount(0);
    await card.getByRole('button', { name: label, exact: true }).click();
    expect(await page.evaluate(() => window.__lsaiFixture!.decisions)).toEqual([
      { id: 'fixture-approval', decision: 'apply' },
    ]);
  });
}

test('a live line limit notice includes the count and report file', async ({ page }) => {
  await page.goto('/harness.html?state=error&limitError=lines');
  await expect(page.locator('html')).toHaveAttribute(
    'data-limit-toast',
    /Result limit reached .*50 lines.*warnings.jsonl/,
  );
  await expect(page.locator('html')).toHaveAttribute('data-warning-data', /result limit.*50 lines/);
  await expect(page.getByRole('alert').filter({ hasText: 'More matches are available' })).toBeVisible();
});

test('activity includes token usage after the action count by default', async ({ page }) => {
  await page.goto('/harness.html?state=starting&theme=light&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.evaluate(() => {
    const send = (seq: number, type: string, data: unknown) =>
      window.__lsaiFixture?.dispatch({
        seq,
        epoch: 'fixture-epoch',
        type,
        ts: Date.now(),
        turnId: 'fixture-turn',
        data,
      });
    send(1, 'tool.start', { callId: 'search', name: 'web_search', label: 'searching the web' });
    send(2, 'tool.end', { callId: 'search', ok: true });
    send(3, 'turn.end', {
      stopReason: 'end',
      elapsedMs: 11000,
      usage: { input_tokens: 125, output_tokens: 12, cache_read_input_tokens: 24, cache_creation_input_tokens: 25 },
    });
  });
  const activity = page.locator('.lsai-steps-head');
  const tokens = page.locator('.lsai-step-tokens');
  await page.locator('.lsai-run-head').click();
  await expect(activity).toHaveText('Activity · 11s · 1 action');
  await expect(tokens).toHaveText('Tokens: 125/12, Cache: 24/25');
  for (const width of [420, 1200]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(tokens).toBeVisible();
    const head = (await activity.boundingBox())!;
    const usage = (await tokens.boundingBox())!;
    const row = (await page.locator('.lsai-steps').boundingBox())!;
    expect(usage.x).toBeGreaterThan(head.x + head.width);
    expect(Math.abs(usage.y + usage.height / 2 - head.y - head.height / 2)).toBeLessThan(2);
    expect(Math.abs(row.x + row.width - usage.x - usage.width)).toBeLessThan(2);
    expect(await tokens.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test('static SVG drawings render while active markup stays as code', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dispatch = (seq: number, type: string, data: Record<string, unknown>) =>
    page.evaluate(
      ([s, t, d]) => {
        type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
        (window as FixtureWindow).__lsaiFixture?.dispatch({
          seq: s,
          epoch: 'fixture-epoch',
          type: t,
          ts: 1_794_000_000_000 + Number(s),
          turnId: 'fixture-turn',
          data: d,
        });
      },
      [seq, type, data] as const,
    );

  await dispatch(1, 'text.delta', {
    text: [
      '```svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" fill="#123456"/></svg>',
      '```',
      '```svg',
      '<svg><image href="https://example.invalid/"/></svg>',
      '```',
      '```svg',
      '<svg><path onload="alert(1)"/></svg>',
      '```',
      '```svg',
      '<svg><rect fill="url(#external)"/></svg>',
      '```',
    ].join('\n'),
  });
  await dispatch(2, 'turn.end', { stopReason: 'end' });
  await expect(page.locator('.lsai-drawing')).toHaveCount(1);
  await expect(page.locator('.lsai-drawing circle')).toHaveAttribute('fill', '#123456');
  await expect(page.locator('pre code')).toHaveCount(3);
});

test('Claude chat notifications and yes/no approval cards are distinct from warnings', async ({ page }) => {
  await page.goto('/harness.html?state=starting&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.evaluate(() => {
    const place = { epoch: 'fixture-epoch', ts: Date.now(), turnId: 'fixture-turn' };
    window.__lsaiFixture?.dispatch({
      ...place,
      seq: 2,
      type: 'notice',
      data: { code: 'chat.notification', message: 'Report ready' },
    });
    window.__lsaiFixture?.dispatch({
      ...place,
      seq: 3,
      type: 'approval.request',
      data: {
        id: 'question',
        chatId: 'fixture-chat',
        turnId: 'fixture-turn',
        createdAt: Date.now(),
        title: 'Question from Claude',
        target: 'Claude',
        tool: 'claude_AskUserQuestion',
        alwaysAsk: true,
        warnings: [],
        body: { kind: 'text', text: 'Include the summary?' },
      },
    });
  });
  await expect(page.locator('html')).toHaveAttribute('data-chat-popup', 'Report ready');
  await expect(page.getByRole('button', { name: 'Yes', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'No', exact: true })).toBeVisible();
  await expect(page.getByText('Include the summary?', { exact: true })).toBeVisible();
});

test('mute repeats hides identical popups and inline notices until reload', async ({ page }) => {
  await page.goto('/harness.html?state=error&limitError=lines');
  const popup = page.locator('.lsai-limit-popup');
  const message = 'Search reached the result limit of 50 lines. More matches are available.';
  const send = (seq: number, text: string) =>
    page.evaluate(
      ([seq, message]) => {
        delete document.documentElement.dataset.limitToast;
        delete document.documentElement.dataset.warningData;
        window.__lsaiFixture?.dispatch({
          seq,
          epoch: 'fixture-epoch',
          ts: Date.now(),
          turnId: 'fixture-turn',
          type: 'notice',
          data: { message },
        });
      },
      [seq, text] as const,
    );
  await popup.getByRole('button', { name: 'Dismiss' }).click();
  await send(2, message);
  await popup.getByRole('button', { name: 'Mute repeats this session' }).click();
  const notices = page.getByText(message, { exact: true });
  await expect(notices).toHaveCount(2);
  await send(3, message);
  await expect(page.locator('html')).toHaveAttribute('data-warning-data', /result limit/);
  await expect(page.locator('html')).not.toHaveAttribute('data-limit-toast', /.+/);
  await expect(popup).toHaveCount(0);
  await expect(notices).toHaveCount(2);
  await send(4, message.replace('50', '15'));
  await expect(popup).toContainText('15 lines');
  await page.reload();
  await expect(popup).toContainText('50 lines');
});

test('microphone shortcut invokes dictation in the focused chat', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&mic=blocked');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.getByRole('textbox').focus();
  await page.keyboard.press('Control+m');
  await expect(page.getByRole('dialog', { name: "macOS is blocking Logseq's microphone" })).toBeVisible();
});

test('context preview leaves the draft intact and activity opens the matching prompt', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await page.locator('.lsai-input').fill('My draft');
  await page.locator('.lsai-composer .lsai-plus').click();
  await page.getByRole('menuitem', { name: 'Preview context' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Preview model');
  await dialog.locator('summary').click();
  await expect(dialog.locator('pre')).toHaveText('Use <safe> text.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.lsai-input')).toHaveValue('My draft');
  await page.goto('/harness.html?state=working&theme=dark&width=rail&receipt');
  await page.locator('.lsai-run-head').click();
  await page.locator('button.lsai-step-tokens').click({ timeout: 5000 });
  await expect(dialog).toContainText('Receipt model');
  await expect(dialog).toContainText('8,745');
});

for (const theme of ['light', 'dark']) {
  test(`turn context fits the narrow panel in ${theme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/harness.html?state=working&theme=${theme}&width=rail&receipt`);
    await page.locator('.lsai-run-head').click();
    await page.locator('button.lsai-step-tokens').click();
    const dialog = page.getByRole('dialog', { name: 'Turn context' });
    await expect(dialog).toContainText('2,762 tokens');
    await expect(dialog.getByRole('meter')).toHaveCount(7);
    await expect(dialog.getByRole('meter', { name: 'System rules' })).toHaveAttribute('value', '1367');
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}

test('typing a question gets browser-local note search ready, a suggestion alone does not', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=rail');
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="native-huggingface/onnx-community/Qwen3.5-0.8B-ONNX"]').click();
  await page.getByRole('button', { name: 'Morning review' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-search-prepared');
  await page.locator('textarea:visible').pressSequentially('a');
  await expect(page.locator('html')).toHaveAttribute('data-search-prepared', 'yes');
});

test('Morning review fills a new chat without sending', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=rail');
  await page.getByRole('button', { name: 'Morning review' }).click();
  await expect(page.locator('textarea:visible')).toHaveValue(/created yesterday across my graph.*by topic/);
  await expect(page.locator('.lsai-empty')).toBeVisible();
});

test('a journal day offers to link its notes from the pages they belong to', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=rail');
  await page.getByRole('button', { name: 'Copy notes to related page' }).click();
  await expect(page.locator('textarea:visible')).toHaveValue(/one card with link_notes. Leave the journal unchanged/);
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByRole('button', { name: 'Move notes to related page' }).click();
  await expect(page.locator('textarea:visible')).toHaveValue(/one card with move_blocks/);
});

test.describe('Pinned answers', () => {
  test.skip(PAUSED_FEATURES.pinnedAnswers, 'the feature is paused');
  const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Pinned answers' });

  test('the top bar counts answers with changed evidence, and the window shows which sentence', async ({ page }) => {
    await page.setViewportSize({ width: 620, height: 900 });
    await page.goto('/harness.html?theme=dark&width=rail&state=complete&pins=flagged');
    await page.getByRole('button', { name: 'Pinned (1)' }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText('A note says the opposite. The new quote says 420.');
    await expect(dialog).toContainText('2 sentences to look at');
    await expect(dialog, 'a sentence with nothing to look at is folded').not.toContainText('Work is not included.');
    await expect(dialog).toHaveScreenshot('pinned-answers.png');
    await dialog.getByRole('button', { name: 'Whole answer' }).first().click();
    await expect(dialog).toContainText('Work is not included.');
    await dialog.getByRole('button', { name: 'Still right' }).click();
    await expect(dialog).not.toContainText('sentences to look at');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Pinned \(/ })).toBeHidden();
  });

  test('a reply can be pinned once, and Ask again fills the message box', async ({ page }) => {
    await page.goto('/harness.html?theme=dark&width=rail&state=complete&pins=flagged');
    const pin = page.getByRole('button', { name: /^Pin this reply/ }).last();
    await pin.click();
    await expect(pin).toBeDisabled();
    await page.getByRole('button', { name: 'Pinned (1)' }).click();
    await dialogOf(page).getByRole('button', { name: 'Ask again' }).first().click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.locator('textarea:visible')).toHaveValue('What does the kitchen cost?');
  });

  test('a reply that cannot be pinned says why', async ({ page }) => {
    await page.goto('/harness.html?theme=dark&width=rail&state=complete&pins=refuses');
    const pin = page.getByRole('button', { name: /^Pin this reply/ }).last();
    await pin.click();
    await expect(page.getByText('This reply was not pinned: There is nothing to watch')).toBeVisible();
    await expect(pin).toBeEnabled();
  });
});

test('paused features leave no button behind', async ({ page }) => {
  test.skip(!PAUSED_FEATURES.pinnedAnswers || !PAUSED_FEATURES.journalSummaries, 'they are on');
  await page.goto('/harness.html?theme=dark&width=rail&state=complete&pins=flagged');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await expect(page.getByRole('button', { name: /^Pin/ })).toHaveCount(0);
  await page.locator('.lsai-open-settings').click();
  await expect(page.getByRole('menuitem', { name: 'My goals' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Pinned answers|Journal summaries/ })).toHaveCount(0);
});

test('journal summaries show the amount before anything is written', async ({ page }) => {
  test.skip(PAUSED_FEATURES.journalSummaries, 'the feature is paused');
  await page.setViewportSize({ width: 620, height: 900 });
  await page.goto('/harness.html?theme=dark&width=rail&state=complete');
  await page.locator('.lsai-open-settings').click();
  await page.getByRole('menuitem', { name: 'Journal summaries' }).click();
  const dialog = page.getByRole('dialog', { name: 'Journal summaries' });
  await expect(dialog.getByRole('button', { name: 'Write', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Count' }).click();
  await expect(dialog).toContainText('12 weeks and 3 months to write, about 48,000 tokens in all.');
  await expect(dialog).toHaveScreenshot('journal-summaries.png');
  await dialog.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(dialog).toContainText('Opus: 2 of 15 written');
  await dialog.getByRole('button', { name: 'Stop' }).click();
  await expect(dialog).toContainText('Written: 2 weeks, 0 months');
  await expect(dialog).toContainText('Stopped. Nothing more is sent');
  await dialog.getByRole('button', { name: 'Delete summaries…' }).click();
  await expect(dialog).toContainText('Delete all summaries?');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toContainText('Written: 0 weeks, 0 months');
});

test('journal summaries stop from the top bar, and the daily run needs a second click', async ({ page }) => {
  test.skip(PAUSED_FEATURES.journalSummaries, 'the feature is paused');
  await page.setViewportSize({ width: 620, height: 900 });
  await page.goto('/harness.html?theme=dark&width=rail&state=complete');
  await page.locator('.lsai-open-settings').click();
  await page.getByRole('menuitem', { name: 'Journal summaries' }).click();
  const dialog = page.getByRole('dialog', { name: 'Journal summaries' });
  const daily = dialog.getByRole('switch');
  await daily.click();
  await expect(dialog).toContainText('go to Opus without a question');
  await expect(daily).toHaveAttribute('aria-checked', 'false');
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(daily).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Count' }).click();
  await expect(dialog).toContainText('Write sends the journal notes of this time to Opus');
  await dialog.getByRole('button', { name: 'Write', exact: true }).click();
  await page.keyboard.press('Escape');
  const stop = page.getByRole('button', { name: 'Stop journal summaries (2/15)' });
  await stop.click();
  await expect(page.getByRole('button', { name: /^Stop journal summaries/ })).toBeHidden();
});

test('memory suggestions can be closed, reopened in the header and decided', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=wide&memoryReview=1');
  const popup = page.getByRole('region', { name: 'Memory suggestions' });
  await expect(popup).toContainText('Local only');
  await expect(popup).toContainText('Green tea');
  await popup.getByRole('button', { name: 'Close memory suggestions' }).click();
  await expect(popup).toHaveCount(0);
  await page.getByRole('button', { name: 'Memory (1)' }).click();
  await popup.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-memory-decision', 'apply');
  await expect(popup).toHaveCount(0);
});

test('floating chat moves, resizes from every corner and keeps the draft', async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 850 });
  await page.goto('/harness.html?mounted&state=empty');
  const root = page.locator('#lsai-panel');
  const input = page.locator('textarea:visible');
  await input.fill('draft');
  await expect(input).toHaveCSS('font-size', '14px');
  await page.getByTitle('Float chat').click();
  await expect(input).toHaveCSS('font-size', '13px');
  const drag = async (selector: string, dx: number, dy: number) => {
    await page.locator(selector).hover();
    const rect = await page.locator(selector).boundingBox();
    await page.mouse.down();
    await page.mouse.move(rect!.x + rect!.width / 2 + dx, rect!.y + rect!.height / 2 + dy, { steps: 4 });
    await page.mouse.up();
  };
  const initial = (await root.boundingBox())!;
  await drag('.lsai-head .lsai-alert', -190, -20);
  expect((await root.boundingBox())!.x).toBe(initial.x - 190);
  for (const edge of ['nw', 'ne', 'sw', 'se']) {
    const before = (await root.boundingBox())!;
    await drag(`[data-edge="${edge}"]`, edge.endsWith('w') ? -15 : 15, edge.startsWith('n') ? -12 : 12);
    expect(await root.boundingBox()).toMatchObject({ width: before.width + 15, height: before.height + 12 });
  }
  await page.getByTitle('Floating chat settings').click();
  await page.getByLabel('Always on top').uncheck();
  const saved = await root.boundingBox();
  await page.getByLabel('Idle opacity').press('ArrowLeft');
  await page.mouse.move(10, 10);
  await expect(root).toHaveCSS('opacity', '0.75');
  await root.hover();
  await expect(root).toHaveCSS('opacity', '1');
  await page.getByTitle('Dock chat').click();
  await expect(input).toHaveValue('draft');
  await expect(root).toHaveClass('lsai-side-right');
  await page.getByTitle('Float chat').click();
  await page.reload();
  await expect(page.getByTitle('Dock chat')).toBeVisible();
  expect(await root.boundingBox()).toEqual(saved);
  await page.getByTitle('Floating chat settings').click();
  await expect(page.getByLabel('Always on top')).not.toBeChecked();
  await expect(page.getByRole('slider', { name: 'Idle opacity' })).toHaveValue('75');
});

test('compact floating chat keeps choices accessible and follows active tabs', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 420 });
  await page.goto('/harness.html?mounted&state=empty');
  await page.getByTitle('Float chat').click();
  await expect(page.locator('.lsai-engine')).toBeHidden();
  await expect(page.locator('.lsai-ctx span')).toBeHidden();
  await expect(page.locator('.lsai-ctx svg')).toBeVisible();
  await expect(page.locator('.lsai-effort')).toBeVisible();
  const model = page.locator('.lsai-model');
  await model.click();
  const menu = page.locator('.lsai-pop');
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.y + box.height).toBeLessThan((await model.boundingBox())!.y);
  await page.keyboard.press('Escape');
  await page.locator('.lsai-open-settings').click();
  await expect(menu).toContainText('Engine');
  await expect(menu).toContainText(SETTINGS_ROW_TEXT.instructions.label);
  await page.keyboard.press('Escape');
  for (let count = 0; count < 9; count++) await page.locator('.lsai-head-new').click();
  const active = page.getByRole('tab', { selected: true });
  await expect(active).toBeInViewport({ ratio: 0.99 });
  const header = await page.locator('.lsai-head').boundingBox();
  const tabs = await page.locator('.lsai-tabs').boundingBox();
  expect(header!.height).toBe(34);
  const activity = page.locator('.lsai-continuous');
  await expect(activity.locator('svg')).toBeVisible();
  const counters = activity.locator('span');
  expect(await counters.evaluateAll((items) => new Set(items.map((item) => item.offsetTop)).size)).toBe(1);
  expect(await counters.nth(1).evaluate((item) => getComputedStyle(item, '::before').content)).toContain('/');
  await expect(page.locator('.lsai-close')).toBeInViewport({ ratio: 1 });
  expect(tabs!.height).toBe(35);
  await expect(active).toHaveCSS('height', '24px');
  await expect(active.locator('.lsai-tab-label')).toBeInViewport({ ratio: 1 });
  await expect(active).toHaveCSS('font-weight', '500');
  await expect(active).toHaveCSS('font-size', '11px');
  expect((await page.locator('.lsai-head-new svg').boundingBox())!.width).toBeCloseTo(14);
  expect((await page.locator('.lsai-tab-close svg').first().boundingBox())!.width).toBeCloseTo(12);
  await expect(active).toHaveCSS('width', '144px');
  expect(await active.locator('.lsai-tab-label').evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(
    true,
  );
});

test('How to report copies a report with the log, the time and the steps, and never the error text', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/harness.html?state=error&errorLog=on');
  const link = page.locator('.lsai-error').getByRole('button', { name: 'How to report' });
  await expect(link).toHaveCSS('font-weight', '700');
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await link.click();
  const dialog = page.getByRole('dialog', { name: 'Report an error' });
  await expect(dialog).toContainText('sani0110011');
  await expect(dialog.getByTitle('https://github.com/Satoriq/logseq-agent-harness/issues')).toBeVisible();
  await expect(dialog.getByLabel('Error log')).toHaveValue(/turn failed · claude · rate-limit\n.*"source":"chat"/);
  await expect(dialog.getByLabel('When it happened, about')).toHaveValue(/UTC\)$/);
  await dialog.getByLabel('What you did before the error').fill('Asked about a page');
  await dialog.getByRole('button', { name: 'Copy report' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toMatch(/When it happened[\s\S]*Asked about a page[\s\S]*Panel [\d.]+[\s\S]*turn failed/);
  expect(report).not.toContain('could not be refreshed');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('How to report still has the errors the panel kept when the Orchestrator is off', async ({ page }) => {
  await page.goto('/harness.html?state=error&errorLog=off');
  await page.locator('.lsai-error').getByRole('button', { name: 'How to report' }).click();
  const dialog = page.getByRole('dialog', { name: 'Report an error' });
  await expect(dialog).toContainText('The Orchestrator did not answer');
  await expect(dialog.getByLabel('Error log')).toHaveValue(/Not in Errors\.md · Panel [\d.]+ · chat/);
});

test('a failed activity folds its error with the other details', async ({ page }) => {
  await page.goto('/harness.html?state=error&foldFull&earlyFailure');
  const head = page.locator('.lsai-run-head').first();
  const error = page.locator('.lsai-run > .lsai-error').first();
  await expect(head).toContainText('Failed');
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(error).toBeHidden();
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await expect(error).toBeVisible();
  await head.click();
  await expect(error).toBeHidden();
});

test('reopening a completed run preserves the activity disclosure', async ({ page }) => {
  await page.goto('/harness.html?state=working');
  const head = page.locator('.lsai-run-head').first();
  const activity = page.locator('.lsai-steps-head').first();
  const actions = page.locator('.lsai-steps-body').first();
  await expect(activity).toBeVisible();
  await page.evaluate(() => {
    const event = { epoch: 'fixture-epoch', turnId: 'fixture-turn', ts: Date.now() };
    const { dispatch } = window.__lsaiFixture!;
    dispatch({ ...event, seq: 5, type: 'tool.end', data: { callId: 'read-1', ok: true } });
    dispatch({ ...event, seq: 6, type: 'turn.end', data: { stopReason: 'end', messageId: 'live-reply' } });
  });
  await expect(head).toContainText('Completed');
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await head.click();
  for (const expanded of [false, true, false]) {
    if ((await activity.getAttribute('aria-expanded')) !== String(expanded)) await activity.click();
    await head.click();
    await expect(activity).toBeHidden();
    await head.click();
    await expect(activity).toBeVisible();
    await expect(activity).toHaveAttribute('aria-expanded', String(expanded));
    await expect(actions).toBeVisible({ visible: expanded });
  }
});

/** Clicks `head` and records each frame until the fold is over: the section, its rows and what stands below. */
async function foldFrames(head: Locator, section: string, rows: string) {
  return head.evaluate(
    async (button, [sectionSelector, rowSelector]) => {
      const run = button.closest('.lsai-run')!;
      const measure = () => {
        const parts = [...run.querySelectorAll<HTMLElement>(`${sectionSelector} ${rowSelector}`)];
        return {
          run: run.getBoundingClientRect().height,
          shown: parts.filter((part) => part.getClientRects().length > 0).length,
          rowHeights: parts.map((part) => part.offsetHeight).filter((height) => height > 0),
        };
      };
      const frames = [measure()];
      const start = performance.now();
      (button as HTMLElement).click();
      while (performance.now() - start < 450) {
        frames.push(measure());
        await new Promise(requestAnimationFrame);
      }
      return frames;
    },
    [section, rows] as const,
  );
}

function expectSmooth(frames: Awaited<ReturnType<typeof foldFrames>>, rowCount: number): void {
  const heights = frames.map(({ run }) => run);
  const distance = Math.abs(heights.at(-1)! - heights[0]!);
  const steps = heights.slice(1).map((height, index) => Math.abs(height - heights[index]!));
  expect(distance).toBeGreaterThan(20);
  expect(Math.max(...steps)).toBeLessThan(distance * 0.6);
  expect(steps.filter((step) => step > 0).length).toBeGreaterThan(5);
  // All rows come and go together, at their full height.
  expect(frames.every(({ shown }) => shown === 0 || shown === rowCount)).toBe(true);
  expect(new Set(frames.flatMap(({ rowHeights }) => rowHeights)).size).toBeLessThanOrEqual(2);
}

test('changes and activity open and close evenly, with every row at its full height', async ({ page }) => {
  await page.goto('/harness.html?state=working&theme=dark&width=rail');
  await expect(page.locator('.lsai-steps-head').first()).toBeVisible();
  await page.evaluate(() => {
    const base = { epoch: 'fixture-epoch', turnId: 'fixture-turn', ts: Date.now() };
    const { dispatch } = window.__lsaiFixture!;
    let seq = 5;
    for (let index = 0; index < 6; index++) {
      const id = `fold-${index}`;
      const view = {
        ...{ id, turnId: 'fixture-turn', tool: 'insert_blocks', title: `Add ${index} blocks`, auto: true },
        ...{
          chatId: 'fixture-chat',
          createdAt: base.ts,
          target: 'Page',
          warnings: [],
          body: { kind: 'text', text: 'New text' },
        },
      };
      dispatch({ ...base, seq: seq++, type: 'approval.request', data: view } as never);
      const data = { id, outcome: 'applied', detail: 'done' };
      dispatch({ ...base, seq: seq++, type: 'approval.resolved', data } as never);
    }
    dispatch({ ...base, seq: seq++, type: 'tool.end', data: { callId: 'read-1', ok: true } } as never);
    dispatch({ ...base, seq: seq++, type: 'turn.end', data: { stopReason: 'end', messageId: 'live-reply' } } as never);
  });
  const run = page.locator('.lsai-run-head').first();
  await expect(run).toContainText('Completed');
  if ((await run.getAttribute('aria-expanded')) === 'false') await run.click();
  const changes = page.locator(at(APPROVAL_CLASS.groupHead)).first();
  await expect(changes).toBeVisible();
  await expect(page.locator(at(APPROVAL_CLASS.group)).first()).toHaveClass(/lsai-collapsed/u);
  await page.waitForTimeout(400);

  for (const _ of ['open', 'close', 'open', 'close'])
    expectSmooth(await foldFrames(changes, at(APPROVAL_CLASS.groupBody), at(APPROVAL_CLASS.card)), 6);

  const activity = page.locator('.lsai-steps-head').first();
  const stepCount = await page.locator('.lsai-steps-body .lsai-step:not(.lsai-as-change)').count();
  for (const _ of ['first', 'second'])
    expectSmooth(await foldFrames(activity, '.lsai-steps-body', '.lsai-step:not(.lsai-as-change)'), stepCount);
});

test('activity folds by mode and keeps pending approvals visible', async ({ page }) => {
  await page.goto('/harness.html?mounted&state=working&receipt&keepOpen');
  const head = page.locator('.lsai-run-head').first();
  const trace = page.locator('.lsai-run-trace').first();
  await expect(trace).toBeVisible();
  await page.getByTitle('Float chat').click();
  await expect(trace).toBeHidden();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await head.click();
  await expect(trace).toBeVisible();
  await head.click();
  await page.getByTitle('Dock chat').click();
  await expect(trace).toBeVisible();
  await page.goto('/harness.html?mounted&state=working&foldFull&expandFloat');
  await expect(trace).toBeHidden();
  await page.getByTitle('Float chat').click();
  await expect(trace).toBeVisible();
  await page.goto('/harness.html?mounted&state=review');
  await expect(trace).toBeHidden();
  await expect(page.locator('.lsai-card').first()).toBeVisible();
});

test('floating Logseq composer fits the app controls in one row', async ({ page }) => {
  await page.setViewportSize({ width: 950, height: 750 });
  await page.goto('/harness.html?mounted&state=empty&mic=blocked');
  await page.getByTitle('Float chat').click();
  const panel = page.locator('#lsai-panel');
  const edge = panel.locator('[data-edge="w"]');
  const handle = (await edge.boundingBox())!;
  const width = (await panel.boundingBox())!.width;
  await edge.hover();
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + width - 528, handle.y + handle.height / 2);
  await page.mouse.up();
  const composer = panel.locator('.lsai-composer');
  await expect(composer.locator('.lsai-send')).toBeDisabled();
  const choices = composer.locator('.lsai-actions .lsai-under');
  await expect(choices).toHaveCSS('border-top-width', '0px');
  const row = (await choices.boundingBox())!;
  await expect(composer.locator('.lsai-web')).toHaveCount(0);
  for (const name of [
    'plus',
    'search-settings',
    'engine',
    'ctx',
    'model',
    'effort',
    'open-settings',
    'dictate',
    'send',
  ]) {
    const control = composer.locator(`.lsai-${name}`);
    await expect(control).toBeInViewport({ ratio: 0.99 });
    const rect = (await control.boundingBox())!;
    expect(Math.abs(rect.y + rect.height / 2 - row.y - row.height / 2)).toBeLessThan(2);
  }
});

test('switching chats preserves the completed receipt position', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=light&reviewHistory=group');
  const log = page.locator('.lsai-log:visible').first();
  const receipt = log.locator('.lsai-run-completed').last();
  await expect(receipt).toBeVisible();
  await log.evaluate((element) => {
    element.prepend(Object.assign(document.createElement('div'), { style: 'min-height:1400px' }));
    element.scrollTop = element.scrollHeight;
  });
  const before = await receipt.boundingBox();
  await page.locator('.lsai-head-new').click();
  await page.getByRole('tab').first().click();
  await expect(receipt).toBeVisible();
  expect(await receipt.boundingBox()).toEqual(before);
  await expect(receipt).toHaveCSS('animation-name', 'none');
});

test('search keeps one rounded border under host input styles', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=wide');
  await page.addStyleTag({
    content: 'input { border: 2px solid red !important; box-shadow: inset 0 0 1px red !important; }',
  });
  const search = page.locator('.lsai-search-input');
  if (!(await search.isVisible())) await page.getByRole('button', { name: 'Show or hide your chats' }).click();
  await search.focus();
  await expect(search).toHaveCSS('border-top-width', '0px');
  await expect(search).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.lsai-search')).toHaveCSS('border-top-width', '1px');
});

test('native tabs keep the docked minimum and show full contrast on hover', async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 600 });
  await page.goto('/harness.html?state=empty&theme=light');
  await page.locator('#lsai-panel').evaluate((panel) => panel.classList.add('lsai-popout'));
  for (let count = 0; count < 9; count++) await page.locator('.lsai-head-new').click();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(10);
  expect(await tabs.evaluateAll((items) => items.every((item) => item.clientWidth >= 142))).toBe(true);
  await tabs.last().hover();
  await expect(page.getByRole('tablist')).toHaveCSS('mask-image', 'none');
});

test('docked tabs keep two short words visible and fade only scrollable edges', async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 600 });
  await page.goto('/harness.html?state=empty&theme=light');
  const row = page.getByRole('tablist');
  await expect(row).toHaveCSS('mask-image', 'none');
  for (let count = 0; count < 9; count++) await page.locator('.lsai-head-new').click();
  const labels = row.locator('.lsai-tab-label');
  await expect(labels).toHaveCount(10);
  expect(await labels.evaluateAll((items) => items.every((item) => item.scrollWidth <= item.clientWidth))).toBe(true);
  await row.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await expect(row).toHaveAttribute('data-more-left', '');
  await expect(row).not.toHaveAttribute('data-more-right');
  await row.evaluate((el) => (el.scrollLeft = 200));
  await expect(row).toHaveAttribute('data-more-right', '');
  await expect(row).toHaveAttribute('data-more-left', '');
  await row.evaluate((el) => (el.scrollLeft = 0));
  await expect(row).not.toHaveAttribute('data-more-left');
  await expect(row).toHaveAttribute('data-more-right', '');
  const left = page.getByRole('button', { name: 'Scroll tabs left' });
  const right = page.getByRole('button', { name: 'Scroll tabs right' });
  await expect(left).toBeHidden();
  await right.click();
  await expect(left).toBeVisible();
  await left.click();
  await expect(left).toBeHidden();
  await row.hover();
  await page.mouse.wheel(0, 100);
  await expect(left).toBeVisible();
  await page.setViewportSize({ width: 2000, height: 600 });
  await expect(row).toHaveCSS('mask-image', 'none');
  await expect(left).toBeHidden();
  await expect(right).toBeHidden();
});

test('tabs keep two neighbors on both sides and center the active tab in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 1250, height: 780 });
  await page.goto('/harness.html?mounted&state=empty');
  await page.getByTitle('Float chat').click();
  for (let count = 0; count < 9; count++) await page.locator('.lsai-head-new').click();
  const tabs = page.getByRole('tab');
  const active = page.getByRole('tab', { selected: true });
  await tabs.nth(5).press('Enter');
  await expect(tabs.nth(5)).toHaveAttribute('aria-selected', 'true');
  const row = page.getByRole('tablist');
  await expect
    .poll(async () => {
      const strip = (await row.boundingBox())!;
      const tab = (await active.boundingBox())!;
      return Math.abs(tab.x + tab.width / 2 - strip.x - strip.width / 2);
    })
    .toBeLessThan(1);
  const edge = page.locator('[data-edge="w"]');
  const handle = (await edge.boundingBox())!;
  await edge.hover();
  await page.mouse.down();
  await page.mouse.move(handle.x - 500, handle.y + handle.height / 2);
  await page.mouse.up();
  for (const index of [3, 4, 5, 6, 7]) await expect(tabs.nth(index)).toBeInViewport({ ratio: 0.99 });
  await active.press('Home');
  await expect(tabs.first()).toBeInViewport({ ratio: 0.99 });
  await active.press('End');
  await expect(tabs.last()).toBeInViewport({ ratio: 0.99 });
});

test('numbered chat tabs follow the keyboard checkbox while the panel is focused', async ({ page }) => {
  await page.goto('/harness.html?state=empty&appShortcut');
  const settings = page.locator('[data-fixture="app-shortcut"]');
  const toggle = settings.getByRole('checkbox', { name: /first nine chat tabs/ });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await settings.evaluate((element) => {
    element.hidden = true;
  });
  await page.locator('.lsai-head-new').click();
  const tabs = page.getByRole('tab');
  await page.locator('.lsai-input:visible').focus();
  await page.keyboard.press('Meta+1');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+2');
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await settings.evaluate((element) => {
    element.hidden = false;
  });
  const modifier = settings.getByRole('combobox', { name: 'Chat tab modifier' });
  await modifier.selectOption('Alt+Shift');
  await settings.evaluate((element) => {
    element.hidden = true;
  });
  await page.locator('.lsai-input:visible').focus();
  await page.keyboard.press('Control+1');
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+Shift+1');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await settings.evaluate((element) => {
    element.hidden = false;
  });
  await toggle.uncheck();
  await expect(modifier).toBeDisabled();
  await expect(modifier).toHaveValue('Alt+Shift');
  await settings.evaluate((element) => {
    element.hidden = true;
  });
  await page.locator('.lsai-input:visible').focus();
  await page.keyboard.press('Alt+Shift+2');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
});

test('app shortcut records, validates, cancels and saves', async ({ page }) => {
  await page.goto('/harness.html?state=empty&appShortcut');
  const host = page.locator('[data-fixture="app-shortcut"]');
  const app = host.locator('[data-key="headingHelperApp"] + section');
  await expect(app.getByRole('checkbox')).toBeVisible();
  await expect(app.getByRole('button', { name: /Record/ })).toHaveCount(0);
  const keys = host.locator('[data-key="headingKeys"] + section');
  const field = (name: string) => keys.getByRole('group', { name });
  const button = (row: string, name: string) => field(row).getByRole('button', { name });
  const record = async (row: string, pressed: string) => {
    await button(row, 'Record').click();
    await page.keyboard.press(pressed);
  };

  const appWindow = 'Show or hide the Logseq AI app';
  await record(appWindow, 'x');
  await expect(field(appWindow)).toContainText('Add Command');
  await page.keyboard.press('Control+Shift+K');
  await button(appWindow, 'Record').click();
  await page.keyboard.press('Escape');
  await button(appWindow, 'Save').click();
  await expect(host).toHaveAttribute('data-saved', 'Control+Shift+K Alt+Shift+Space');
  await expect(field(appWindow)).toContainText('Saved.');

  const voice = 'Open the app with the mic on; again: mic off';
  await record(voice, 'Control+Shift+K');
  await expect(field(voice)).toContainText('"Show or hide the Logseq AI app" already has these keys.');
  await expect(button(voice, 'Save')).toBeDisabled();
  await button(voice, 'Clear').click();
  await button(voice, 'Save').click();
  await expect(host).toHaveAttribute('data-saved', 'Control+Shift+K ');

  const combination = keys.getByRole('checkbox', { name: /Enable combination/ });
  await expect(combination).not.toBeChecked();
  await combination.check();
  await expect(host).toHaveAttribute('data-combination', 'true');
  await expect(host).toHaveAttribute('data-saved', 'Control+Shift+K ');

  await record('New chat', 'Meta+w');
  await expect(field('New chat')).toContainText('"Close tab" already has these keys.');
  await expect(button('New chat', 'Save')).toBeDisabled();
  await record('New chat', 'Control+Shift+J');
  await expect(field('New chat')).toContainText('Shift + J');
  await button('New chat', 'Save').click();
  await expect(host).toHaveAttribute('data-saved-key', 'keyNewChat=Cmd+Shift+J');
  await button('New chat', 'Clear').click();
  await button('New chat', 'Save').click();
  await expect(host).toHaveAttribute('data-saved-key', 'keyNewChat=Off');
  await button('New chat', 'Reset').click();
  await button('New chat', 'Save').click();
  await expect(host).toHaveAttribute('data-saved-key', 'keyNewChat=');
});

for (const { name, state, replyId } of [
  { name: 'a stored reply', state: 'complete', replyId: undefined },
  { name: 'a reply that just ended', state: 'working&receipt=1', replyId: 'live-reply' },
]) {
  test(`${name} branches into a new tab beside the original`, async ({ page }) => {
    await page.goto(`/harness.html?state=${state}&theme=light&width=wide`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    const tabs = page.locator('.lsai-tab');
    const tabCount = await tabs.count();
    const branch = page.getByRole('button', { name: MESSAGE_TEXT.branch }).last();
    await expect(branch).toHaveCSS('opacity', '1');
    await expect(branch).toHaveJSProperty('previousElementSibling', null);
    await branch.focus();
    await page.keyboard.press('Enter');
    await expect(tabs).toHaveCount(tabCount + 1);
    await expect(tabs.last()).toContainText('Branch:');
    await expect(tabs.last()).toHaveClass(new RegExp(TAB_STRIP_CLASS.active));
    const branches = await page.evaluate(() => window.__lsaiFixture?.branches);
    expect(branches).toHaveLength(1);
    if (replyId) expect(branches).toEqual([replyId]);
  });
}

test('a branch that fails says so, opens no tab, and can be tried again', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=light&width=wide&failBranch=1');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const tabCount = await page.locator('.lsai-tab').count();
  const branch = page.getByRole('button', { name: MESSAGE_TEXT.branch });
  await branch.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.lsai-notice')).toContainText('Could not branch this chat: not found');
  await expect(page.locator('.lsai-tab')).toHaveCount(tabCount);
  await expect(branch).toBeEnabled();
});

for (const provider of ['claude', 'codex']) {
  test(`Context saves the ${provider} compact threshold and filters by a project without joining it`, async ({
    page,
  }) => {
    await page.goto('/harness.html?state=empty&projects=app&pdfModels');
    if (provider === 'codex') {
      await page.locator('.lsai-model').click();
      await page.locator('.lsai-pop-item[data-value="codex/default"]').click();
    }
    const context = page.getByRole('button', { name: 'Context' });
    await context.click();
    const compact = page.getByTitle('Auto-compact at');
    await expect(compact).toHaveText('500k tokens');
    await compact.click();
    await page.getByRole('menuitem', { name: '200k tokens' }).click();
    await page.locator('.lsai-search-scope').getByTitle('Projects').click();
    await page.getByRole('menuitem', { name: 'Garden 2027' }).click();
    await expect(page.locator('.lsai-context-pop'), 'a list of choices leaves the window open').toBeVisible();
    await page.keyboard.press('Escape');
    await context.click();
    await expect(compact).toHaveText('200k tokens');
    await page.keyboard.press('Escape');
    await page.locator('.lsai-input').fill('Find the plan');
    await page.keyboard.press('Enter');
    await expect
      .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns[0]))
      .toMatchObject({
        provider,
        options: { compact: '200k' },
        text: expect.stringContaining('project 00000000-0000-4000-8000-000000000600]'),
      });
    expect(await page.evaluate(() => window.__lsaiFixture?.sentTurns[0])).not.toHaveProperty('project');
  });
}

test('source scope follows a question and resets without adding a project', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  const button = page.getByRole('button', { name: 'Context' });
  await button.click();
  const scope = page.locator('.lsai-search-scope');
  const choose = async (field: string, choice: string) => {
    await scope.getByTitle(field).click();
    await page.getByRole('menuitem', { name: choice }).click();
  };
  await expect(scope.getByTitle('Projects')).toBeDisabled();
  await expect(scope.getByTitle('Projects')).toHaveText('All notes');
  const popover = page.locator('.lsai-context-pop');
  expect(await popover.evaluate((root) => root.scrollHeight <= root.clientHeight), 'all of it is in view').toBe(true);
  await choose('Sources', 'Journals');
  await choose('Date field', 'Journal day');
  await scope.getByLabel('From').fill('2026-02-01');
  await scope.getByLabel('Through').fill('2026-02-28');
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName('Context · filtered');
  await expect(button).toHaveClass(/lsai-filtered/);
  await expect(button.locator('span')).toBeHidden();
  const input = page.locator('.lsai-input');
  await input.fill('What changed?');
  await input.press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.at(-1)))
    .toMatchObject({
      text: '[Note search: journals, journal 2026-02-01 to 2026-02-28]\nWhat changed?',
    });
  await button.click();
  await scope.getByRole('button', { name: 'Reset scope' }).click();
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName('Context');
  await expect(button).not.toHaveClass(/lsai-filtered/);
});

test('inline note citations open only a source bound to this answer', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const uuid = '00000000-0000-4000-8000-000000000123';
  await page.evaluate(
    (id) =>
      window.__lsaiFixture?.showMarkdown('Claim [N1]. Missing [N2]. Code `[N1]`.', [
        { uuid: id, label: 'Experiment A' },
      ]),
    uuid,
  );
  const output = page.locator('[data-fixture="markdown"]');
  await expect(output.getByRole('button')).toHaveCount(1);
  await output.getByRole('button', { name: '[1]' }).click();
  expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls)).toEqual([`block ${uuid}`]);
});

test('a citation number takes clicks over its whole height and keeps the line even', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.evaluate(() =>
    window.__lsaiFixture?.showMarkdown('Cited ((00000000-0000-4000-8000-000000000123))\n\nPlain'),
  );
  const output = page.locator('[data-fixture="markdown"]');
  // The panel's styles apply only inside it.
  await output.evaluate((element) => document.querySelector('#lsai-panel')?.append(element));
  const heightOf = async (locator: Locator): Promise<number> => (await locator.boundingBox())?.height ?? 0;
  expect(await heightOf(output.getByRole('button', { name: '[1]' }))).toBeGreaterThan(10);
  const [cited, plain] = [output.getByText('Cited'), output.getByText('Plain')];
  expect(Math.abs((await heightOf(cited)) - (await heightOf(plain)))).toBeLessThan(1);
});

for (const [label, decision] of [
  ["Don't send", 'reject'],
  ['Allow for this chat', 'apply-chat'],
  ['Send', 'apply'],
] as const) {
  test(`the card of an MCP call: ${label}`, async ({ page }) => {
    await page.goto('/harness.html?state=review&mcpCall=1');
    await page.locator('.lsai-card').getByRole('button', { name: label, exact: true }).click();
    expect(await page.evaluate(() => window.__lsaiFixture!.decisions)).toMatchObject([
      { id: 'fixture-approval', decision },
    ]);
  });
}

test('the card of an MCP call with a warning covers that call only', async ({ page }) => {
  await page.goto('/harness.html?state=review&mcpCall=warned');
  const card = page.locator('.lsai-card');
  await expect(card.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Allow for this chat' })).toHaveCount(0);
});

test.describe('Jobs', () => {
  const jobCalls = (page: Page) => page.evaluate(() => window.__lsaiFixture?.jobCalls ?? []);
  const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Jobs' });

  async function openJobs(page: Page, jobs: string): Promise<void> {
    await page.setViewportSize({ width: 620, height: 900 });
    await page.goto(`/harness.html?theme=dark&width=rail&state=complete&jobs=${jobs}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    await page.locator('.lsai-head-jobs').click();
  }

  test('the suitcase counts what is new, and the list says what each job does and did', async ({ page }) => {
    await page.setViewportSize({ width: 620, height: 900 });
    await page.goto('/harness.html?theme=dark&width=rail&state=complete&jobs=full');
    const button = page.getByRole('button', { name: 'Jobs · 1 waits for you · 3 new results' });
    await expect(button).toHaveText('4');
    await button.click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText('Every weekday at 08:00.');
    await expect(dialog).toContainText('When a task becomes Doing.');
    await expect(dialog).toContainText('Paused · It failed 3 times in a row.');
    await expect(dialog.getByRole('button', { name: 'Answer' })).toBeVisible();
    await expect(dialog).toHaveScreenshot('jobs-list.png');
    await dialog.getByText('1 earlier run').click();
    await expect(dialog).toContainText('Skipped · Logseq was closed at that time.');
    await page.keyboard.press('Escape');
    await expect(page.locator('.lsai-jobs-count'), 'only the waiting one is left').toHaveText('1');
  });

  test('a task with #job is listed with its status, and is started, stopped and opened from here', async ({ page }) => {
    await openJobs(page, 'full');
    const tasks = dialogOf(page).locator('section').filter({ hasText: 'Your tasks with #job' });
    await tasks.scrollIntoViewIfNeeded();
    await expect(tasks).toHaveScreenshot('jobs-tasks.png');
    const trip = tasks.getByRole('listitem').filter({ hasText: 'Plan the trip to Lviv' });
    await expect(trip).toContainText('In Review');
    await expect(trip).toContainText('Done · 3 changes · 1 subtask is still open.');

    const notes = tasks.getByRole('listitem').filter({ hasText: 'Sum up the meeting notes' });
    await notes.getByRole('button', { name: 'Run now' }).click();
    await expect(notes).toContainText('Waits for its turn');
    await notes.getByRole('button', { name: 'Stop' }).click();
    await expect(notes).toContainText('Todo');
    await expect(notes.getByRole('button', { name: 'Delete' }), 'it is changed in Logseq').toHaveCount(0);
    const calls = await jobCalls(page);
    expect(calls.map((call) => call.split(' ').slice(0, 2).join(' '))).toEqual(['task run', 'task stop']);
    await notes.getByRole('button', { name: 'Open task' }).click();
    await expect(dialogOf(page), 'the window makes room for the task').toHaveCount(0);
  });

  test('a job can be run, paused, resumed, copied and deleted after a question', async ({ page }) => {
    await openJobs(page, 'full');
    const dialog = dialogOf(page);
    const brief = dialog.getByRole('listitem').filter({ hasText: 'Morning brief' });
    await brief.getByRole('button', { name: 'Run now' }).click();
    await expect(brief).toContainText('Working…');
    await expect(dialog, 'the keyboard stays in the window when its button is gone').toBeFocused();
    await brief.getByRole('button', { name: 'Pause' }).click();
    await expect(brief).toContainText('Paused');
    await brief.getByRole('button', { name: 'Resume' }).click();
    await brief.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Make a copy' }).click();
    await expect(dialog.getByRole('textbox', { name: 'What the AI should do' })).toHaveValue('Write a brief.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await brief.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    await expect(brief).toContainText('Its task, its answers and its chats stay.');
    await brief.getByRole('button', { name: 'Delete' }).click();
    await expect(brief).toHaveCount(0);
    expect((await jobCalls(page)).map((call) => call.split(' ')[0])).toEqual(['run', 'pause', 'resume', 'delete']);
  });

  test('a new job starts from an idea, shows its next runs and is saved', async ({ page }) => {
    await openJobs(page, 'empty');
    const dialog = dialogOf(page);
    await expect(dialog).toContainText('You have no jobs yet.');
    await expect(dialog).toHaveScreenshot('jobs-empty.png');
    await dialog.getByRole('button', { name: 'Weekly review' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Weekly review');
    await expect(dialog).toContainText('Every Friday at 16:00. Next: ');
    await dialog.getByRole('button', { name: 'Monday' }).click();
    await expect(dialog.getByRole('button', { name: 'Monday' })).toBeFocused();
    await expect(dialog).toContainText('Every Monday, Friday at 16:00.');
    await dialog.locator('input[type="time"]').fill('07:30');
    await expect(dialog).toContainText('Every Monday, Friday at 07:30.');
    await dialog.getByTitle('Check every', { exact: true }).click();
    await expect(page.getByRole('menuitem', { name: '1 second', exact: true })).toBeVisible();
    await page.getByRole('menuitem', { name: '1 hour', exact: true }).click();
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog.getByRole('listitem')).toContainText('Every Monday, Friday at 07:30.');
    const [call = ''] = await jobCalls(page);
    expect(JSON.parse(call.slice('create '.length))).toMatchObject({
      name: 'Weekly review',
      checkEverySeconds: 3600,
      start: { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [5, 1], time: '07:30' } },
      ...{ permission: 'read', web: false, place: 'task', onlyAfterChanges: true },
    });
  });

  test('both lists say that they are being read, and nothing jumps when they are there', async ({ page }) => {
    await openJobs(page, 'slow');
    const dialog = dialogOf(page);
    await expect(dialog).toContainText('Reading your jobs…');
    await expect(dialog).toContainText('Your tasks with #job');
    await expect(dialog).toContainText('Looking for your tasks…');
    await expect(dialog.getByRole('button', { name: 'Settings' })).toBeDisabled();
    await expect(dialog).toContainText('Plan the trip to Lviv');
    await expect(dialog.getByRole('status')).toHaveCount(0);
  });

  test('the settings of tasks with #job are saved at once, and warn about web search', async ({ page }) => {
    await openJobs(page, 'full');
    const dialog = dialogOf(page);
    const tasks = dialog.locator('section').filter({ hasText: 'Your tasks with #job' });
    const settings = tasks.getByRole('button', { name: 'Settings' });
    await page.setViewportSize({ width: 620, height: 1300 });
    await settings.click();
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    await expect(settings, 'the keyboard stays on it').toBeFocused();
    for (const kind of ['Add', 'Edit']) {
      await tasks.getByTitle(kind, { exact: true }).click();
      await page.getByRole('menuitem', { name: 'Allow' }).click();
    }

    await expect(tasks).not.toContainText('could trick the AI');
    await tasks.getByRole('switch', { name: 'Web search' }).click();
    await expect(tasks).toContainText('could trick the AI');
    await tasks.getByRole('switch', { name: 'Write results under the task' }).click();
    const limit = tasks.getByRole('spinbutton', { name: 'Most runs of one task a day' });
    await limit.fill('17');
    await limit.press('Enter');
    await tasks.scrollIntoViewIfNeeded();
    await expect(tasks).toHaveScreenshot('jobs-task-settings.png');

    const call = (await jobCalls(page)).at(-1) ?? '';
    expect(JSON.parse(call.slice('rules '.length))).toEqual({
      allow: { writes: true, edits: true, deletes: false },
      ...{ web: true, model: null, maxPerDay: 17, savesResult: false },
    });
    await limit.fill('12');
    await tasks.getByRole('checkbox', { name: 'Unlimited' }).check();
    await expect(limit).toBeDisabled();
    expect(JSON.parse(((await jobCalls(page)).at(-1) ?? '').slice('rules '.length)).maxPerDay).toBe('unlimited');
    await tasks.getByRole('checkbox', { name: 'Unlimited' }).uncheck();
    await expect(limit).toHaveValue('20');
    await tasks.getByTitle('Model', { exact: true }).click();
    await page.getByRole('menuitem', { name: 'gemma4:12b' }).click();
    expect(JSON.parse(((await jobCalls(page)).at(-1) ?? '').slice('rules '.length)).model.model).toBe('gemma4:12b');
    await settings.click();
    await expect(tasks.getByRole('switch')).toHaveCount(0);
  });

  test('a saved fixed rule is kept until explicitly replaced', async ({ page }) => {
    await openJobs(page, 'full');
    const dialog = dialogOf(page);
    const plan = dialog.getByRole('listitem').filter({ hasText: 'Plan started tasks' });
    await plan.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(dialog.getByTitle('Starts', { exact: true })).toContainText('Saved rule');
    await expect(dialog).toContainText('When a task becomes Doing.');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(plan).toContainText('When a task becomes Doing.');
    await plan.getByRole('button', { name: 'Edit', exact: true }).click();
    await dialog.getByRole('button', { name: 'Replace with a custom rule' }).click();
    await dialog.getByRole('textbox', { name: 'Describe when to run' }).fill('when a #Client task is finished');
    await dialog.getByRole('button', { name: 'Generate rule' }).click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(plan).toContainText('When a task with #Client becomes Done.');
  });

  test('refine a template into a page rule and save it without opening the code', async ({ page }) => {
    await openJobs(page, 'empty');
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'Sum up a finished task' }).click();
    const words = dialog.getByRole('textbox', { name: 'Refine the rule' });
    const update = dialog.getByRole('button', { name: 'Update rule' });
    await expect(dialog).toContainText('Per block · When a task becomes Done.');
    await expect(dialog.getByTitle('Answer goes')).toContainText('Under the matching block');
    await expect(dialog).toContainText('The matching block is included.');
    await words.fill('Only #Client tasks');
    await expect(dialog.getByRole('button', { name: /^Try it on/ })).toBeDisabled();
    await update.click();
    await expect(dialog).toContainText('Per block · When a task with #Client becomes Done.');
    await words.fill('Run for the whole page');
    await update.click();
    await expect(dialog).toContainText('Per page · When a page has a completed #Client task.');
    await expect(dialog.getByTitle('Answer goes')).toContainText('On the matching page');
    await expect(dialog).toContainText('The matching page is included.');
    await expect(dialog.getByTitle('Run for', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('textbox', { name: 'Rule code' })).toHaveCount(0);
    await dialog.getByRole('button', { name: /^Try it on/ }).click();
    await expect(dialog).toContainText('This page matches.');
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog.getByRole('listitem')).toContainText('When a page has a completed #Client task.');
    const call = (await jobCalls(page)).at(-1) ?? '';
    expect(JSON.parse(call.slice('create '.length))).toMatchObject({
      start: { on: 'change', rule: { on: 'code', per: 'page', code: expect.stringContaining('page.blocks.some') } },
    });
    await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: 'Rule code' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'View or edit code' }).click();
    const scope = dialog.getByTitle('Run for', { exact: true });
    await expect(scope).toContainText('The whole page');
    await scope.click();
    await page.getByRole('menuitem', { name: 'Each changed block' }).click();
    await expect(dialog).not.toContainText('When a page has a completed #Client task.');
    await expect(dialog).toContainText('Custom rule for each changed block.');
  });

  test('a generated rule can be tested and edited as code', async ({ page }) => {
    await openJobs(page, 'empty');
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'New job' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Client report');
    await dialog.getByRole('textbox', { name: 'What the AI should do' }).fill('Write the report.');
    const starts = dialog.getByTitle('Starts', { exact: true });
    await expect(starts).toContainText('Custom rule');
    await expect(dialog.getByRole('button', { name: 'Generate rule' })).toBeDisabled();
    await expect(dialog.getByRole('textbox', { name: 'Rule code' })).toHaveCount(0);
    await expect(dialog).toContainText('Opus receives only your description');
    const words = dialog.getByRole('textbox', { name: 'Describe when to run' });
    await words.fill('something vague');
    await starts.click();
    await expect(page.getByRole('menuitem')).toHaveCount(3);
    await page.getByRole('menuitem', { name: 'On a schedule' }).click();
    await expect(words).toHaveCount(0);
    await starts.click();
    await page.getByRole('menuitem', { name: 'Custom rule' }).click();
    await expect(words).toHaveValue('something vague');
    await dialog.getByRole('button', { name: 'Generate rule' }).click();
    await expect(dialog).toContainText('Say which notes to watch.');
    await words.fill('when a task with #Client is done');
    await expect(dialog, 'it was about the words before').not.toContainText('Say which notes to watch.');
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog, 'words alone start nothing').toContainText('Generate or update the rule before saving');
    const body = dialog.locator('.lsai-modal-body');
    await body.evaluate((element) => element.scrollTo(0, 0));
    await expect(dialog).toHaveScreenshot('jobs-form-generate.png');
    await dialog.getByRole('button', { name: 'Generate rule' }).click();
    await expect(dialog).toContainText('When a task with #Client becomes Done.');
    await expect(dialog, 'the problem is gone').not.toContainText('Generate or update the rule before saving');
    await expect(dialog.getByRole('button', { name: 'Update rule' })).toBeVisible();
    await dialog.getByRole('button', { name: /^Try it on/ }).click();
    await expect(dialog).toContainText('2 of 14 blocks match. “Baxter report”');
    const code = dialog.getByRole('textbox', { name: 'Rule code' });
    await expect(code).toHaveCount(0);
    await expect(dialog.getByTitle('Run for', { exact: true })).toHaveCount(0);
    await body.evaluate((element) => element.scrollTo(0, 380));
    await expect(dialog).toHaveScreenshot('jobs-form-rule.png');
    await dialog.getByRole('button', { name: 'View or edit code' }).click();
    await expect(dialog.getByTitle('Run for', { exact: true })).toContainText('Each changed block');
    await code.fill('note.status === "Done" && nte.text');
    await expect(dialog).not.toContainText('Baxter report');
    await expect(dialog).toContainText('Line 1: there is no “nte”.');
    await expect(dialog.getByRole('button', { name: /^Try it on/ })).toBeDisabled();
    await code.fill('note.status === "Done"');
    await expect(dialog).toContainText('Custom rule for each changed block.');
    const changeNotes = dialog.getByRole('switch', { name: 'Change notes' });
    await changeNotes.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const before = await body.evaluate((element) => element.scrollTop);
    expect(before).toBeGreaterThan(0);
    await changeNotes.click();
    await expect(changeNotes).toBeFocused();
    expect(await body.evaluate((element) => element.scrollTop)).toBe(before);
    await changeNotes.click();
    expect(await body.evaluate((element) => element.scrollTop)).toBe(before);
    await changeNotes.click();
    await dialog.getByTitle('Edit', { exact: true }).click();
    await page.getByRole('menuitem', { name: 'Allow' }).click();
    await body.evaluate((element) => element.scrollTo(0, 380));
    await expect(dialog).toHaveScreenshot('jobs-form-note.png');
    await body.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    // Logseq themes can replace the native checkbox with a white square.
    await page.addStyleTag({ content: 'input[type="checkbox"] { appearance: none; background: white; }' });
    await expect(dialog).toHaveScreenshot('jobs-form-end.png');
    await dialog.getByText('Unlimited', { exact: true }).click();
    await expect(dialog.getByRole('checkbox', { name: 'Unlimited' })).toBeChecked();
    await expect(dialog.getByRole('spinbutton', { name: 'Most runs a day' })).toBeDisabled();
    await dialog.getByTitle('Answer goes').click();
    await page.getByRole('menuitem', { name: 'Under the matching block' }).click();
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog.getByRole('listitem')).toContainText('Waits for a note');
    const call = (await jobCalls(page)).at(-1) ?? '';
    expect(JSON.parse(call.slice('create '.length))).toMatchObject({
      start: { on: 'change', rule: { on: 'code', per: 'note', code: 'note.status === "Done"' } },
      ...{ permission: 'change', maxPerDay: 'unlimited', allow: { writes: false, edits: true, deletes: false } },
    });
  });

  test('a problem is shown in the form, and an unsaved form comes back', async ({ page }) => {
    await openJobs(page, 'empty');
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'New job' }).click();
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog).toContainText('Describe when to run and select');
    await dialog.getByRole('button', { name: 'Write code myself' }).click();
    await dialog.getByRole('textbox', { name: 'Rule code' }).fill('note.status === "Done"');
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog).toContainText('Give the job a name');
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Refused');
    await dialog.getByRole('textbox', { name: 'What the AI should do' }).fill('Read the garden page.');
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog).toContainText('There is no page "Garden" in this graph.');
    await page.keyboard.press('Escape');
    await page.locator('.lsai-head-jobs').click();
    await expect(dialog).toContainText('This is the job you did not save last time.');
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Refused');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toContainText('You have no jobs yet.');
  });

  test('an Orchestrator from before jobs is named as the reason', async ({ page }) => {
    await openJobs(page, 'old');
    await expect(dialogOf(page)).toContainText('Not found');
    await expect(dialogOf(page)).toContainText('Your tasks could not be read.');
  });
});

test('The terms can only be accepted, or the plugin deleted', async ({ page }) => {
  await page.goto('/harness.html?state=empty&mounted&terms=on');
  const dialog = page.getByRole('dialog', { name: 'Plugin terms' });
  const html = page.locator('html');
  await expect(page.locator('#lsai-panel')).toHaveCSS('position', 'fixed');
  await expect(html).not.toHaveClass(/lsai-open-right/);
  await expect(dialog).toContainText('medical, legal or other regulated records');
  await expect(dialog).toContainText('A bug in the plugin');
  await dialog.getByRole('button', { name: 'Read the full disclaimer' }).click();
  await expect(html).toHaveAttribute('data-terms-link', 'https://github.com/Satoriq/logseq-agent-harness#disclaimer');
  await expect(dialog.getByRole('button')).toHaveText(['Read the full disclaimer', 'Delete plugin', 'I accept']);
  await page.keyboard.press('Escape');
  await page.locator('.lsai-modal-wrap').click({ position: { x: 3, y: 3 } });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete plugin' }).click();
  await expect(html).toHaveAttribute('data-terms-deleted', 'yes');
  await expect(html).not.toHaveAttribute('data-terms-accepted');
  await dialog.getByRole('button', { name: 'I accept' }).click();
  await expect(dialog).toBeHidden();
  await expect(html).toHaveAttribute('data-terms-accepted', 'yes');
  await expect(page.locator('#lsai-panel')).toHaveCount(0);
  await expect(html).toHaveAttribute('data-terms-record', /regulated records/);
});

test('Separate app terms can be hidden without accepting or uninstalling', async ({ page }) => {
  await page.goto('/harness.html?state=empty&mounted&terms=app');
  const dialog = page.getByRole('dialog', { name: 'Plugin terms' });
  const html = page.locator('html');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(html).toHaveAttribute('data-terms-hidden', 'yes');
  await expect(html).not.toHaveAttribute('data-terms-accepted');
  await expect(html).not.toHaveAttribute('data-terms-deleted');
  await dialog.getByRole('button', { name: 'I accept' }).click();
  await expect(html).toHaveAttribute('data-terms-record', 'app');
  await expect(dialog).toBeHidden();
});

test('An acceptance that could not be saved does not count', async ({ page }) => {
  await page.goto('/harness.html?state=empty&mounted&terms=unsaved');
  const dialog = page.getByRole('dialog', { name: 'Plugin terms' });
  await dialog.getByRole('button', { name: 'I accept' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-terms-unsaved', 'yes');
  await expect(dialog).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-terms-accepted');
});

for (const failed of [false, true]) {
  test(`Codex Compact now reports ${failed ? 'failure' : 'completion'} in Context`, async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 800 });
    await page.goto('/harness.html?state=complete&theme=light&width=wide&pdfModels' + (failed ? '&compactError' : ''));
    await page.locator('.lsai-model').click();
    await page.locator('.lsai-pop-item[data-value="codex/default"]').click();
    await page.getByRole('button', { name: 'Context', exact: true }).click();
    const pop = page.locator('.lsai-context-pop');
    if (!failed) await expect(pop).toHaveScreenshot('codex-context.png', { animations: 'disabled' });
    const compact = pop.getByRole('button', { name: 'Compact now' });
    await compact.click();
    await expect(pop.getByRole('status')).toHaveText(
      failed ? 'Codex could not compact this chat.' : 'Conversation compacted.',
    );
    await expect(compact).toBeEnabled();
    await expect(page.locator('html')).toHaveAttribute('data-compacted', /"provider":"codex","model":"default"/);
  });
}

test('consecutive actions share a row and failures stay visible', async ({ page }) => {
  await page.goto('/harness.html?state=working&repeats');
  const rows = page.locator('.lsai-step:visible .lsai-step-text');
  await expect(rows).toHaveText([
    'a block (2)',
    'pages (2)',
    'a block',
    'a block: failed',
    'doing, todo, in-review, backlog tasks',
    'pages "One", "Two"',
    'a block (5)',
    'pages "Three", "Four", "Five"',
    'your notes for "picture of a woman", "female portrait", "lady smiling in photo"',
    'references',
    'your notes for "female portrait"',
    'todo tasks',
    'page "One"',
  ]);
  await expect(page.locator('.lsai-steps-head')).toContainText('27 actions');
});

test('the no speech notice clears after 30 seconds', async ({ page }) => {
  await page.clock.install();
  await page.goto('/harness.html?state=empty&mic=blocked');
  await page.evaluate(() => {
    Object.defineProperty(OfflineAudioContext.prototype, 'decodeAudioData', {
      value: async () => {
        const audio = new AudioBuffer({ length: 16000, sampleRate: 16000 });
        audio.getChannelData(0).fill(0.05);
        return audio;
      },
    });
  });
  const mic = page.locator('.lsai-dictate');
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await mic.click();
  const notice = page.getByText(/No speech was recognized/);
  await expect(notice).toBeVisible();
  await page.clock.fastForward(29000);
  await expect(notice).toBeVisible();
  await page.clock.fastForward(1100);
  await expect(notice).toHaveCount(0);
});

test('Save anyway reviews only the selected chat and Dismiss never starts another save', async ({ page }) => {
  await page.goto('/harness.html?state=empty&unsaved&batch');
  const warning = page.getByRole('region', { name: 'Chat not saved' });
  await expect(warning).toContainText('banned word');
  await warning.getByRole('combobox').selectOption({ label: 'Trips' });
  await warning.getByRole('button', { name: 'Save anyway' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-review-chat', 'second');
  await expect(warning.getByRole('option')).toHaveCount(1);
  await warning.getByRole('button', { name: 'Dismiss' }).click();
  await expect(warning).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-review-chat', 'second');
});

test('Save anyway stays available if review fails and closes when the review opens', async ({ page }) => {
  await page.goto('/harness.html?state=empty&unsaved&failed');
  const save = page.getByRole('button', { name: 'Save anyway' });
  await save.click();
  await expect(page.getByText('Reopen the original graph to save this chat.')).toBeVisible();
  await expect(save).toBeEnabled();
  await page.goto('/harness.html?state=empty&unsaved');
  await save.click();
  await expect(page.locator('html')).toHaveAttribute('data-review-chat', 'first');
  await expect(save).toBeHidden();
});

for (const choice of ['Yes', 'No', 'Ask']) {
  test(`deleting an Orchestrator chat in the sidebar respects the archive choice (${choice})`, async ({ page }) => {
    await page.goto('/harness.html?state=complete&deleteArchive=' + choice);
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-ui-ready', 'true');
    await page.locator('.lsai-side-toggle').click();
    await page.getByTitle('Delete this chat', { exact: true }).click();
    const checkbox = page.getByRole('checkbox', { name: 'Also delete the archive' });
    if (choice === 'Ask') {
      await expect(checkbox).toBeChecked();
      await checkbox.uncheck();
    } else {
      await expect(checkbox).toHaveCount(0);
    }
    await expect(html).not.toHaveAttribute('data-chat-deletion');
    await page.locator('.lsai-chat-delete').click();
    const action = choice === 'Yes' ? 'delete' : 'delete-keep-archive';
    await expect(html).toHaveAttribute('data-chat-deletion', 'POST /v1/chats/fixture-chat/' + action);
    if (choice === 'Ask') await expect(html).toHaveAttribute('data-archive-choice', 'false');
    else await expect(html).not.toHaveAttribute('data-archive-choice');
  });
}

test('chat shortcuts protect against closing Logseq after focus loss without acting on an unfocused chat', async ({
  page,
}) => {
  await page.goto('/harness.html?state=empty');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-head-new').click();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  const results = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('#lsai-panel')!;
    const editor = document.createElement('textarea');
    document.body.append(editor);
    let received = 0;
    editor.addEventListener('keydown', () => received++);
    const press = (code: string, extra: KeyboardEventInit = {}) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          code,
          metaKey: true,
          bubbles: true,
          cancelable: true,
          ...extra,
        }),
      );
    editor.focus();
    const editorClose = press('KeyW');
    const editorQuit = press('KeyQ');
    const editorControl = press('KeyW', { ctrlKey: true, metaKey: false });
    const pluginPresses = received;
    const unrelated = press('KeyE');
    const modified = press('KeyW', { shiftKey: true });
    panel.focus();
    panel.blur();
    const lost = ['KeyT', 'KeyQ', 'KeyW', 'KeyE', 'KeyM'].map((code) => press(code));
    panel.focus();
    let reachedHost = false;
    document.addEventListener(
      'keydown',
      () => {
        reachedHost = true;
      },
      { capture: true, once: true },
    );
    const repeat = press('KeyW', { repeat: true });
    if (reachedHost) throw new Error('Focused AI shortcut reached the host');
    editor.focus();
    panel.style.display = 'none';
    const hidden = press('KeyW');
    panel.style.removeProperty('display');
    return { editorClose, editorQuit, editorControl, pluginPresses, unrelated, modified, lost, repeat, hidden };
  });
  expect(results).toEqual({
    editorClose: false,
    editorQuit: false,
    editorControl: false,
    pluginPresses: 3,
    unrelated: true,
    modified: true,
    lost: [true, false, false, true, true],
    repeat: false,
    hidden: false,
  });
  await expect(tabs).toHaveCount(2);
  await page.locator('.lsai-input:visible').focus();
  await page.keyboard.press('Meta+w');
  await expect(tabs).toHaveCount(1);
});

test('cleared and reassigned chat shortcuts keep the Logseq window protected', async ({ page }) => {
  await page.goto('/harness.html?state=empty&customClose');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-head-new').click();
  expect(
    await page.evaluate(() => {
      const editor = document.createElement('textarea');
      document.body.append(editor);
      editor.focus();
      return ['KeyQ', 'KeyW'].map((code) =>
        editor.dispatchEvent(new KeyboardEvent('keydown', { code, metaKey: true, bubbles: true, cancelable: true })),
      );
    }),
  ).toEqual([false, false]);
  await page.locator('.lsai-input:visible').focus();
  await page.keyboard.press('Meta+j');
  await expect(page.getByRole('tab')).toHaveCount(1);
});

test('docked and floating chat use their own fonts and sizes', async ({ page }) => {
  await page.goto('/harness.html?mounted&state=complete&fonts');
  const input = page.locator('.lsai-composer .lsai-input');
  await expect(input).toHaveCSS('font-family', 'serif');
  await expect(input).toHaveCSS('font-size', '18px');
  await expect(page.locator('.lsai-answer .lsai-body').first()).toHaveCSS('font-size', '18px');
  await page.getByTitle('Float chat').click();
  await expect(input).toHaveCSS('font-family', 'monospace');
  await expect(input).toHaveCSS('font-size', '21px');
  await expect(page.locator('.lsai-tab').first()).toHaveCSS('font-size', '12px');
  await expect(page.locator('.lsai-answer .lsai-body').first()).toHaveCSS('font-size', '21px');
});

test('the app and pop-out use full-height controls and independent sizes', async ({ page }) => {
  await page.goto('/harness.html?state=empty&fonts');
  await page.locator('#lsai-panel').evaluate((root) => {
    root.className = 'lsai-popout';
  });
  await expect(page.locator('.lsai-head')).toHaveCSS('height', '52px');
  await expect(page.locator('.lsai-tabs')).toHaveCSS('height', '41px');
  await expect(page.locator('.lsai-tab')).toHaveCSS('font-size', '15px');
  await expect(page.locator('.lsai-input')).toHaveCSS('font-size', '16px');
});

test('Continue folds in the + menu and sends only the chosen backup settings', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&pdfModels');
  await page.locator('.lsai-plus').click();
  const fold = page.getByRole('menuitem', { name: /^Continue/ });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await fold.click();
  const enable = page.getByRole('menuitemcheckbox', { name: /Enable continue mode/ });
  await expect(enable).not.toBeChecked();
  await expect(page.getByLabel('Codex model')).toBeDisabled();
  await enable.click();
  await page.getByRole('menuitemcheckbox', { name: /Use second provider/ }).click();
  await expect(page.getByLabel('Codex model')).toHaveText('Codex default');
  const share = page.getByRole('menuitemcheckbox', { name: /Pass current chat context/ });
  await expect(share).not.toBeChecked();
  await share.click();
  await expect(page.locator('.lsai-pop')).toHaveScreenshot('continue-menu.png');
  await fold.click();
  await expect(share).toBeHidden();
  await page.keyboard.press('Escape');
  await page.locator('.lsai-input').fill('Finish my tasks');
  await page.locator('.lsai-input').press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.at(-1)))
    .toMatchObject({
      provider: 'claude',
      continueMode: { second: { provider: 'codex', model: 'default', effort: 'auto', shareContext: true } },
    });
});

test('Continue lets a different model check the progress, and goes back to the current one', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&pdfModels');
  await page.locator('.lsai-plus').click();
  await page.getByRole('menuitem', { name: /^Continue/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /Enable continue mode/ }).click();
  const who = page.getByLabel('Who checks progress');
  await expect(who).toHaveText('Current model');
  await expect(page.getByLabel('Codex check model')).toHaveCount(0);
  await who.click();
  await page.getByRole('menuitem', { name: 'Different model (Codex)' }).click();
  await expect(who).toHaveText('Different model (Codex)');
  await expect(who).toBeFocused();
  await expect(page.getByLabel('Codex check model')).toHaveText('Codex default');
  await expect(page.locator('.lsai-pop')).toHaveScreenshot('continue-checker.png');
  const send = async (text: string) => {
    await page.keyboard.press('Escape');
    await page.locator('.lsai-input').fill(text);
    await page.locator('.lsai-input').press('Enter');
    return expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.at(-1)?.continueMode));
  };
  (await send('Finish my tasks')).toEqual({ checker: { provider: 'codex', model: 'default', effort: 'auto' } });
  await page.locator('.lsai-plus').click();
  await who.click();
  await page.getByRole('menuitem', { name: 'Current model' }).click();
  await expect(page.getByLabel('Codex check model')).toHaveCount(0);
  (await send('And these')).toEqual({});
});

test('Codex Continue uses Claude effort and keeps history private by default', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&pdfModels');
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="codex/default"]').click();
  await page.locator('.lsai-plus').click();
  await page.getByRole('menuitem', { name: /^Continue/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /Enable continue mode/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /Use second provider/ }).click();
  await expect(page.getByLabel('Claude model')).toHaveText('Opus');
  await page.getByLabel('Second provider effort').click();
  await page.getByRole('menuitem', { name: 'High', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('.lsai-input').fill('Finish my tasks');
  await page.locator('.lsai-input').press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.at(-1)))
    .toMatchObject({
      provider: 'codex',
      continueMode: { second: { provider: 'claude', model: 'opus', effort: 'high', shareContext: false } },
    });
});

test('Continue activity keeps the icon and all four counts visible', async ({ page }) => {
  await page.clock.install();
  await page.goto('/harness.html?state=complete&theme=light&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const button = page.locator('.lsai-continuous');
  const header = page.locator('.lsai-head');
  const height = await header.evaluate((element) => element.offsetHeight);
  await expect(button.locator('svg')).toBeVisible();
  await expect(button.locator('span')).toHaveText(['0', '0', '0', '0']);

  await page.evaluate(() => {
    window.__lsaiFixture!.continueChats = [{ id: 'work', title: 'Work', state: 'running', summary: 'Reading' }];
  });
  await page.clock.runFor(3100);
  await expect(button).toBeVisible();
  await expect(button.locator('span')).toHaveText(['0', '0', '1', '0']);
  await expect(button.locator('[data-state="running"]')).toHaveCSS('animation-name', 'none');
  await expect(button).toHaveCSS('padding-left', '7px');
  await expect(button).toHaveAttribute(
    'title',
    'Continue activity · Needs attention 0 · Errors and banned words 0 · Running 1 · Finished 0',
  );
  await expect(header).toHaveJSProperty('offsetHeight', height);
  await button.click();
  const list = page.locator('.lsai-continuous-list');
  await expect(list).toBeVisible();

  await page.evaluate(() => {
    window.__lsaiFixture!.continueChats = [];
  });
  await page.clock.runFor(3100);
  await expect(button.locator('span')).toHaveText(['0', '0', '0', '0']);
  await expect(list).toContainText('No Continue chats');
});

test('Continue activity groups all chats and flags limits', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=rail&continuous');
  const button = page.locator('.lsai-continuous');
  await expect(button).toHaveAttribute('title', /Limits hit/);
  await button.click();
  const list = page.locator('.lsai-continuous-list');
  await expect(list.locator('button strong')).toHaveText(['Missing input', 'Project work', 'Done']);
  await expect(page.locator('.lsai-pop')).toHaveScreenshot('continue-activity.png', { animations: 'disabled' });
  await list.getByText('Project work').click();
  await expect(list).toBeHidden();
});

test('the effort menu marks Ultracode as an experimental integration', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-effort').click();
  const row = page.locator('.lsai-pop-item[data-value="ultracode"]');
  await expect(row.locator('.lsai-menu-row-name')).toHaveText('Ultracode');
  await expect(row.locator('.lsai-menu-row-detail')).toHaveText('Experimental integration');

  const help = page.locator('.lsai-menu-help');
  await expect(help).toHaveCount(1);
  await expect(help).toHaveAttribute('target', '_blank');
  await expect(help).toHaveAttribute('href', /#ultracode-experimental$/);
  // The arrow keys reach it, and a click on it doesn't pick Ultracode.
  await row.focus();
  await page.keyboard.press('ArrowDown');
  await expect(help).toBeFocused();
  await help.evaluate((link) => link.addEventListener('click', (event) => event.preventDefault()));
  await help.click();
  await expect(page.locator('.lsai-effort')).not.toHaveAttribute('data-value', 'ultracode');
  await expect(page.locator('.lsai-pop')).toBeVisible();
});

test('Continue demo counts statuses, scrolls and opens the selected conversation', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 740 });
  await page.goto('/harness.html?state=complete&theme=dark&width=rail&continuous=demo');
  const button = page.locator('.lsai-continuous');
  await expect(button.locator('span')).toHaveText(['3', '1', '2', '3']);
  await button.click();
  const list = page.locator('.lsai-continuous-list');
  await expect(list.locator('button')).toHaveCount(9);
  expect(
    await list.evaluate((el) => el.scrollHeight > el.clientHeight && el.clientHeight <= window.innerHeight * 0.75),
  ).toBe(true);
  await list.getByText('Monthly summary').click();
  await expect(page.locator('.lsai-answer').filter({ hasText: 'Summarized four weekly reports.' })).toBeVisible();
});

async function expectWheelScrolls(page: Page, box: Locator): Promise<void> {
  await box.evaluate((element) => (element.scrollTop = 0));
  await box.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
}

test('a long text in a form of the panel scrolls with the wheel', async ({ page }) => {
  await page.setViewportSize({ width: 950, height: 820 });
  await page.goto('/harness.html?theme=dark&width=rail&state=complete&jobs=full');
  await page.locator('.lsai-head-jobs').click();
  await page.locator('.lsai-jobs').getByRole('button', { name: 'New job' }).click();
  const box = page.getByRole('textbox', { name: 'What the AI should do' });
  await box.fill('A long line of the job.\n'.repeat(80));
  await expectWheelScrolls(page, box);
});

test('prompt editor saves global and individual jobs separately and cancels edits', async ({ page }) => {
  await page.setViewportSize({ width: 950, height: 820 });
  await page.goto('/harness.html?theme=dark&width=rail&state=complete&jobs=full');
  await page.locator('.lsai-head-jobs').click();
  const editor = page.locator('dialog.lsai-mode-prompt');
  const box = editor.getByRole('textbox');
  const global = page.getByRole('button', { name: 'Edit prompt for all jobs' }).first();
  const single = page.getByRole('button', { name: 'Edit prompt', exact: true }).first();
  await global.click();
  await expect(box).toHaveValue('Default jobs');
  await box.fill('A long line of the prompt.\n'.repeat(80));
  await expectWheelScrolls(page, box);
  await box.fill('Shared');
  await editor.getByText('Save').click();
  await single.click();
  await expect(box).toHaveValue('Write a brief.');
  await box.fill('One job');
  await editor.getByText('Save').click();
  await single.click();
  await expect(box).toHaveValue('One job');
  await box.fill('Discard');
  await editor.getByText('Cancel').click();
  await global.click();
  await expect(box).toHaveValue('Shared');
  await box.press('Escape');
  await single.click();
  await expect(box).toHaveValue('One job');
});

test('prompt editor opens from Kraken, Goal and Continue without sending', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  const editor = page.locator('dialog.lsai-mode-prompt');
  const box = editor.getByRole('textbox');
  await page.locator('.lsai-search-settings').click();
  await page.getByRole('switch', { name: 'Separate search agent' }).click();
  await page.getByRole('button', { name: 'Edit prompt' }).click();
  await expect(box).toHaveValue('Default kraken');
  await box.press('Escape');
  await expect(page.getByRole('dialog', { name: SEARCH_SETTINGS_TEXT.title })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.lsai-plus').click();
  await page.getByTitle('Edit Goal prompt').click({ timeout: 3000 });
  await expect(box).toHaveValue('Default goal');
  await box.fill('Unsaved goal');
  await editor.click({ position: { x: 12, y: 12 } });
  await expect(box).toHaveValue('Unsaved goal');
  await page.mouse.click(2, 2);
  await expect(editor).toHaveCount(0);
  await page.locator('.lsai-plus').click();
  await page.getByTitle('Edit Goal prompt').click();
  await expect(box).toHaveValue('Default goal');
  await box.press('Escape');
  await page.locator('.lsai-plus').click();
  await page.getByRole('menuitem', { name: /^Continue/ }).click();
  await page.getByTitle('Edit Continue prompt').click();
  await expect(box).toHaveValue('Default continue');
  const initialHeight = await editor.evaluate((element) => element.offsetHeight);
  await box.fill('A long prompt line.\n'.repeat(60));
  expect(await editor.evaluate((element) => element.offsetHeight)).toBeGreaterThan(initialHeight);
  await expect(editor.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  await editor.getByRole('button', { name: 'Close prompt editor' }).click();
  await expect(editor).toHaveCount(0);
});

test('@ai prompt editor in plugin settings saves, reopens and resets the note instructions', async ({ page }) => {
  await page.goto('/harness.html?state=empty&appShortcut');
  const edit = page.locator('[data-key="headingWorker"] + button');
  const editor = page.locator('dialog.lsai-mode-prompt');
  const text = editor.getByRole('textbox');
  await edit.click();
  await expect(text).toHaveValue(/@ai note question/);
  await text.fill('Reply in a single sentence.');
  await editor.getByText('Save').click();
  await edit.click();
  await expect(text).toHaveValue('Reply in a single sentence.');
  await text.fill('');
  await editor.getByText('Save').click();
  await edit.click();
  await expect(text).toHaveValue(/@ai note question/);
  await editor.getByText('Cancel').click();
  await expect(editor).toHaveCount(0);
});

test('Demo graph shows sample Continue chats without a live turn', async ({ page }) => {
  await page.goto('/harness.html?state=complete&graph=Demo');
  const button = page.locator('.lsai-continuous');
  await expect(button.locator('span')).toHaveText(['3', '1', '2', '3']);
  const colors = await button.locator('span').evaluateAll((items) => items.map((item) => getComputedStyle(item).color));
  expect(new Set(colors).size).toBe(4);
  await expect(button.locator('[data-state="running"]')).toHaveCSS('animation-name', 'none');
  await button.click();
  const list = page.locator('.lsai-continuous-list');
  await expect(list.locator('button')).toHaveCount(9);
  await list.getByText('Monthly summary').click();
  await expect(list.getByText(/You · Combine the weekly reports/)).toBeVisible();
});
