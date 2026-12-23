/**
 * Flowbook's own registration with Google (docs/GOOGLE_DRIVE.md says how it was made). Both
 * values are public: every web page that uses Google sign-in shows them, and Google accepts
 * them only from Flowbook's address. Without them, nothing about Google Drive is shown.
 */
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
export const GOOGLE_API_KEY: string = import.meta.env.VITE_GOOGLE_API_KEY ?? '';

export const driveAvailable = GOOGLE_CLIENT_ID !== '' && GOOGLE_API_KEY !== '';

/** The Google Cloud project's number, which starts the client id. */
export const GOOGLE_APP_ID = GOOGLE_CLIENT_ID.split('-')[0]!;
