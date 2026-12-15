import { CURRENT_VERSION, FORMAT_ID } from './schema';

/**
 * Upgrade steps between file format versions.
 *
 * `upgrades[n]` turns a version-n document into a version-(n + 1) document.
 * When version 2 is introduced, add `1: (doc) => ({ ...doc, version: 2, ... })` here,
 * keep a version-1 sample file in the tests, and bump CURRENT_VERSION.
 */
type RawDoc = Record<string, unknown> & { version: number };
const upgrades: Record<number, (doc: RawDoc) => RawDoc> = {};

export class FlowbookFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlowbookFormatError';
  }
}

/** Bring any supported older document up to the current version. Does not validate the content. */
export function migrateToCurrent(raw: unknown): RawDoc {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new FlowbookFormatError('This is not a Flowbook file.');
  }
  const doc = raw as Record<string, unknown>;
  if (doc.format !== FORMAT_ID) {
    throw new FlowbookFormatError('This is not a Flowbook file.');
  }
  if (typeof doc.version !== 'number' || !Number.isInteger(doc.version) || doc.version < 1) {
    throw new FlowbookFormatError('This Flowbook file has no valid version number.');
  }
  if (doc.version > CURRENT_VERSION) {
    throw new FlowbookFormatError(
      `This file was made by a newer version of Flowbook (file format ${doc.version}). Reload the page to get the latest version.`,
    );
  }

  let current = doc as RawDoc;
  while (current.version < CURRENT_VERSION) {
    const step = upgrades[current.version];
    if (!step) {
      throw new FlowbookFormatError(`No upgrade path from file format ${current.version}.`);
    }
    current = step(current);
  }
  return current;
}
