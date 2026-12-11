// -----------------------------------------------------------------------------
// Level session token, kept in /data (the only writable volume of the
// container) so a restart does not log in again — and does not ask for a new
// 2FA code. The file holds the token only: never the password, and it is
// never logged.
// -----------------------------------------------------------------------------

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const DEFAULT_SESSION_FILE = join('/data', 'level-session.json');

export function createSessionStore(file = DEFAULT_SESSION_FILE) {
  return {
    /** The saved token of this account, or null. */
    async load(userId) {
      try {
        const saved = JSON.parse(await readFile(file, 'utf8'));
        return saved?.userId === userId && typeof saved.token === 'string' ? saved.token : null;
      } catch {
        return null;
      }
    },

    async save(userId, token) {
      await mkdir(join(file, '..'), { recursive: true });
      await writeFile(file, JSON.stringify({ userId, token }), { mode: 0o600 });
    },

    async clear() {
      await rm(file, { force: true });
    },
  };
}
