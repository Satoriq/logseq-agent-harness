import type { ImportKind } from '../../../../core/src/import/import-types.ts';
import { likelyKind } from '../../../../core/src/import/read-import.ts';
import { IMPORT_FILE_TYPES } from '../../../../core/src/contracts/project-import.ts';
import type { PickedImport } from '../../../../core/src/contracts/project-import.ts';
import { createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { dataUrl, friendlyName, isPdf } from '../attachment-input.ts';

const UTF16_LE_MARK = 0xfffe;
const UTF16_BE_MARK = 0xfeff;
const FILE_INPUT = { type: 'file', multiple: '' } as const;

/** Opens the system's file window. Nothing happens when the user closes it. */
export function chooseFiles(doc: Document, onFiles: (files: File[]) => void, signal: AbortSignal): void {
  const input = createElement(doc, 'input', {
    attributes: { [DOM_ATTRIBUTE.type]: FILE_INPUT.type, multiple: FILE_INPUT.multiple, accept: IMPORT_FILE_TYPES },
  });
  input.addEventListener('change', () => onFiles([...(input.files ?? [])]), { signal });
  input.click();
}

// File.text() always assumes UTF-8. Windows exports may carry a UTF-16 byte order mark.
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const mark = bytes.byteLength >= Uint16Array.BYTES_PER_ELEMENT ? new DataView(bytes).getUint16(0) : null;
  if (mark === UTF16_LE_MARK) return new TextDecoder('utf-16le').decode(bytes);
  if (mark === UTF16_BE_MARK) return new TextDecoder('utf-16be').decode(bytes);

  return new TextDecoder().decode(bytes);
}

/** The Orchestrator reads the words of a PDF. */
export async function readPicked(file: File, kind: ImportKind): Promise<PickedImport> {
  const name = friendlyName(file);
  const picked = { name, kind: likelyKind(name) ?? kind };
  if (!isPdf(file)) return { ...picked, text: await readText(file) };

  const url = await dataUrl(file);
  return { ...picked, data: url.slice(url.indexOf(',') + 1) };
}
