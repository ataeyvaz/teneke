import { extname } from 'node:path'

/**
 * File types that run code (or mount / install something that does) when
 * opened. Downloads of these types wait in a hidden folder until the user
 * explicitly keeps them. Based on the types Chrome and Windows SmartScreen
 * treat as dangerous; macOS/Linux types are included for the later ports.
 */
// prettier-ignore
const DANGEROUS_EXTENSIONS: ReadonlySet<string> = new Set([
  // Windows programs and installers
  'exe', 'com', 'scr', 'pif', 'cpl', 'msi', 'msp', 'mst', 'msix', 'msixbundle', 'appx',
  'appxbundle', 'application', 'appref-ms', 'gadget', 'xbap', 'dll', 'ocx', 'sys', 'drv',
  // Scripts
  'bat', 'cmd', 'ps1', 'ps1xml', 'ps2', 'ps2xml', 'psc1', 'psc2', 'psd1', 'psm1', 'vb', 'vbs',
  'vbe', 'js', 'jse', 'wsf', 'wsh', 'wsc', 'ws', 'hta', 'jar', 'jnlp', 'py', 'pyw',
  // Shortcuts, settings and system files that can start programs
  'lnk', 'url', 'scf', 'reg', 'inf', 'msc', 'chm', 'cab', 'diagcab', 'settingcontent-ms',
  'library-ms', 'search-ms', 'searchconnector-ms', 'xll', 'website',
  // Disk images (their contents skip some Windows warnings)
  'iso', 'img', 'vhd', 'vhdx',
  // macOS and Linux
  'app', 'dmg', 'pkg', 'mpkg', 'command', 'sh', 'bash', 'run', 'deb', 'rpm', 'appimage'
])

/** True when `fileName` (already cleaned by `safeFileName`) is a dangerous type. */
export function isDangerousFileName(fileName: string): boolean {
  const extension = extname(fileName).slice(1).toLowerCase()
  return DANGEROUS_EXTENSIONS.has(extension)
}
