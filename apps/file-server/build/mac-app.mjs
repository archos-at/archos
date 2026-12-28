import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { signForMac, TITLE } from './inject.mjs'

const NEEDS_MACOS = '13.5'
const LARGEST_PNG_IN_ICO = 256

const information = (version) => {
  const values = {
    CFBundleIdentifier: 'file-server',
    CFBundleName: TITLE,
    CFBundleDisplayName: TITLE,
    CFBundleExecutable: 'file-server',
    CFBundleIconFile: 'icon.icns',
    CFBundlePackageType: 'APPL',
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleShortVersionString: version.split('.').slice(0, 3).join('.'),
    CFBundleVersion: version.split('.').slice(1).join('.'),
    LSMinimumSystemVersion: NEEDS_MACOS,
  }
  const strings = Object.entries(values).map(([key, value]) => `  <key>${key}</key><string>${value}</string>\n`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${strings}  <key>LSUIElement</key><true/>
</dict>
</plist>
`
}

/** Both kinds of icon file are a list of the same PNGs. */
export function macIcon(ico) {
  const entries = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => 6 + index * 16)
  const large = entries.find((at) => (ico[at] || LARGEST_PNG_IN_ICO) === LARGEST_PNG_IN_ICO)
  const png = ico.subarray(ico.readUInt32LE(large + 12), ico.readUInt32LE(large + 12) + ico.readUInt32LE(large + 8))
  const head = Buffer.from('icns....ic08....', 'latin1')
  head.writeUInt32BE(png.byteLength + 16, 4)
  head.writeUInt32BE(png.byteLength + 8, 12)
  return Buffer.concat([head, png])
}

/** The program as something a Mac opens on a double-click, without a Terminal window: zipped, as a browser hands it on. */
export async function macApp({ program, version, work, path }) {
  const app = join(work, `${TITLE}.app`)
  const contents = join(app, 'Contents')
  for (const folder of ['MacOS', 'Resources']) mkdirSync(join(contents, folder), { recursive: true })
  writeFileSync(join(contents, 'Info.plist'), information(version))
  writeFileSync(join(contents, 'Resources/icon.icns'), macIcon(readFileSync(new URL('setup.ico', import.meta.url))))
  cpSync(program, join(contents, 'MacOS/file-server'))
  await signForMac(app)
  execFileSync('zip', ['-qry', path, `${TITLE}.app`], { cwd: work })
}
