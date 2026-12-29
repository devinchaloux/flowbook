import { z } from 'zod';
import { migrateToCurrent, FlowbookFormatError } from './migrate';
import {
  CURRENT_VERSION,
  FORMAT_ID,
  FlowbookFileV1,
  type FlowbookFile,
  type SheetData,
} from './schema';

export * from './schema';
export * from './limits';
export * from './symbols';
export { FlowbookFormatError } from './migrate';

export const FILE_EXTENSION = '.flowbook';

export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Put back the fields that checking a document against the schema took out because this
 * version doesn't know them. Someone still running an older Flowbook can then save a newer
 * file without wiping what a teammate added. Changes `checked` and returns it.
 */
function keepUnknownFields<T>(checked: T, raw: unknown): T {
  if (typeof checked !== 'object' || checked === null) return checked;
  if (typeof raw !== 'object' || raw === null) return checked;
  const to = checked as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    if (Object.hasOwn(to, key)) keepUnknownFields(to[key], value);
    else if (key !== '__proto__') to[key] = value;
  }
  return checked;
}

/** Parse the text of a .flowbook file, upgrading older versions. Throws FlowbookFormatError. */
export function parseFlowbook(text: string): FlowbookFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FlowbookFormatError('This file is not valid JSON, so it is not a Flowbook file.');
  }
  const upgraded = migrateToCurrent(raw);
  const result = FlowbookFileV1.safeParse(upgraded);
  if (!result.success) {
    throw new FlowbookFormatError(
      `This Flowbook file is damaged:\n${z.prettifyError(result.error)}`,
    );
  }
  return keepUnknownFields(result.data, upgraded);
}

/** Serialize for saving. Stable two-space JSON keeps files readable and diffs small. */
export function serializeFlowbook(file: FlowbookFile): string {
  // Validate on the way out too, so a bug can never write a file we can't read back.
  const checked = keepUnknownFields(FlowbookFileV1.parse(file), file);
  return JSON.stringify(checked, null, 2) + '\n';
}

export function createSheet(title: string, kind: SheetData['kind'] = 'flowchart'): SheetData {
  return {
    id: newId(),
    title,
    kind,
    metadata: {},
    layoutMode: 'tidy',
    layoutDirection: 'down',
    nodes: [],
    edges: [],
  };
}

export function createWorkbook(title = 'Untitled workbook', now = new Date()): FlowbookFile {
  const stamp = now.toISOString();
  return {
    format: FORMAT_ID,
    version: CURRENT_VERSION,
    workbook: {
      id: newId(),
      title,
      client: '',
      description: '',
      createdAt: stamp,
      updatedAt: stamp,
    },
    sheets: [createSheet('Sheet 1')],
  };
}

/** A file-system-safe name for Save As, e.g. "Acme: Lead Routing" -> "Acme - Lead Routing.flowbook". */
export function suggestedFileName(title: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|]+/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 120);
  return (safe || 'Untitled workbook') + FILE_EXTENSION;
}
