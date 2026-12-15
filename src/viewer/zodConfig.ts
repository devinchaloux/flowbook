import { z } from 'zod';

// The viewer's security policy forbids compiling code at runtime, and zod would otherwise try
// it (and log a policy report) before falling back to this mode. Imported first in main.tsx,
// so it runs before any schema is created.
z.config({ jitless: true });
