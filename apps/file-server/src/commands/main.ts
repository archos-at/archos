import { createInterface } from 'node:readline/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util'
import { commandWords } from './words.ts'
import { folderArgument } from './folder-argument.ts'
import { type Config, isHidden, readConfig, type SharedFolder, withFolder, withFolders, withHidden, writeConfig } from '../config/config.ts'
import { dataFolder as dataFolderHere, personFolder, thisMachine } from '../config/data-folder.ts'
import { languageOfSystem } from '../config/language.ts'
import { wordsFor } from '../config/problem-words.ts'
import { Problem } from '../config/problem.ts'
import { DEFAULT_WORKSPACE, PROGRAM_VERSION } from '../config/product.ts'
import { asAdministrator, installService, serviceStatus, supervise, trustedDataFolder, uninstallService } from '../install/index.ts'
import { ELEVATED } from '../install/administrator.ts'
import { prepareContainer } from '../install/container.ts'
import { connectServer, disconnectServer, serverName } from '../link/connect.ts'
import { logPath } from '../link/log.ts'
import { runService } from '../link/service.ts'
import { isRunning, readStatus, type Status } from '../link/status.ts'
import { start } from '../server.ts'
import { openSetup } from '../setup/server.ts'
import { hasScreen, openBrowser } from '../setup/open-browser.ts'
import { followSupervisor, reportIn, updateIfOffered } from '../update/index.ts'

const language = languageOfSystem()
const words = commandWords(language)
const EXIT = { fine: 0, failed: 1, usage: 2, notConnected: 3, notRunning: 4, away: 5 } as const

const say = (text: string): void => void process.stdout.write(`${text}\n`)
const complain = (text: string): void => void process.stderr.write(`${text}\n`)
const usage = (text: string): Problem => new Problem('usage', { text })

function explain(problem: Problem): void {
  const { title, hint } = wordsFor(problem, language)
  complain(`${title}\n${hint}`)
}

type Command = (args: string[]) => Promise<number>

function options<const Options extends ParseArgsOptionsConfig>(args: string[], config: Options, positionals = 0) {
  try {
    const parsed = parseArgs({ args, options: config, allowPositionals: positionals > 0, strict: true })
    if (parsed.positionals.length > positionals) throw usage(words.unknown(parsed.positionals.at(-1)!))
    return parsed
  } catch (error) {
    if (error instanceof Problem) throw error
    throw usage((error as Error).message)
  }
}

const flag = { type: 'boolean' } as const
const text = { type: 'string' } as const
const texts = { type: 'string', multiple: true } as const

/** Ends when the system or the person asks for it. */
function untilStopped(): AbortSignal {
  const stop = new AbortController()
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => stop.abort())
  return stop.signal
}

async function asked(question: string): Promise<string> {
  const line = createInterface({ input: process.stdin, output: process.stderr })
  try {
    return (await line.question(question)).trim()
  } finally {
    line.close()
  }
}

const setup: Command = async (args) => {
  const { values } = options(args, { code: text, workspace: text, 'no-browser': flag, [ELEVATED.slice(2)]: flag })
  if (process.platform === 'win32') {
    const code = await asAdministrator(['setup', ...args])
    if (code !== null) return code
  }
  const dataFolder = await trustedDataFolder()
  const { address, finished, close } = await openSetup({
    dataFolder,
    code: values.code as string | undefined,
    workspace: (values.workspace as string | undefined) ?? process.env.FILE_SERVER_WORKSPACE,
    keeper: {
      install: async (account) => ({ wholeMachine: (await installService({ account })).scope === 'machine' }),
      apply: () => applyFolders(),
    },
  })
  if (!values['no-browser']) openBrowser(address)
  say(words.setupOpen(address))
  const stopped = untilStopped()
  await Promise.race([finished, new Promise((resolve) => stopped.addEventListener('abort', resolve, { once: true }))])
  await close()
  say(words.setupClosed)
  return EXIT.fine
}

/** The running service sees new settings by itself; only a unit that names the folders to write in has to be written anew. */
async function applyFolders(): Promise<void> {
  if (process.platform === 'linux' && (await serviceStatus()).state !== 'absent') await installService()
}

function wantedFolders(written: readonly string[] = [], saves: readonly string[] = [], hidden: readonly string[] = []): SharedFolder[] {
  const folders = withFolders(written.map(folderArgument), hidden)
  const unknown = saves.find((name) => !folders.some((folder) => folder.name === name))
  if (unknown !== undefined) throw new Problem('folder_unknown', { name: unknown })
  return folders.map((folder) => ({ ...folder, saves: saves.includes(folder.name) }))
}

const connect: Command = async (args) => {
  const { values } = options(args, { code: text, workspace: text, folder: texts, saves: texts, hide: texts })
  const dataFolder = await trustedDataFolder()
  const before = readConfig(dataFolder)
  const hidden = withHidden([...before.hidden, ...(values.hide ?? [])], values.folder ? [] : before.folders)
  const folders = values.folder ? wantedFolders(values.folder, values.saves, hidden) : before.folders
  if (folders.length === 0) throw usage(words.missing('--folder NAME=PATH'))
  const code = values.code ?? process.env.FILE_SERVER_CODE ?? (process.stdin.isTTY ? await asked(words.askCode) : undefined)
  if (!code) throw usage(words.missing('--code CODE'))
  const workspace = values.workspace ?? process.env.FILE_SERVER_WORKSPACE ?? before.connection?.workspace ?? DEFAULT_WORKSPACE
  if (values.hide) writeConfig(dataFolder, { ...before, hidden })
  const connection = await connectServer({ dataFolder, workspace, code, folders })
  say(words.connected(connection.organizationName, connection.workspace))
  await applyFolders()
  if (isRunning(readStatus(dataFolder))) say(words.runsAlready)
  else if (!process.env.FILE_SERVER_INSTALLS_NEXT) say(words.installNext)
  return EXIT.fine
}

const folderLine = ({ name, path, saves }: SharedFolder, problem: string | null = null): string =>
  [`  ${name}`, path, saves ? words.saves : '', problem ? words.unreachable : ''].filter(Boolean).join('  ')

const folderLines = ({ folders, hidden }: Config, status: Status | null = null): string => {
  const lines = folders.map((folder) => folderLine(folder, status?.folders.find(({ name }) => name === folder.name)?.problem))
  return [...(lines.length > 0 ? lines : [`  ${words.noFolders}`]), ...(hidden.length > 0 ? ['', words.hidden, ...hidden.map((name) => `  ${name}`)] : [])].join('\n')
}

const CHANGES: Record<string, (config: Config, which: string, saves?: boolean) => { config: Config; said: string }> = {
  add(config, which, saves) {
    const folders = withFolder(config.folders, { ...folderArgument(which), saves }, config.hidden)
    return { config: { ...config, folders }, said: words.folderAdded(folders.at(-1)!.name) }
  },
  remove(config, which) {
    const folders = config.folders.filter(({ name }) => name !== which)
    if (folders.length === config.folders.length) throw new Problem('folder_unknown', { name: which })
    return { config: { ...config, folders }, said: words.folderRemoved(which) }
  },
  hide: (config, which) => ({ config: { ...config, hidden: withHidden([...config.hidden, which], config.folders) }, said: words.folderHidden(which) }),
  unhide(config, which) {
    if (!isHidden(config.hidden, which)) throw new Problem('not_hidden', { name: which })
    return { config: { ...config, hidden: config.hidden.filter((name) => !isHidden([which], name)) }, said: words.folderUnhidden(which) }
  },
}

const folders: Command = async (args) => {
  const { values, positionals } = options(args, { saves: flag, json: flag }, 2)
  const [what = 'list', which] = positionals
  const dataFolder = await trustedDataFolder()
  const config = readConfig(dataFolder)
  if (what === 'list') {
    say(values.json ? JSON.stringify(config.folders, null, 2) : folderLines(config))
    return EXIT.fine
  }
  const change = Object.hasOwn(CHANGES, what) ? CHANGES[what] : undefined
  if (!change) throw usage(words.unknown(`folders ${what}`))
  if (!which) throw usage(words.missing(what === 'add' ? 'NAME=PATH' : 'NAME'))
  const { config: after, said } = change(config, which, values.saves)
  writeConfig(dataFolder, after)
  await applyFolders()
  say(said)
  return EXIT.fine
}

function statusExit(config: Config, status: Status | null): number {
  if (!config.connection || status?.state === 'revoked' || status?.state === 'not_connected') return EXIT.notConnected
  if (!status) return EXIT.notRunning
  return status.state === 'connected' ? EXIT.fine : EXIT.away
}

const status: Command = async (args) => {
  const { values } = options(args, { json: flag })
  const dataFolder = await trustedDataFolder()
  const config = readConfig(dataFolder)
  const written = readStatus(dataFolder)
  const running = isRunning(written) ? written : null
  const state = running?.state ?? (config.connection ? 'still' : 'not_connected')
  const code = statusExit(config, running)
  if (values.json) {
    const { connection } = config
    const shown = {
      server: serverName(),
      version: running?.version ?? PROGRAM_VERSION,
      running: running !== null,
      state,
      since: running?.since ?? null,
      lastContactAt: written?.lastContactAt ?? null,
      problem: running?.problem ?? null,
      workspace: connection?.workspace ?? null,
      organizationName: connection?.organizationName ?? null,
      folders: config.folders.map((folder) => ({ ...folder, problem: running?.folders.find(({ name }) => name === folder.name)?.problem ?? null })),
      hidden: config.hidden,
      reading: running?.reading ?? null,
      dataFolder,
    }
    say(JSON.stringify(shown, null, 2))
    return code
  }
  if (!config.connection && !running) {
    explain(new Problem('not_connected'))
    return code
  }
  const moment = (at: string) => new Date(at).toLocaleString(language)
  const count = (value: number) => value.toLocaleString(language)
  const rows: [string, string | null | undefined][] = [
    [words.state, words.states[state === 'not_connected' && !running ? 'still' : state]],
    [words.organization, config.connection && `${config.connection.organizationName ?? '?'} (${config.connection.workspace})`],
    [words.since, running && moment(running.since)],
    [words.lastContact, written?.lastContactAt && moment(written.lastContactAt)],
    [words.reading, running?.reading && words.readingOf(count(running.reading.read), count(running.reading.files), count(running.reading.withoutText))],
    [words.log, logPath(dataFolder)],
  ]
  const width = Math.max(...rows.map(([name]) => name.length))
  for (const [name, value] of rows) if (value) say(`${name.padEnd(width)}  ${value}`)
  if (running?.problem) {
    const { title, hint } = wordsFor(running.problem as Problem, language)
    say(`\n${title}\n${hint}`)
  }
  say(`\n${words.folders}`)
  say(folderLines(config, running))
  return code
}

const run: Command = async (args) => {
  options(args, {})
  const signal = untilStopped()
  followSupervisor()
  const dataFolder = dataFolderHere()
  if (process.stdout.isTTY) say(words.runStarted(logPath(dataFolder)))
  await runService({
    dataFolder,
    startServer: start,
    signal,
    onContact: reportIn,
    onUpdate: (offer, log) => void updateIfOffered(offer, { dataFolder, log }),
  })
  return EXIT.fine
}

const container: Command = async (args) => {
  await prepareContainer({ dataFolder: dataFolderHere() })
  return run(args)
}

const keepAlive: Command = async (args) => {
  const { values } = options(args, { data: text })
  await supervise({ dataFolder: values.data ?? dataFolderHere(), signal: untilStopped() })
  return EXIT.fine
}

const mcp: Command = async (args) => {
  const { values } = options(args, { folder: texts, saves: texts, hide: texts })
  const hidden = withHidden(values.hide ?? [], [])
  const shared = wantedFolders(values.folder, values.saves, hidden)
  if (shared.length === 0) throw usage(words.missing('--folder PATH'))
  const mine = createHash('sha256').update(JSON.stringify(shared.map(({ path }) => path))).digest('hex').slice(0, 16)
  const server = start({ folders: shared, hidden, dataFolder: join(personFolder(thisMachine()), 'mcp', mine) })
  await Promise.race([server.serveStdio(), new Promise((resolve) => untilStopped().addEventListener('abort', resolve, { once: true }))])
  await server.stop()
  return EXIT.fine
}

const disconnect: Command = async (args) => {
  options(args, {})
  const told = await disconnectServer(await trustedDataFolder())
  say(words.disconnected)
  if (!told) complain(words.removedUntold)
  return EXIT.fine
}

const install: Command = async (args) => {
  const { values } = options(args, { account: text, [ELEVATED.slice(2)]: flag })
  if (process.platform === 'win32') {
    const code = await asAdministrator(['install', ...args])
    if (code !== null) return code
  }
  const name = values.account as string | undefined
  const password = process.env.FILE_SERVER_PASSWORD ?? ''
  if (name && !password) throw usage(words.missing('FILE_SERVER_PASSWORD'))
  const { dataFolder } = await installService({ account: name ? { name, password } : undefined })
  say(words.installed)
  say(words.installedAs(dataFolder))
  return EXIT.fine
}

const uninstall: Command = async (args) => {
  const { values } = options(args, { yes: flag, [ELEVATED.slice(2)]: flag })
  if (process.platform === 'win32') {
    const code = await asAdministrator(['uninstall', ...args])
    if (code !== null) return code
  }
  if (!values.yes && !words.yes.test(process.stdin.isTTY ? await asked(words.reallyRemove) : '')) {
    say(words.notRemoved)
    return EXIT.failed
  }
  const told = await disconnectServer(await trustedDataFolder()).catch(() => true)
  await uninstallService()
  say(words.removed)
  if (!told) complain(words.removedUntold)
  return EXIT.fine
}

const help: Command = async () => {
  say(words.help)
  return EXIT.fine
}

const version: Command = async () => {
  say(`file-server ${PROGRAM_VERSION}`)
  return EXIT.fine
}

const COMMANDS: Record<string, Command> = { setup, connect, folders, status, run, container, supervise: keepAlive, mcp, disconnect, install, uninstall, help, version }

const nothingAsked: Command = async () => {
  if (hasScreen()) return setup([])
  if (readConfig(await trustedDataFolder()).connection) return status([])
  complain(words.noScreen)
  return EXIT.usage
}

export async function main(args: string[]): Promise<number> {
  const [first, ...rest] = args
  try {
    if (first === undefined) return await nothingAsked([])
    if (first === '--help' || first === '-h' || rest.includes('--help')) return await help([])
    if (first === '--version' || first === '-v') return await version([])
    const command = COMMANDS[first] ?? (first.startsWith('--') ? setup : undefined)
    if (!command) throw usage(words.unknown(first))
    return await command(command === setup && first.startsWith('--') ? args : rest)
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    explain(error)
    return error.kind === 'usage' ? EXIT.usage : EXIT.failed
  }
}
