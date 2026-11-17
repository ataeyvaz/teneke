/** Settings → "Hakkında": which Teneke this is and what it is built on. */
export interface AboutInfo {
  /** Teneke's own version (package.json), e.g. "0.2.0". */
  version: string
  /** The Chromium the pages run in. */
  chromium: string
  electron: string
  /** False in development builds (npm run dev), where updates are off. */
  packaged: boolean
}

/** The project's home (source code, releases). */
export const PROJECT_URL = 'https://github.com/ataeyvaz/teneke'

export const LICENSE_NAME = 'MIT'

/** Who makes Teneke (as in the LICENSE file). */
export const AUTHOR_NAME = 'Ata EYVAZ'

/** The maker's contact address (owner's choice 2026-11-17: name and e-mail only). */
export const AUTHOR_EMAIL = 'ataeyvaz@gmail.com'
