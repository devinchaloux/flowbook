import { parseFlowbook, type FlowbookFile } from '../format';

/**
 * View-only links carry the whole snapshot after the "#", compressed:
 *   https://<host>/flowbook/view/#d=<base64url(deflate(JSON))>
 * The viewer may add "&s=<sheet id>" to say which sheet is open.
 * Browsers never send the part after "#" to the server, so the diagram stays with whoever
 * has the link. The JSON includes the format version, so old links keep opening.
 */

const PREFIX = 'd=';

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** The part of the link after "#". */
export async function encodeFragment(file: FlowbookFile): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(file));
  return PREFIX + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

/** Read a link's fragment (with or without the leading "#"). Throws FlowbookFormatError. */
export async function decodeFragment(fragment: string): Promise<FlowbookFile> {
  const value = fragment.replace(/^#/, '').split('&')[0]!;
  if (!value.startsWith(PREFIX)) throw new Error('This link has no diagram in it.');
  let text: string;
  try {
    const bytes = await pipe(
      fromBase64Url(value.slice(PREFIX.length)),
      new DecompressionStream('deflate-raw'),
    );
    text = new TextDecoder().decode(bytes);
  } catch (e) {
    throw new Error('This link is incomplete or damaged. Ask for a new one.', { cause: e });
  }
  return parseFlowbook(text);
}

export function viewerUrl(appBase: string, fragment: string): string {
  return `${appBase.replace(/\/?$/, '/')}view/#${fragment}`;
}

/** Above this, links can break in email and some chat apps. */
export const LONG_LINK = 8000;
/** Above this, browsers may refuse the link at all. */
export const MAX_LINK = 1_000_000;
