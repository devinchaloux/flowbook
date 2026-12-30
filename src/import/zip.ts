/**
 * Read one file out of a zip, using the browser's own decompression. Only what an Xmind file
 * needs: no zip64, no passwords.
 */

/** Far more than a map's text takes. Stops a damaged or hostile file from filling the memory. */
const MAX_BYTES = 100_000_000;

const END = 0x06054b50;
const ENTRY = 0x02014b50;

/** The text of the file called `name` in the zip, or null when there is none. Throws if it isn't a zip. */
export async function readZipText(zip: ArrayBuffer, name: string): Promise<string | null> {
  const view = new DataView(zip);
  // The list of files is found from the end, where a comment of up to 64 KB may follow it.
  let end = zip.byteLength - 22;
  const last = Math.max(0, end - 0xffff);
  while (end >= last && view.getUint32(end, true) !== END) end--;
  if (end < last) throw new Error('Not a zip file');

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== ENTRY) throw new Error('Damaged zip file');
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    if (new TextDecoder().decode(new Uint8Array(zip, at + 46, nameLength)) === name) {
      // The entry's own header repeats the name, and its extra part can have another length.
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = new Uint8Array(zip, start, packed);
      if (method === 0) return new TextDecoder().decode(data);
      if (method !== 8) throw new Error('Unknown compression');
      return inflate(data);
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return null;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('Too large');
    }
    text += decoder.decode(part.value, { stream: true });
  }
  return text + decoder.decode();
}
