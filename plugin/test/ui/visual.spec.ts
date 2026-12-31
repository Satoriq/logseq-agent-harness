import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { MARKDOWN_SAMPLE } from './markdown-sample.ts';
import {
  PANEL_MOUNT_CLASS,
  PANEL_MOUNT_ROLE,
  PANEL_MOUNT_TEXT,
  panelSideClass,
} from '../../src/app/panel-mount/panel-mount-constants.ts';
import { KRAKEN_SETTINGS_TEXT } from '../../src/chat/kraken-settings-dialog/kraken-settings-dialog-constants.ts';
import { CHAT_OPTIONS_TEXT } from '../../src/chat/chat-options-dialog-constants.ts';
import { TAB_STRIP_CLASS, TAB_STRIP_TEXT } from '../../src/panel/tab-strip/tab-strip-constants.ts';
import { classNames } from '../../src/shared/dom/class-names.ts';
import { INBOX_CLASS, jobStateClass } from '../../src/chat/inbox-view/inbox-view-constants.ts';
import { APPROVAL_CLASS, APPROVAL_TEXT } from '../../src/chat/approval-cards/approval-cards-constants.ts';
import { MESSAGE_TEXT } from '../../src/chat/chat-view/chat-view-constants.ts';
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
  const engine = page.getByRole('button', { name: /Engine: Bridge/ });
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
        await expect(page.locator('.lsai-bridge-status')).toHaveCount(0);
        // One row under the prompt: a narrow panel keeps the engine in the gear menu, not on the row.
        const engine = page.getByRole('button', { name: /Engine: Bridge/, includeHidden: true });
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

test('the composer collapses Context, Engine and the Opus version before moving Engine into Settings', async ({
  page,
}) => {
  await page.goto('/harness.html?state=working&theme=light&mic=blocked&versionedOpus');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('#lsai-panel').evaluate((panel) => panel.style.setProperty('--lsai-user-font', 'monospace'));
  const engine = page.getByRole('button', { name: 'Engine: Bridge CLI', includeHidden: true });
  const context = page.getByRole('button', { name: 'Context', exact: true });
  const model = page.locator('.lsai-model');
  const gear = page.locator('.lsai-open-settings');
  const kraken = page.locator('.lsai-kraken svg');
  expect((await kraken.boundingBox())!.width).toBeCloseTo(16 * 1.3);
  for (const width of [940, 820, 640, 480, 420, 390, 320, 940]) {
    await page.setViewportSize({ width, height: 750 });
    await expect(context.locator('.lsai-ring')).toBeVisible();
    await expect(context.locator('span')).toBeVisible({ visible: width >= 940 });
    await expect(engine.locator('span')).toBeVisible({ visible: width >= 820 });
    await expect(engine.locator('span')).toHaveText('Engine');
    await expect(engine.locator('svg:first-child')).toBeVisible({ visible: width === 640 || width === 480 });
    await expect(engine).toBeVisible({ visible: width > 420 });
    await expect(model).toHaveText(width > 480 ? 'Opus 5.6' : 'Opus', { useInnerText: true });
    await expect(model).toHaveAccessibleName('Opus 5.6');
    expect(await model.locator('> span').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.locator('.lsai-under')).not.toContainText('Review changes');
    await expect(gear).toBeInViewport({ ratio: 0.99 });
    expect(await page.locator('.lsai-under').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await gear.click();
    await expect(page.getByRole('menuitem', { name: /Engine/ })).toHaveCount(width <= 420 ? 1 : 0);
    await expect(page.getByRole('menuitem', { name: /Review changes/ })).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('clicking Engine opens Bridge status and restart controls', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await openEngineControls(page);
  await expect(page.locator('.lsai-engine-modal')).toBeVisible();
  await expect(page.locator('.lsai-engine-modal')).toContainText('Bridge service');
  await expect(page.getByRole('button', { name: 'Restart Bridge' })).toBeVisible();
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

test('the single model picker labels Bridge Ollama and CLI choices by source', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await page.locator('.lsai-model').click();
  await expect(page.locator('.lsai-pop-group').filter({ hasText: 'Bridge · Ollama' })).toHaveCount(1);
  await page.locator('.lsai-pop-item[data-value="ollama/gemma4:12b"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Bridge · Ollama', includeHidden: true })).toBeAttached();
  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="claude/opus"]').click();
  await expect(page.getByRole('button', { name: 'Engine: Bridge CLI', includeHidden: true })).toBeAttached();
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

test('a new tab switches between browser-local and Bridge models from the same picker', async ({ page }) => {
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
  await expect(page.getByRole('button', { name: 'Engine: Bridge CLI', includeHidden: true })).toBeAttached();
  await expect(page.locator('.lsai-input')).toHaveAttribute('placeholder', 'Message Logseq AI…');
});

test('Kraken is switched on for one message only', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const kraken = page.getByRole('button', { name: 'Kraken mode' });
  await expect(kraken).toHaveAttribute('aria-pressed', 'false');
  await kraken.click();
  await expect(kraken).toHaveAttribute('aria-pressed', 'true');
  await expect(kraken).toHaveClass(/lsai-on/);

  await page.locator('.lsai-input').fill('What connects these ideas?');
  await page.locator('.lsai-input').press('Enter');
  await expect(page.locator('.lsai-input')).toHaveValue('');
  await expect(kraken).toHaveAttribute('aria-pressed', 'false');
});

test('a right click on Kraken opens its settings, and Save keeps them', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const kraken = page.getByRole('button', { name: 'Kraken mode' });
  await expect(kraken).toHaveAttribute('title', /\nRight click for settings$/);
  await kraken.click({ button: 'right' });
  const dialog = page.getByRole('dialog', { name: KRAKEN_SETTINGS_TEXT.title });
  await expect(dialog).toBeVisible();
  await expect(kraken).toHaveAttribute('aria-pressed', 'false');

  await dialog.getByRole('switch', { name: 'Search the web' }).click();
  await expect(dialog.getByRole('switch', { name: 'Search the web' })).toHaveAttribute('aria-checked', 'false');
  await dialog.getByTitle('Levels up (backlinks)').click();
  await page.getByRole('menuitem', { name: 'Infinite' }).click();
  const tokens = dialog.getByRole('textbox', { name: 'Longest report in tokens' });
  await expect(tokens).toHaveValue('100 000');
  await tokens.fill('-5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText(KRAKEN_SETTINGS_TEXT.wrongTokens)).toBeVisible();

  await tokens.fill('');
  await tokens.pressSequentially('5000');
  await expect(tokens).toHaveValue('5 000');
  // A digit typed at the start keeps the cursor behind it, so the next one follows it.
  await tokens.press('Home');
  await tokens.pressSequentially('12');
  await expect(tokens).toHaveValue('125 000');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  const saved = await page.locator('html').getAttribute('data-kraken-settings');
  expect(JSON.parse(saved ?? '{}')).toEqual({
    krakenLevelsUp: 'Infinite',
    krakenLevelsDown: '2',
    krakenReportTokens: 125_000,
    krakenWeb: false,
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
    await expect(page.getByRole('menuitemcheckbox', { name: /^Plain words/ })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(search).toBeFocused();
    await page.getByRole('menuitemcheckbox', { name: /^Plain words/ }).click();
    await closeMenu(page);

    await page.locator('.lsai-input').press('Enter');
    await expect
      .poll(async () => (await sent(page)) as unknown)
      .toMatchObject({ text: 'Use the skill I picked.', skills: [skillId(1)], retrieved: [] });
    await expect(page.locator('.lsai-input')).toHaveValue('');
  });

  test('a picked skill can be taken back, and three is the most', async ({ page }) => {
    await openSkills(page);
    const row = (name: string) => page.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) });
    const chips = page.locator('.lsai-composer .lsai-pinned');
    await row('Haiku').click();
    await expect(row('Haiku')).toHaveAttribute('aria-checked', 'true');
    await row('Weekly review').click();
    await row('Plain words').click();
    await expect(chips).toHaveCount(3);
    await closeMenu(page);
    await expect(page.locator('.lsai-composer')).toHaveScreenshot('skills-picked.png');

    await page.locator('.lsai-plus').click();
    await expect(row('Meeting notes')).toBeDisabled();
    await expect(row('Meeting notes')).toHaveAttribute('title', 'You can use up to 3 skills in one message.');
    await row('Haiku').click();
    await expect(chips).toHaveText(['✦ Weekly review  ×', '✦ Plain words  ×']);
    await closeMenu(page);
    await chips.first().click();
    await expect(chips).toHaveText(['✦ Plain words  ×']);
  });

  test('checklist keeps choices across searches and sends only the final selection', async ({ page }) => {
    await openSkills(page);
    const search = page.getByPlaceholder('Search skills…');
    await search.fill('Haiku');
    await search.press('Enter');
    await search.fill('Weekly review');
    await search.press('Enter');
    await search.fill('Plain words');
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

  test('search and Enter choose a project, and every message of the chat says so', async ({ page }) => {
    await openChat(page, 'state=empty&projects=full');
    await expect(chip(page)).toHaveCount(0);
    await openList(page);
    const search = page.getByPlaceholder('Search projects…');
    await expect(search).toBeFocused();
    await expect(page.getByRole('menuitem', { name: 'Use “Shed notes” as a project' })).toBeVisible();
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
    await expect(menu(page)).toContainText('“Shed notes” has the heading “Instructions for the AI”.');
    await page.getByRole('menuitem', { name: 'Use “Shed notes” as a project' }).click();
    await expect(chip(page)).toHaveText('Shed notes');
    expect(await calls(page)).toEqual(['adopt project Shed notes']);
  });

  test('a saved chat shows its project, opens its page and can leave it', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await expect(chip(page)).toHaveText('Garden 2027');
    await chip(page).click();
    await expect(page.locator('.lsai-menu-list .lsai-pop-item').first()).toContainText('✓');
    await expect(page.getByRole('menuitem', { name: 'Use “Shed notes” as a project' })).toBeVisible();
    await expect(menu(page)).toHaveScreenshot('projects-menu.png');
    await page.getByRole('menuitem', { name: 'Open “Garden 2027”' }).click();
    expect(await calls(page)).toEqual([`project ${projectId(0)}`]);

    await chip(page).click();
    await page.getByRole('menuitem', { name: 'No project' }).click();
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
    await dialog.getByRole('switch', { name: 'Saved chats' }).click();
    await expect(dialog.getByRole('switch', { name: 'Saved chats' })).toHaveAttribute('aria-checked', 'false');
    await expect(dialog).toHaveScreenshot('projects-claude-code.png');
    await dialog.getByRole('button', { name: 'Disconnect' }).click();
    await expect(dialog.locator('code')).toHaveCount(0);
  });

  test('coming back to a project shows its last decision, what is open and one newer note', async ({ page }) => {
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

  test('files are shown before they are imported, and a meeting offers a question about it', async ({ page }) => {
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
    await dialog.getByRole('button', { name: 'Ask for decisions' }).click();
    await expect(page.locator('.lsai-view:not([hidden]) textarea')).toHaveValue(/Read the meeting \[id:/);
  });

  test('an investigation is counted before it starts, and can be stopped and continued', async ({ page }) => {
    await openChat(page, 'state=complete&projects=full&chatProject=0');
    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Investigations…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Investigations in “Garden 2027”' });
    await expect(dialog).toContainText('Stopped · 120 of 180 notes read, 14 findings');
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
    await expect(page.getByRole('menuitem', { name: /New project|as a project/ })).toHaveCount(0);

    await openChat(page, 'state=complete&projects=failing&chatProject=0');
    await expect(chip(page)).toHaveText('Project');
    await chip(page).click();
    await expect(menu(page)).toContainText('Open a graph in Logseq first.');
    await page.getByRole('menuitem', { name: 'No project' }).click();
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

test('web search is a dedicated composer control and explains when a model cannot use it', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const controls = await page
    .locator('.lsai-composer .lsai-actions > button')
    .evaluateAll((buttons) => buttons.map((button) => button.className));
  expect(controls.findIndex((classes) => classes.includes('lsai-plus'))).toBeLessThan(
    controls.findIndex((classes) => classes.includes('lsai-web')),
  );
  // Web search sits with the chat actions on the left, before the Fast toggle and Send.
  expect(controls.findIndex((classes) => classes.includes('lsai-web'))).toBeLessThan(
    controls.findIndex((classes) => classes.includes('lsai-fast')),
  );

  const web = page.locator('.lsai-web');
  await expect(web).toBeEnabled();
  await expect(web).toHaveAttribute('aria-pressed', 'true');
  await web.click();
  await expect(web).toHaveAttribute('aria-pressed', 'false');
  await expect(web).not.toHaveClass(/lsai-on/);
  await page.locator('.lsai-plus').click();
  await expect(page.locator('.lsai-pop')).not.toContainText('Web search');

  await page.locator('.lsai-model').click();
  await page.locator('.lsai-pop-item[data-value="ollama/gemma4:12b"]').click();
  await expect(web).toBeDisabled();
  await expect(web).toHaveAttribute('aria-pressed', 'false');
  await expect(web).toHaveAttribute('title', /unavailable for Ollama/);
});

test('a saved chat opened into an empty tab shows its own approval mode, the one its messages use', async ({
  page,
}) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=wide&chatAuto=all');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const settings = page.locator(`${at(MODEL_CONTROLS_CLASS.settings)}:visible`);
  await page.getByRole('button', { name: TAB_STRIP_TEXT.closeTab }).click();
  await expect(settings).toHaveAttribute('data-approval', 'review');
  await settings.click();
  const menu = page.getByRole('menu');
  await expect(menu.locator('[data-value="review"]')).toContainText(MODEL_CONTROLS_TEXT.permission.review);
  await expect(menu.locator('[data-value="review"] .lsai-pop-check')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Show or hide your chats' }).click();
  await page
    .getByText(/^Review current page/)
    .last()
    .click();
  await expect(settings).toHaveAttribute('data-approval', 'custom');
  await settings.click();
  await expect(menu).toContainText(MODEL_CONTROLS_TEXT.permission.all);
  await expect(menu.locator('.lsai-pop-check')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('textarea:visible').fill('Go on');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns))
    .toEqual([expect.objectContaining({ options: { auto: { writes: true, edits: true, deletes: true } } })]);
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

test('each message carries the effort, fast mode, approval and web choices the composer shows', async ({ page }) => {
  await page.goto('/harness.html?state=complete&theme=dark&width=wide');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const pick = async (control: string, value: string): Promise<void> => {
    await page.locator(at(control)).click();
    await page.getByRole('menu').locator(`[data-value="${value}"]`).click();
  };
  await pick(MODEL_CONTROLS_CLASS.effort, 'high');
  await expect(page.locator(at(MODEL_CONTROLS_CLASS.effort))).toHaveText('High');
  await pick(MODEL_CONTROLS_CLASS.settings, 'additions');
  await page.locator(at(MODEL_CONTROLS_CLASS.web)).click();
  await page.locator(at(MODEL_CONTROLS_CLASS.fast)).click();
  await expect(page.locator(at(MODEL_CONTROLS_CLASS.settings))).toHaveAttribute('data-approval', 'additions');
  await expect(page.getByText(/^Fast mode is on for this chat/)).toBeVisible();

  await page.locator('textarea:visible').fill('Go on');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__lsaiFixture?.sentTurns.length)).toBe(1);
  const [sent] = (await page.evaluate(() => window.__lsaiFixture?.sentTurns)) ?? [];
  expect(sent).toMatchObject({
    provider: 'claude',
    model: 'opus',
    effort: 'high',
    options: { fast: true, auto: { writes: true, edits: false, deletes: false } },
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
  await expect(picker).toContainText(
    'Claude and Codex can use open page metadata to decide which pages to read. They may skip a page. To include its text with your next message only, turn on Full page text on the left or Full pages text on the right.',
  );
  await expect(picker).toContainText('Page blocks allowed by your privacy rules');
  await expect(picker).toContainText('Left page');
  await expect(picker).toContainText('Right pages');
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

test('Chat settings keeps switch changes as a draft until it is applied', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');

  const openChatSettings = async (): Promise<void> => {
    await page.locator('.lsai-open-settings').click();
    await page.getByRole('menuitem', { name: CHAT_OPTIONS_TEXT.title }).click();
  };
  await openChatSettings();
  const dialog = page.getByRole('dialog', { name: CHAT_OPTIONS_TEXT.dialogLabel });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await openChatSettings();
  const switches = dialog.getByRole('switch');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('textarea')).toHaveCount(0);
  await expect(switches).toHaveCount(3);
  await expect(switches.nth(0)).toHaveAttribute('aria-checked', 'false');
  await switches.nth(0).click();
  await expect(switches.nth(0)).toHaveAttribute('aria-checked', 'true');
  await dialog.getByTitle(CHAT_OPTIONS_TEXT.close).click();
  await expect(dialog).toHaveCount(0);

  await openChatSettings();
  await expect(dialog.getByRole('switch').nth(0)).toHaveAttribute('aria-checked', 'false');
  // The switch redraw drops focus to <body>; Escape still closes, and still discards the draft.
  await switches.nth(0).click();
  await expect(switches.nth(0)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await openChatSettings();
  await expect(dialog.getByRole('switch').nth(0)).toHaveAttribute('aria-checked', 'false');
});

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
      - button "×"
      - text: "Current chat engine: Bridge CLI. Pick any available model from the single Model menu; this panel only shows engine status and controls."
      - strong: Browser-local Hugging Face
      - text: Not loaded Install models in Logseq AI settings, then choose one from the Model menu.
      - strong: Ollama connection
      - text: "Connected 1 local model via Bridge: gemma4:12b."
      - strong: Bridge service
      - text: Connected Bridge fixture is available. Its Ollama and CLI models appear in the same Model menu.
      - button "Restart Bridge"
      - strong: Claude
      - text: Signed in · Pro
      - radiogroup "Which Claude the Bridge runs":
        - radio "Claude Desktop 2.1.347" [checked]
        - radio "Standalone CLI 2.1.317"
      - text: /desktop/claude
      - strong: Codex
      - text: Program missing
      - radiogroup "Which Codex the Bridge runs":
        - radio "ChatGPT extension Found, 26.5.1"
        - radio "Standalone CLI Not found" [checked]
      - text: "No standalone Codex CLI was found. To install it, run one of these in a terminal, then press Refresh status:"
      - code: npm install --global @openai/codex
      - button "Copy"
      - button "Refresh status"
  `);
  const group = dialog.getByRole('radiogroup', { name: 'Which Claude the Bridge runs' });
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
  const group = page.getByRole('radiogroup', { name: 'Which Claude the Bridge runs' });
  await expect(group.getByRole('radio')).toHaveCount(3);
  expect(await group.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(1);
  const editor = group.getByRole('radio', { name: /VS Code Insiders extension 2.1.348/ });
  await editor.click();
  await expect(editor).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('dialog')).toContainText('/editor/claude');
});

test('Engine controls copy the Codex install command, switch Codex, and restart the Bridge', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await openEngineControls(page);
  const dialog = page.getByRole('dialog', { name: 'Engine status and controls' });
  await expect(dialog).toContainText('Program missing');

  const claude = dialog.getByRole('radiogroup', { name: 'Which Claude the Bridge runs' });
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
  await expect(dialog).toContainText('Signed in · ChatGPT');
  await expect(dialog.locator('.lsai-dot[data-state="online"]')).toHaveCount(4);
  await expect(dialog).toContainText('Your choice: /Applications/Fixture.app/codex');
  await expect(dialog.getByRole('radio', { name: /Standalone CLI Not found/ })).toHaveAttribute(
    'title',
    'No standalone cli on this computer',
  );
  await expect(dialog.getByRole('button', { name: 'Copy' })).toHaveCount(0);

  const restart = dialog.getByRole('button', { name: 'Restart Bridge' });
  await restart.click();
  await expect(restart).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Refresh status' })).toBeDisabled();
  await expect(restart).toBeEnabled();
  await expect(dialog).toContainText('Bridge fixture is available.');
  await expect(dialog).toContainText('Restart Bridge finished.');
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
  test(`a ${state} Bridge shows Open Error logs only in settings`, async ({ page }) => {
    await openWithService(page, state);
    await openEngineControls(page);
    const dialog = page.getByRole('dialog', { name: 'Engine status and controls' });
    const inEngine = dialog.getByRole('region', { name: 'Bridge service' });
    await expect(inEngine.getByRole('button')).toHaveText([...buttons]);
    await expect(inEngine.locator('strong > .lsai-dot[data-state="online"]')).toHaveCount(
      state === 'running' || state === 'session' ? 1 : 0,
    );
    if (state === 'running') {
      await expect(inEngine.getByRole('button', { name: 'Reinstall' })).toHaveClass(/lsai-btn2/);
      await expect(dialog.locator('strong > .lsai-dot[data-state="online"]')).toHaveCount(3);
    }
    await expect(dialog.getByRole('button', { name: 'Restart Bridge' })).toHaveCount(0);
    const dialogBox = await dialog.boundingBox();
    for (const button of await inEngine.getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box?.height).toBeLessThan(40);
      expect((box?.x ?? Infinity) + (box?.width ?? 0)).toBeLessThanOrEqual(
        (dialogBox?.x ?? 0) + (dialogBox?.width ?? 0),
      );
    }

    await page.evaluate(() => window.__lsaiFixture?.openBridgeServiceCard());
    const settings = page.locator('[data-fixture="bridge-service-card"]');
    await expect(settings.getByRole('link', { name: 'How the Bridge starts' })).toHaveAttribute(
      'href',
      'https://github.com/Satoriq/logseq-llm#how-the-bridge-starts',
    );
    await expect(settings.getByRole('button')).toHaveText([...buttons, 'Open Error logs']);
    await settings.getByRole('button', { name: 'Open Error logs' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-opened-logs', 'yes');
  });
}

test('on Linux Install shows that it is working, and only a failure brings the setup command', async ({ page }) => {
  await openWithService(page, 'missing&system=linux');
  await openEngineControls(page);
  const card = page.getByRole('region', { name: 'Bridge service' });
  await expect(card.getByRole('button')).toHaveText(['Start', 'Install']);
  await card.getByRole('button', { name: 'Install' }).click();
  await expect(card).toContainText('Installing…');
  await expect(card).toContainText('press OK');
  await expect(card.getByRole('button')).toHaveText(['Start', 'Install']);
  await page.evaluate(() =>
    window.__lsaiFixture?.finishService({
      error: 'Could not install the Bridge: this system did not start the setup program.',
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
  const card = page.getByRole('region', { name: 'Bridge service' });
  const install = card.getByRole('button', { name: 'Install' });
  await expect(card).toContainText('nothing is downloaded');

  await install.click();
  await expect(card).toContainText('Installing…');
  await expect(install).toBeDisabled();
  await page.evaluate(() => window.__lsaiFixture?.finishService({ error: 'Could not install the Bridge: no.' }));
  await expect(card).toContainText('Could not install the Bridge: no.');

  await install.click();
  await page.evaluate(() => window.__lsaiFixture?.finishService({ state: 'running', version: '1.2.3' }));
  await expect(card).toContainText('Running · 1.2.3');
  await expect(card.getByRole('button', { name: 'Reinstall' })).toBeEnabled();
  expect(await page.evaluate(() => window.__lsaiFixture?.serviceActions)).toEqual(['install', 'install']);
});

test('after a plugin update the card asks to reinstall the old Bridge', async ({ page }) => {
  await openWithService(page, 'running');
  await openEngineControls(page);
  const card = page.getByRole('region', { name: 'Bridge service' });
  await page.evaluate(() => window.__lsaiFixture?.finishService({ version: '0.1.0', isOutdated: true }));
  await expect(card).toContainText('On, but it needs an update · 0.1.0');
  await expect(card).toContainText('An older Bridge is still running');
  await card.getByRole('button', { name: 'Reinstall' }).click();
  await expect(card).toContainText('Reinstalling…');
  await page.evaluate(() => window.__lsaiFixture?.finishService({ version: '1.2.3', isOutdated: false }));
  await expect(card).toContainText('Running · 1.2.3');
});

test('Uninstall asks first in Engine', async ({ page }) => {
  await openWithService(page, 'running');
  await openEngineControls(page);
  const dialog = page.getByRole('region', { name: 'Bridge service' });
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
  await expect(dialog.locator('code')).toHaveText("bash '/plugin/bridge/scripts/make-logseq-launcher-macos.sh'");
  await expect(dialog).toHaveScreenshot('dark-microphone-blocked-dialog.png', { animations: 'disabled' });
  await dialog.getByRole('button', { name: 'Copy command' }).click();
  await expect(dialog).toContainText('Command copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "bash '/plugin/bridge/scripts/make-logseq-launcher-macos.sh'",
  );
  await dialog.getByRole('button', { name: 'Open the guide' }).click();
  expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls.at(-1))).toBe(
    'external https://github.com/Satoriq/logseq-llm#voice-input',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // The recording stopped by itself; the notice stays under the draft and the mic is ready again.
  await expect(page.getByRole('status').filter({ hasText: 'Logseq + Mic' })).toBeVisible();
  await expect(mic).toBeEnabled();
});

test('with a Bridge, one click sets up Logseq + Mic and asks to reopen Logseq from the Dock', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&mic=blocked&launcher=bridge');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dialog = page.getByRole('dialog', { name: "macOS is blocking Logseq's microphone" });

  await page.getByRole('button', { name: /^Dictate/u }).click();
  await expect(dialog.getByRole('button', { name: 'Set up Logseq + Mic' })).toBeVisible();
  await expect(dialog.locator('code')).toHaveCount(0);
  await expect(dialog).toHaveScreenshot('dark-microphone-blocked-bridge-dialog.png', { animations: 'disabled' });

  await dialog.getByRole('button', { name: 'Set up Logseq + Mic' }).click();
  await expect(dialog).toContainText('Now quit Logseq (⌘Q) and open it again from the Dock.');
  expect(await page.evaluate(() => window.__lsaiFixture?.launcherSetUps)).toEqual(['set up']);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(dialog).toHaveCount(0);
});

test('when the Bridge cannot set up Logseq + Mic, the dialog falls back to the Terminal command', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=empty&theme=dark&width=rail&mic=blocked&launcher=failing');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const dialog = page.getByRole('dialog', { name: "macOS is blocking Logseq's microphone" });

  await page.getByRole('button', { name: /^Dictate/u }).click();
  await dialog.getByRole('button', { name: 'Set up Logseq + Mic' }).click();
  await expect(dialog).toContainText(
    'The Bridge could not set it up: Logseq was not found at /Applications/Logseq.app.',
  );
  await expect(dialog.locator('code')).toHaveText("bash '/plugin/bridge/scripts/make-logseq-launcher-macos.sh'");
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
    text: '| Model | RAM |\n| :--- | ---: |\n| Qwen 0.6B | 8 GB |\n\n```mermaid\nflowchart TD\n  A[Question] --> B{Relevant?}\n  B -->|Yes| C[Answer]\n```\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Check context\n  Bob-->>Alice: Ready\n```',
  });
  await dispatch(3, 'turn.end', { stopReason: 'end' });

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

test('empty thinking markers do not create a blank reasoning card', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=working&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  await expect(page.locator('.lsai-thinking')).toBeHidden();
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
  await expect(steps).toHaveClass(/lsai-collapsed/);
  await expect(rows.first()).toBeHidden();
  await expect(steps.locator('.lsai-steps-head')).toHaveText('1 action');

  await dispatch(4, 'tool.start', { callId: 'read', name: 'reading', label: 'reading page "Sprint 1"' });
  await expect(steps).toHaveClass(/lsai-steps-expanded/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toBeVisible();
  await expect(rows.nth(1)).toBeVisible();

  await dispatch(5, 'text.delta', { text: 'Here is the summary.' });
  const answer = page.locator('.lsai-answer').last();
  await expect(answer).toBeVisible();
  await expect(answer).toContainText('Here is the summary.');
  await expect(page.locator('.lsai-run .lsai-body')).toHaveCount(0);
  await expect(steps).toHaveClass(/lsai-collapsed/);
  await expect(rows.nth(0)).toBeHidden();
  await expect(rows.nth(1)).toBeHidden();
  await steps.locator('.lsai-steps-head').click();
  await expect(steps).toHaveClass(/lsai-steps-expanded/);
  await expect(rows.nth(0)).toBeVisible();
  await expect(rows.nth(1)).toBeVisible();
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

test('thinking activity stays bounded and a long draft grows before it scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/harness.html?state=working&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const thinking = page.locator('.lsai-thinking');
  await expect(thinking).toBeHidden();

  for (let pass = 0; pass < 8; pass += 1) {
    await page.evaluate((index) => {
      type FixtureWindow = Window & { __lsaiFixture?: { dispatch: (event: unknown) => void } };
      const dispatch = (window as FixtureWindow).__lsaiFixture?.dispatch;
      const seq = 20 + index * 2;
      dispatch?.({
        seq,
        epoch: 'fixture-epoch',
        type: 'thinking.delta',
        ts: 1_794_000_000_000 + seq * 100,
        turnId: 'fixture-turn',
        data: { text: `Reasoning pass ${index + 1}. ` },
      });
      dispatch?.({
        seq: seq + 1,
        epoch: 'fixture-epoch',
        type: 'tool.start',
        ts: 1_794_000_000_000 + (seq + 1) * 100,
        turnId: 'fixture-turn',
        data: { callId: `thinking-pass-${index}`, name: 'reading', label: 'reading context' },
      });
    }, pass);
  }
  await expect(thinking).toBeVisible();
  await expect(thinking.locator('.lsai-thinking-row')).toHaveCount(5);
  // A fixed 132px box (130px inside its border): more thinking scrolls inside it, the box never grows.
  expect(await thinking.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(130);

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

test('opening a change from Needs review scrolls only the chat, never Logseq around it', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/harness.html?state=review&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  // Like Logseq: the panel sits in a layout box that hides overflow but can still be scrolled.
  await page.evaluate(() => {
    const panel = document.getElementById('lsai-panel') as HTMLElement;
    const outer = document.createElement('div');
    outer.id = 'app-container';
    outer.style.cssText = 'height:800px;overflow:hidden;';
    panel.before(outer);
    outer.append(panel, Object.assign(document.createElement('div'), { style: 'height:400px' }));
    const log = document.querySelector('.lsai-log') as HTMLElement;
    for (let i = 0; i < 30; i += 1) {
      log.prepend(Object.assign(document.createElement('div'), { textContent: `earlier ${i}`, style: 'height:40px' }));
    }
    log.scrollTop = 0;
  });
  await page.locator('.lsai-review-item:visible').first().click();
  await expect.poll(() => page.locator('.lsai-log').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await page.locator('#app-container').evaluate((el) => el.scrollTop)).toBe(0);
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0);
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
  const said = page.locator('.lsai-thinking-said');
  await expect(said).toHaveCount(1);
  await expect(said).toHaveText('The user asks for a summary. I will read the page first.');
  // Text from a model is shown as text, never as markup.
  await dispatch(43, 'thinking.delta', { text: ' <img src=x onerror="document.title=1">' });
  await expect(said).toContainText('<img src=x');
  await expect(page.locator('.lsai-thinking img')).toHaveCount(0);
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

test('a banned-words card sends only the blocks you accepted, and ⌘↩ never accepts one', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 900 });
  await page.goto('/harness.html?state=banned&theme=dark&width=rail');
  await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
  const card = page.locator('.lsai-card').first();
  await expect(card.locator('.lsai-ban-item')).toHaveCount(2);
  await expect(card.locator('.lsai-ban-matches').first()).toHaveText('Matches: bank');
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

  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('outdated-bridge'));
  await expect(card.getByRole('status')).toContainText('This Bridge is older than the panel.');
  await page.evaluate(() => window.__lsaiFixture?.openApiKeyCard('no-bridge'));
  await expect(card.getByRole('status')).toHaveText('Set up the Bridge first: it keeps your keys.');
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
  await expect(status).toHaveText('Set up the Bridge first: it connects to the servers.');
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
    - text: Note search
    - paragraph
    - text: 1. Load 2. Prepare 3. Build index
    - status: Compiling shaders
    - button "Preparing embedding…" [disabled]
    - button "Reinstall & rebuild" [disabled]
  `);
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
});

test('the note-search card shows what each piece size costs and finds, and saves the choice', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="native-model-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openNativeModelCard());
  const table = card.getByRole('table', { name: 'Small pieces for long notes' });
  await expect(table.getByRole('row')).toHaveCount(7);
  await expect(table.getByRole('row').filter({ hasText: 'recommended' })).toHaveText(
    '200 characters (recommended)about +16%73% (+21)82%',
  );
  await expect(table.getByRole('radio', { name: '200 characters (recommended)' })).toBeChecked();
  await table.getByText('Off', { exact: true }).click();
  await expect(table.getByRole('radio', { name: 'Off' })).toBeChecked();
  await expect(table.getByRole('radio', { checked: true })).toHaveCount(1);
  expect(await page.evaluate(() => window.__lsaiFixture?.decisions)).toEqual([{ id: 'note-pieces', decision: '0' }]);
});

test('privacy card saves edited static rules and removes a rule without focusing the field', async ({ page }) => {
  await openSettingsFixture(page);
  const card = page.locator('[data-fixture="privacy-card"]');
  await page.evaluate(() => window.__lsaiFixture?.openPrivacyCard('loaded'));
  await expect(card).toMatchAriaSnapshot(`
    - combobox "Privacy level":
      - option "Local models only · 2" [selected]
      - option "Cloud models · 1"
      - option "No model · 0"
    - text: "Cloud models can't read what matches. #private"
    - 'button "Remove #private"'
    - text: "#journal"
    - 'button "Remove #journal"'
    - textbox "Add a privacy rule"
    - text: "#private stays local by default. Banned words Checked in note results, memory and attached files before a model gets them; you review each match in chat. Attached files: the name, and the text of PDF, text, Markdown, CSV, JSON and code files. This is a help, not a guarantee: pictures, scanned pages and text inside pictures cannot be checked. What you type yourself is not checked. password"
    - button "Remove password"
    - textbox "Add a banned word, phrase or regular expression"
    - text: Static rules One rule per line. Deny rules always hide matching notes. With any allow rule here, every note that no allow rule matches is hidden too.
    - textbox "Static deny rules": "#secret"
    - textbox "Static allow rules"
    - button "Save static rules"
  `);
  // Clicking Save moves focus to the button, and the first redraw refills both fields from the stored policy.
  // The edits must be read before that, or the old rules are saved again.
  await card.getByRole('textbox', { name: 'Static deny rules' }).fill('a\n\n  b  ');
  await card.getByRole('textbox', { name: 'Static allow rules' }).fill('c');
  await card.getByRole('button', { name: 'Save static rules' }).click();
  await expect(card.getByRole('textbox', { name: 'Static deny rules' })).toHaveValue('a\nb');
  await expect(card.getByRole('textbox', { name: 'Static allow rules' })).toHaveValue('c');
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
    rerendered: { shownFor: 'Demo', isAfterHeading: true, destroyed: 1 },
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
  for (const chip of await output.getByRole('button').all()) await chip.click();
  expect(await page.evaluate(() => window.__lsaiFixture?.editorCalls)).toEqual([
    'external https://example.com/a?b=1',
    'page Project Alpha',
    'block 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
    'page  6F1C2D3E-4A5B-4C6D-8E9F-0A1B2C3D4E5F',
    'external https://example.com/docs',
  ]);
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
  await expect(job('job-07').locator(at(INBOX_CLASS.status)).last()).toHaveText('The Bridge could not save the reply.');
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
    APPROVAL_TEXT.sendFailed('The Bridge went away.'),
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
  await expect(share.locator(at(SHARE_CLASS.text))).toHaveText(SHARE_TEXT.saveFailed('The bridge is offline.'));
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
  await composer.press('Enter');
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
  await page.locator('button.lsai-step-tokens').click({ timeout: 5000 });
  await expect(dialog).toContainText('Receipt model');
  await expect(dialog).toContainText('8,745');
});

for (const theme of ['light', 'dark']) {
  test(`turn context fits the narrow panel in ${theme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/harness.html?state=working&theme=${theme}&width=rail&receipt`);
    await page.locator('button.lsai-step-tokens').click();
    const dialog = page.getByRole('dialog', { name: 'Turn context' });
    await expect(dialog).toContainText('2,762 tokens');
    await expect(dialog.getByRole('meter')).toHaveCount(7);
    await expect(dialog.getByRole('meter', { name: 'System rules' })).toHaveAttribute('value', '1367');
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}

test('typing a question gets note search ready, a suggestion alone does not', async ({ page }) => {
  await page.goto('/harness.html?state=empty&theme=light&width=rail');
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

test('journal summaries show the amount before anything is written', async ({ page }) => {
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
  await page.getByTitle('Float chat').click();
  const drag = async (selector: string, dx: number, dy: number) => {
    await page.locator(selector).hover();
    const rect = await page.locator(selector).boundingBox();
    await page.mouse.down();
    await page.mouse.move(rect!.x + rect!.width / 2 + dx, rect!.y + rect!.height / 2 + dy, { steps: 4 });
    await page.mouse.up();
  };
  const initial = (await root.boundingBox())!;
  await drag('.lsai-head', -190, -20);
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
  await expect(menu).toContainText(MODEL_CONTROLS_TEXT.permission.review);
  await page.keyboard.press('Escape');
  for (let count = 0; count < 9; count++) await page.locator('.lsai-head-new').click();
  const active = page.getByRole('tab', { selected: true });
  await expect(active).toBeInViewport({ ratio: 0.99 });
  const header = await page.locator('.lsai-head').boundingBox();
  const tabs = await page.locator('.lsai-tabs').boundingBox();
  expect(header!.height).toBe(31);
  expect(tabs!.height).toBe(39);
  await expect(active).toHaveCSS('height', '34px');
  await expect(active).toHaveCSS('font-weight', '500');
  const titleSize = await page.locator('.lsai-head').evaluate((head) => getComputedStyle(head, '::before').fontSize);
  expect(titleSize).toBe('9px');
  await expect(active).toHaveCSS('font-size', '9px');
  expect((await page.locator('.lsai-head-new svg').boundingBox())!.width).toBeCloseTo(12);
  expect((await page.locator('.lsai-tab-close svg').first().boundingBox())!.width).toBeCloseTo(8);
  expect((await active.boundingBox())!.width).toBeGreaterThanOrEqual(164);
  expect(await active.locator('.lsai-tab-label').evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(
    true,
  );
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

test('activity folds by mode and keeps pending approvals visible', async ({ page }) => {
  await page.goto('/harness.html?mounted&state=working&receipt');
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
  await expect(composer.locator('.lsai-send')).toHaveCount(0);
  const choices = composer.locator('.lsai-actions .lsai-under');
  await expect(choices).toHaveCSS('border-top-width', '0px');
  const row = (await choices.boundingBox())!;
  for (const name of ['plus', 'web', 'engine', 'ctx', 'model', 'effort', 'open-settings', 'dictate']) {
    const control = composer.locator(`.lsai-${name}`);
    await expect(control).toBeInViewport({ ratio: 0.99 });
    const rect = (await control.boundingBox())!;
    expect(Math.abs(rect.y + rect.height / 2 - row.y - row.height / 2)).toBeLessThan(2);
  }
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
  await page.setViewportSize({ width: 2000, height: 600 });
  await expect(row).toHaveCSS('mask-image', 'none');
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

test('app shortcut records, validates, cancels and saves', async ({ page }) => {
  await page.goto('/harness.html?state=empty&appShortcut');
  const host = page.locator('[data-fixture="app-shortcut"]');
  const app = host.locator('[data-key="headingHelperApp"] + section');
  await expect(app.getByRole('checkbox')).toBeVisible();
  await expect(app).not.toContainText('Record shortcut');
  const keys = host.locator('[data-key="headingKeys"] + section');
  const record = keys.getByRole('button', { name: 'Record shortcut' });
  await record.click();
  await page.keyboard.press('x');
  await expect(host).toContainText('Add Command');
  await page.keyboard.press('Control+Shift+K');
  await record.click();
  await page.keyboard.press('Escape');
  await host.getByRole('button', { name: 'Save' }).click();
  await expect(host).toHaveAttribute('data-saved', 'Control+Shift+K');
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
    const compact = page.getByLabel('Compact the chat at');
    await expect(compact).toHaveValue('500k');
    await compact.selectOption('200k');
    await page.locator('.lsai-search-scope summary').click();
    await page.getByRole('combobox', { name: 'Projects' }).selectOption({ label: 'Garden 2027' });
    await page.keyboard.press('Escape');
    await context.click();
    await expect(compact).toHaveValue('200k');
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
  await scope.locator('summary').click();
  await expect(scope.getByLabel('Projects')).toBeDisabled();
  await expect(scope.getByLabel('Projects').locator('option')).toHaveText(['Not in a project']);
  await scope.getByLabel('Sources').selectOption('journals');
  await scope.getByLabel('Date field').selectOption('journal');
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
  await scope.locator('summary').click();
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

const EXCALIDRAW_SAMPLE = JSON.stringify({
  elements: [
    { id: 'a', type: 'rectangle', x: 0, y: 0, width: 160, height: 70, label: { text: 'Idea <img>' } },
    ...[{ id: 'b', type: 'ellipse', x: 280, y: 0, width: 160, height: 70, label: { text: 'Test' } }],
    { id: 'c', type: 'diamond', x: 280, y: 160, width: 160, height: 90, label: { text: 'Good?' } },
    { type: 'arrow', start: { id: 'a' }, end: { id: 'b' }, label: { text: 'leads to' } },
    { type: 'arrow', start: { id: 'b' }, end: { id: 'c' }, strokeStyle: 'dashed' },
    { type: 'text', x: 0, y: 190, text: 'A note beside it' },
  ],
});
const DRAWIO_SAMPLE = `<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="2" value="Start &lt;b&gt;here&lt;/b&gt;" style="ellipse;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="3" value="Choose" style="rhombus;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="260" y="30" width="100" height="80" as="geometry"/></mxCell>
<mxCell id="4" value="next" style="endArrow=classic;html=1;" edge="1" parent="1" source="2" target="3"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>`;

for (const [language, sample, words] of [
  ['excalidraw', EXCALIDRAW_SAMPLE, ['Idea <img>', 'leads to', 'A note beside it']],
  ['drawio', DRAWIO_SAMPLE, ['Start here', 'Choose', 'next']],
] as const) {
  test(`a ${language} drawing is drawn in the panel and can be copied for both apps`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const requests: string[] = [];
    await page.goto('/harness.html?state=empty&theme=dark&width=rail');
    await expect(page.locator('html')).toHaveAttribute('data-ui-ready', 'true');
    page.on('request', (request) => requests.push(request.url()));
    await page.evaluate(
      (markdown) => window.__lsaiFixture?.showMarkdown(markdown),
      `Here it is:\n\n\`\`\`${language}\n${sample}\n\`\`\``,
    );
    // The styles apply inside the panel only.
    await page.locator('[data-fixture="markdown"]').evaluate((fixture) => {
      document.getElementById('lsai-panel')?.remove();
      fixture.id = 'lsai-panel';
    });
    const scene = page.locator('.lsai-scene');
    for (const word of words) await expect(scene.getByText(word)).toBeVisible();
    await expect(scene.locator('img')).toHaveCount(0);
    await expect(scene).toHaveScreenshot(`scene-${language}.png`);

    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    await scene.getByRole('button', { name: 'Copy for Excalidraw' }).click();
    await expect(scene.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copied = JSON.parse(await clipboard()) as { type: string; elements: unknown[] };
    expect(copied.type).toBe('excalidraw/clipboard');
    expect(copied.elements.length).toBeGreaterThan(words.length);
    await scene.getByRole('button', { name: 'Copy for diagrams.net' }).click();
    await expect.poll(clipboard).toContain('<mxGraphModel>');
    expect(requests).toEqual([]);
  });
}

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
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog.getByRole('listitem')).toContainText('Every Monday, Friday at 07:30.');
    const [call = ''] = await jobCalls(page);
    expect(JSON.parse(call.slice('create '.length))).toMatchObject({
      name: 'Weekly review',
      start: { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [5, 1], time: '07:30' } },
      ...{ permission: 'read', web: false, place: 'task', onlyAfterChanges: true },
    });
  });

  test('a job can start from a note, in the user’s own words or from the list of choices', async ({ page }) => {
    await openJobs(page, 'empty');
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'New job' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Client report');
    await dialog.getByRole('textbox', { name: 'What the AI should do' }).fill('Write the report.');
    await dialog.getByTitle('Starts', { exact: true }).click();
    await page.getByRole('menuitem', { name: 'When a note changes' }).click();
    await expect(dialog).toContainText('Say what to watch for.');
    const words = dialog.getByRole('textbox', { name: 'In your own words' });
    await words.fill('something vague');
    await dialog.getByRole('button', { name: 'Write the condition' }).click();
    await expect(dialog).toContainText('Say which notes to watch.');
    await words.fill('when a task with #Client is done');
    await dialog.getByRole('button', { name: 'Write the condition' }).click();
    await expect(dialog).toContainText('When a task with #Client becomes Done.');
    await expect(dialog.getByRole('button', { name: 'Change the condition' })).toBeVisible();
    await dialog.getByRole('button', { name: /^Try it on/ }).click();
    await expect(dialog).toContainText('It holds for 2 of 14 notes on this page: “Baxter report”');
    const code = dialog.getByRole('textbox', { name: 'Condition' });
    await code.fill('note.status === "Done" && nte.text');
    await expect(dialog).toContainText('Line 1: there is no “nte”.');
    await expect(dialog.getByRole('button', { name: /^Try it on/ })).toBeDisabled();
    await code.fill('note.status === "Done"');
    await expect(dialog).toContainText('When your condition holds for a note.');
    await dialog.getByRole('switch', { name: 'Change notes' }).click();
    await dialog.getByTitle('Edit', { exact: true }).click();
    await page.getByRole('menuitem', { name: 'Allow' }).click();
    await dialog.evaluate((element) => element.scrollTo(0, 330));
    await expect(dialog).toHaveScreenshot('jobs-form-note.png');
    await dialog.getByTitle('Answer goes').click();
    await page.getByRole('menuitem', { name: 'Under the note that started it' }).click();
    await dialog.getByRole('button', { name: 'Create job' }).click();
    await expect(dialog.getByRole('listitem')).toContainText('Waits for a note');
    const call = (await jobCalls(page)).at(-1) ?? '';
    expect(JSON.parse(call.slice('create '.length))).toMatchObject({
      start: { on: 'change', rule: { on: 'code', per: 'note', code: 'note.status === "Done"' } },
      ...{ permission: 'change', allow: { writes: false, edits: true, deletes: false } },
    });
  });

  test('a problem is shown in the form, and an unsaved form comes back', async ({ page }) => {
    await openJobs(page, 'empty');
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'New job' }).click();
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

  test('a Bridge from before jobs is named as the reason', async ({ page }) => {
    await openJobs(page, 'old');
    await expect(dialogOf(page)).toContainText('Not found');
  });
});
