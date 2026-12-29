import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { type SharedFolder, withHidden } from '../config/config.ts'
import { personFolder, thisMachine } from '../config/data-folder.ts'
import { start } from '../server.ts'
import { wantedFolders } from './folders.ts'
import { type Command, EXIT, options, texts, untilStopped, usage, words } from './shell.ts'

const KEPT_MS = 30 * 24 * 60 * 60 * 1000

/** Each set of folders has its own list of texts. One nobody used for a month goes. */
function textsFor(folders: readonly SharedFolder[]): string {
  const all = join(process.env.FILE_SERVER_DATA ?? personFolder(thisMachine()), 'mcp')
  const mine = join(all, createHash('sha256').update(JSON.stringify(folders.map(({ path }) => path))).digest('hex').slice(0, 16))
  mkdirSync(mine, { recursive: true, mode: 0o700 })
  utimesSync(mine, new Date(), new Date())
  for (const name of readdirSync(all)) {
    const other = join(all, name)
    if (Date.now() - (statSync(other, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > KEPT_MS) rmSync(other, { recursive: true, force: true })
  }
  return mine
}

export const mcp: Command = async (args) => {
  const { values } = options(args, { folder: texts, saves: texts, hide: texts })
  const hidden = withHidden(values.hide ?? [], [])
  const shared = wantedFolders(values.folder, values.saves, hidden)
  if (shared.length === 0) throw usage(words.missing('--folder PATH'))
  const server = start({ folders: shared, hidden, dataFolder: textsFor(shared) })
  await Promise.race([server.serveStdio(), new Promise((resolve) => untilStopped().addEventListener('abort', resolve, { once: true }))])
  await server.stop()
  return EXIT.fine
}
