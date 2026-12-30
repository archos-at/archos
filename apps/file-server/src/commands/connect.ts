import { readdirSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { isHidden, nameOf, readConfig, type SharedFolder, type WantedFolder, withFolder, withHidden, writeConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { DEFAULT_WORKSPACE } from '../config/product.ts'
import { trustedDataFolder } from '../install/index.ts'
import { connectServer, officeOf } from '../link/connect.ts'
import { isRunning, readStatus } from '../link/status.ts'
import { readableCode } from '../link/wire.ts'
import { codeInName } from '../setup/code-in-name.ts'
import { sharedHere } from '../setup/disks.ts'
import { lookInside } from '../setup/inside.ts'
import { soundsPrivate } from '../setup/private-names.ts'
import { together } from '../setup/repeated-names.ts'
import { folderArgument } from './folder-argument.ts'
import { applied, wantedFolders } from './folders.ts'
import { namesIn, proofOf, whereabouts } from './hidden.ts'
import { asked, canAsk, type Command, complain, EXIT, explain, options, quiet, say, table, text, texts, usage, words } from './shell.ts'

const MOST_CODES = 3
export const isYes = (answer: string): boolean => answer === '' || words.yes.test(answer)
const aside = (text: string): string => quiet(text, process.stderr)

function completed(written: string): [string[], string] {
  const path = written.replace(/^[^\\/=]+=/, '')
  const folder = path.endsWith(sep) ? path : dirname(path)
  const begun = path.endsWith(sep) ? '' : basename(path)
  try {
    const found = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name.startsWith(begun) && (begun !== '' || !entry.name.startsWith('.')))
    return [found.map(({ name }) => join(folder, name) + sep), path]
  } catch {
    return [[], path]
  }
}

/** The folders this server gives the office are offered by number; anything else is a path. */
async function askFolders(hidden: readonly string[]): Promise<SharedFolder[]> {
  const offered = await sharedHere()
  const inside = await Promise.all(offered.map(({ path }) => lookInside(path)))
  complain(`\n${words.whichFolders}\n`)
  if (offered.length > 0) complain(`${table(offered.map(({ name, path }, index) => [String(index + 1), name, ...[path, inside[index] ? words.inside(inside[index].folders, inside[index].latest) : ''].map(aside)]), '  ')}\n`)
  let folders: SharedFolder[] = []
  for (;;) {
    const answer = await asked(folders.length > 0 ? words.anotherFolder : offered.length > 0 ? words.numberOrPath : words.pathOfFolder, completed)
    if (answer === '' && folders.length > 0) return folders
    const numbers = /^\d+(?:[\s,]+\d+)*$/.test(answer) ? answer.split(/[\s,]+/) : null
    const picked: (WantedFolder | undefined)[] = numbers ? numbers.map((number) => offered[Number(number) - 1]) : answer === '' ? [] : [folderArgument(answer)]
    try {
      if (picked.includes(undefined)) complain(words.noSuchNumber)
      else for (const one of picked) folders = withFolder(folders, one!, hidden)
      if (numbers && folders.length > 0) return folders
    } catch (error) {
      if (!(error instanceof Problem)) throw error
      explain(error)
    }
  }
}

/** Fees, wages and staff, found by their names: one question, and only when there are such folders. */
async function askPrivate(folders: readonly SharedFolder[]): Promise<string[]> {
  const isShared = (name: string): boolean => folders.some((folder) => isHidden([name], folder.name) || isHidden([name], nameOf(folder.path)))
  const all = await namesIn(folders)
  const found = together(all).filter(({ name }) => soundsPrivate(name) && !isShared(name))
  if (found.length === 0) return []
  complain(`\n${words.privateFound}\n\n${table(found.map(({ name }) => [name, aside(whereabouts(name, all))]), '  ')}\n`)
  const answer = await asked(words.keepPrivate)
  return isYes(answer) ? found.map(({ name }) => name) : []
}

async function readCode(given: string | undefined): Promise<string> {
  const code = given ?? (canAsk() ? await asked(words.askCode) : undefined)
  if (!code) throw usage(words.missing('--code CODE'))
  if (!readableCode(code)) throw new Problem('code_missing')
  return code
}

/** A code that was typed wrongly or is used up is asked for again while somebody is there. */
async function withCode<Answer>(given: string | undefined, use: (code: string) => Promise<Answer>): Promise<Answer> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await use(await readCode(tries === 1 ? given : undefined))
    } catch (error) {
      const again = error instanceof Problem && (error.kind === 'code' || error.kind === 'code_missing') && canAsk() && tries < MOST_CODES
      if (!again) throw error
      explain(error)
    }
  }
}

const agreed = async (office: string): Promise<boolean> => isYes(await asked(words.connectWith(office)))

export const connect: Command = async (args) => {
  const { values } = options(args, { code: text, workspace: text, folder: texts, saves: texts, hide: texts })
  const dataFolder = await trustedDataFolder()
  const before = readConfig(dataFolder)
  const written = values.code ?? process.env.FILE_SERVER_CODE
  const handed = written ?? codeInName(process.execPath)
  if (handed && !readableCode(handed) && !canAsk()) throw new Problem('code_missing')
  const workspace = values.workspace ?? process.env.FILE_SERVER_WORKSPACE ?? before.connection?.workspace ?? DEFAULT_WORKSPACE
  const asks = !values.folder && before.folders.length === 0 && canAsk()
  const given = canAsk() && (asks || !written) ? await withCode(handed, async (code) => ((await agreed(await officeOf({ dataFolder, workspace, code }))) ? code : null)) : handed
  if (given === null) {
    complain(words.nothingConnected)
    return EXIT.failed
  }
  let hidden = withHidden([...before.hidden, ...(values.hide ?? [])], values.folder ? [] : before.folders)
  const folders = values.folder ? wantedFolders(values.folder, values.saves, hidden) : asks ? await askFolders(hidden) : before.folders
  if (folders.length === 0) throw usage(words.missing('--folder NAME=PATH'))
  if (asks && hidden.length === 0) hidden = withHidden(await askPrivate(folders), folders)
  writeConfig(dataFolder, { ...before, folders, hidden })
  const connection = await withCode(given, (code) => connectServer({ dataFolder, workspace, code, folders }))
  if (asks) complain('')
  say(words.connected(connection.organizationName, connection.workspace))
  for (const name of values.hide ?? []) say((await proofOf(name, folders)).said)
  await applied()
  if (isRunning(readStatus(dataFolder))) say(words.runsAlready)
  else if (!process.env.FILE_SERVER_INSTALLS_NEXT) say(words.installNext)
  return EXIT.fine
}
