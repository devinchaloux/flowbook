import { FileChangedError, type OpenedFile, type SavedFile } from './fileAccess';
import { accessToken, forgetToken, SignInNeededError } from './driveAuth';

/** Reading and writing workbooks in Google Drive, with the same checks as files on disk. */

/** A workbook in Google Drive. Its id stays the same when it's renamed or moved. */
export interface DriveFile {
  id: string;
  name: string;
}
export interface DriveFolder {
  id: string;
  name: string;
}

/** Workbooks are saved as this type. Ones uploaded by hand get a general one instead. */
export const WORKBOOK_TYPE = 'application/vnd.flowbook+json';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FIELDS = 'id,name,size,modifiedTime,trashed,sha256Checksum,capabilities(canEdit)';
/** Long enough for a large workbook on a slow line; short enough not to look stuck. */
const TIMEOUT = 60_000;

interface Metadata {
  id: string;
  name: string;
  size?: string;
  modifiedTime: string;
  trashed?: boolean;
  sha256Checksum?: string;
  capabilities?: { canEdit?: boolean };
}

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string,
  ) {
    super(message);
    this.name = 'DriveError';
  }
}

function explain(status: number, reason: string, detail: string): string {
  if (status === 404)
    return 'Google Drive can’t find this file for the account you’re signed in with. It may have been deleted, or it may belong to another of your Google accounts (File, Switch Google account).';
  if (reason === 'storageQuotaExceeded' || reason === 'teamDriveFileLimitExceeded')
    return 'Google Drive is full, so Flowbook couldn’t save there.';
  if (/rateLimit/i.test(reason) || status === 429 || status >= 500)
    return 'Google Drive is busy right now. Try again in a moment.';
  if (reason === 'domainPolicy')
    return 'Your organization’s Google settings don’t let Flowbook use Drive. Its Google administrator can allow it.';
  if (reason === 'insufficientFilePermissions')
    return 'You can view this file in Google Drive but not change it. Choose File, then Save as… or Save to Google Drive… to keep your own copy.';
  return `Google Drive refused: ${detail || reason || status}.`;
}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken()}`);
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT) });
  } catch (cause) {
    throw new Error('Flowbook couldn’t reach Google Drive. Check your internet connection.', {
      cause,
    });
  }
  if (response.ok) return response;
  if (response.status === 401) {
    forgetToken();
    throw new SignInNeededError();
  }
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string; errors?: { reason?: string }[] };
  } | null;
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  throw new DriveError(
    explain(response.status, reason, body?.error?.message ?? ''),
    response.status,
    reason,
  );
}

const fileUrl = (id: string, query: Record<string, string>, base = API) =>
  `${base}/files/${encodeURIComponent(id)}?${new URLSearchParams({ supportsAllDrives: 'true', ...query })}`;

const metadata = async (id: string): Promise<Metadata> =>
  (await request(fileUrl(id, { fields: FIELDS }))).json();

const content = async (id: string): Promise<string> =>
  (await request(fileUrl(id, { alt: 'media' }))).text();

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The email of the signed-in account. */
export async function accountEmail(): Promise<string | null> {
  const about = (await (await request(`${API}/about?fields=user(emailAddress)`)).json()) as {
    user?: { emailAddress?: string };
  };
  return about.user?.emailAddress ?? null;
}

export async function readDriveFile(id: string): Promise<OpenedFile> {
  const [about, text] = await Promise.all([metadata(id), content(id)]);
  return {
    name: about.name,
    text,
    size: Number(about.size ?? text.length),
    lastModified: Date.parse(about.modifiedTime),
    drive: { id: about.id, name: about.name },
  };
}

/**
 * Save over a workbook in Drive. As on disk, `expectedText` is what we last read or wrote, and
 * different content there now throws FileChangedError unless `force` is set. Drive has no way
 * to check and write in one go, so two saves in the same second can still cross: its version
 * history keeps both.
 */
export async function saveToDriveFile(
  file: DriveFile,
  text: string,
  expectedText: string,
  force = false,
): Promise<SavedFile> {
  const before = await metadata(file.id);
  // Google would save into the trash without a word.
  if (before.trashed)
    throw new Error(
      `“${before.name}” is in Google Drive’s trash. Restore it there, or choose File, then Save to Google Drive… to save a new one.`,
    );
  if (before.capabilities?.canEdit === false)
    throw new DriveError(
      explain(403, 'insufficientFilePermissions', ''),
      403,
      'insufficientFilePermissions',
    );
  if (!force && before.sha256Checksum !== (await sha256(expectedText))) {
    const theirs = await content(file.id);
    if (theirs !== expectedText)
      throw new FileChangedError(theirs, Date.parse(before.modifiedTime));
  }
  const saved = (await (
    await request(fileUrl(file.id, { uploadType: 'media', fields: FIELDS }, UPLOAD), {
      method: 'PATCH',
      headers: { 'Content-Type': WORKBOOK_TYPE },
      body: text,
    })
  ).json()) as Metadata;
  return {
    name: saved.name,
    lastModified: Date.parse(saved.modifiedTime),
    drive: file,
    downloaded: false,
  };
}

/** Save a new workbook in Drive: in `folder`, or in My Drive itself. */
export async function createDriveFile(
  name: string,
  text: string,
  folder: DriveFolder | null,
): Promise<SavedFile> {
  const boundary = `flowbook-${crypto.randomUUID()}`;
  const about = { name, mimeType: WORKBOOK_TYPE, ...(folder && { parents: [folder.id] }) };
  const body = [
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n`,
    `--${boundary}\r\nContent-Type: ${WORKBOOK_TYPE}\r\n\r\n${text}\r\n`,
    `--${boundary}--`,
  ].join('');
  const query = new URLSearchParams({
    uploadType: 'multipart',
    supportsAllDrives: 'true',
    fields: FIELDS,
  });
  const saved = (await (
    await request(`${UPLOAD}/files?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    })
  ).json()) as Metadata;
  return {
    name: saved.name,
    lastModified: Date.parse(saved.modifiedTime),
    drive: { id: saved.id, name: saved.name },
    downloaded: false,
  };
}

/** Whether Drive turned down the folder, rather than the file or the account. */
export function folderRefused(error: unknown): boolean {
  return (
    error instanceof DriveError &&
    (error.status === 404 ||
      (error.status === 403 &&
        /insufficient|appNotAuthorized|cannotAddParent|notFound/i.test(error.reason)))
  );
}
