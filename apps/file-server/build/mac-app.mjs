import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PRODUCT, signForMac, TITLE, universal } from './inject.mjs'

const NEEDS_MACOS = '13.5'
const LARGEST_PNG_IN_ICO = 256

/** What a Mac says when it asks whether the program may look into one of these places. */
const PLACES_ASKED_FOR = ['NSDesktopFolder', 'NSDocumentsFolder', 'NSDownloadsFolder', 'NSRemovableVolumes', 'NSNetworkVolumes']
const WHY = {
  en: `${PRODUCT} looks only into the folders you choose. Your files are never changed or deleted.`,
  de: `${PRODUCT} sieht nur in den Ordnern nach, die Sie auswählen. Ihre Dateien werden weder geändert noch gelöscht.`,
}
const usageTexts = (language) => Object.fromEntries(PLACES_ASKED_FOR.map((place) => [`${place}UsageDescription`, WHY[language]]))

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
    CFBundleDevelopmentRegion: 'en',
    ...usageTexts('en'),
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
export async function macApp({ programs, version, work, path }) {
  const app = join(work, `${TITLE}.app`)
  const contents = join(app, 'Contents')
  for (const folder of ['MacOS', 'Resources']) mkdirSync(join(contents, folder), { recursive: true })
  writeFileSync(join(contents, 'Info.plist'), information(version))
  writeFileSync(join(contents, 'Resources/icon.icns'), macIcon(readFileSync(new URL('setup.ico', import.meta.url))))
  for (const language of Object.keys(WHY)) {
    const folder = join(contents, `Resources/${language}.lproj`)
    mkdirSync(folder)
    writeFileSync(join(folder, 'InfoPlist.strings'), Object.entries(usageTexts(language)).map(([key, text]) => `"${key}" = "${text}";\n`).join(''))
  }
  writeFileSync(join(contents, 'MacOS/file-server'), universal(programs.map((program) => readFileSync(program))), { mode: 0o755 })
  await signForMac(app)
  execFileSync('zip', ['-qry', path, `${TITLE}.app`], { cwd: work })
}
