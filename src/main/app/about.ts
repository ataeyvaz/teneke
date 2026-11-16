import type { AboutInfo } from '@shared/about'

/** Builds the "Hakkında" facts from the app's version and process.versions. */
export function aboutInfo(
  version: string,
  versions: { readonly chrome?: string; readonly electron?: string },
  packaged: boolean
): AboutInfo {
  return {
    version,
    chromium: versions.chrome ?? '',
    electron: versions.electron ?? '',
    packaged
  }
}
