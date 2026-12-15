import { supportsSaveInPlace } from './files/fileAccess';

export interface LogEntry {
  at: Date;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

export function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** Plain-text report for pasting into a chat or ticket. Holds no workbook content. */
export function diagnosticsReport(log: LogEntry[]): string {
  const lines = [
    'Flowbook diagnostics',
    `App build: ${__APP_BUILD__}`,
    `Browser: ${navigator.userAgent}`,
    `Save in place supported: ${supportsSaveInPlace ? 'yes' : 'no'}`,
    '',
    ...log.map((e) => `${e.at.toISOString()} [${e.level}] ${e.text}`),
  ];
  return lines.join('\n');
}
