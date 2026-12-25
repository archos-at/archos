import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const FOLDERS = ['components/pictures', 'styles/pictures', 'assets/pictures']
const FILES = ['i18n/pages/pictures.ts', 'lib/pictures.ts', 'lib/picture-icons.ts']

export const STILLS = `${SRC}assets/pictures/stills/`
export const STAMP = `${STILLS}drawn-from.json`

/** What the still pictures were drawn from: a change here leaves them behind the scenes they stand for. */
export function stillsSource() {
  const inFolders = FOLDERS.flatMap((folder) =>
    readdirSync(SRC + folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => `${folder}/${entry.name}`))
  const hash = createHash('sha256')
  for (const file of [...inFolders, ...FILES].sort()) hash.update(file).update(readFileSync(SRC + file))
  return hash.digest('hex')
}
