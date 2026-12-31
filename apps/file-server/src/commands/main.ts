import { readConfig } from '../config/config.ts'
import { dataFolder as dataFolderHere } from '../config/data-folder.ts'
import { Problem } from '../config/problem.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { asAdministrator, installService, refuseAnotherService, supervise, trustedDataFolder, uninstallService } from '../install/index.ts'
import { ELEVATED } from '../install/administrator.ts'
import { prepareContainer } from '../install/container.ts'
import { disconnectServer } from '../link/connect.ts'
import { logPath } from '../link/log.ts'
import { runService } from '../link/service.ts'
import { start } from '../server.ts'
import { hasScreen } from '../setup/window.ts'
import { followSupervisor, reportIn, updateIfOffered, updateNews } from '../update/index.ts'
import { connect } from './connect.ts'
import { folders } from './folders.ts'
import { log } from './log.ts'
import { mcp } from './mcp.ts'
import { doubleClicked, setup } from './setup.ts'
import { sayShutOut } from './shut-out.ts'
import { asked, canAsk, type Command, complain, EXIT, explain, flag, options, say, text, untilStopped, usage, words } from './shell.ts'
import { status } from './status.ts'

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
    updateNews,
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
  await installService({ account: name ? { name, password } : undefined })
  say(words.installed)
  await sayShutOut()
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
  refuseAnotherService()
  const told = await disconnectServer(await trustedDataFolder()).catch(() => true)
  await uninstallService()
  say(words.removed)
  if (!told) complain(words.removedUntold)
  return EXIT.fine
}

const help: Command = async ([command = '']) => {
  say((Object.hasOwn(words.helpOf, command) && words.helpOf[command]) || words.help)
  return EXIT.fine
}

const version: Command = async () => {
  say(`file-server ${PROGRAM_VERSION}`)
  return EXIT.fine
}

const COMMANDS: Record<string, Command> = { setup, connect, folders, status, log, run, container, supervise: keepAlive, mcp, disconnect, install, uninstall, help, version }

const nothingAsked: Command = async () => {
  if (hasScreen()) return doubleClicked([])
  if (readConfig(await trustedDataFolder()).connection) return status([])
  if (canAsk()) return connect([])
  complain(words.noScreen)
  return EXIT.usage
}

export async function main(args: string[]): Promise<number> {
  const [first, ...rest] = args
  try {
    if (first === undefined) return await nothingAsked([])
    if (first === '--help' || first === '-h') return await help([])
    if (rest.includes('--help') || rest.includes('-h')) return await help([first])
    if (first === '--version' || first === '-v') return await version([])
    const command = COMMANDS[first] ?? (first.startsWith('--') ? setup : undefined)
    if (!command) throw usage(words.unknown(first))
    return await command(command === setup && first.startsWith('--') ? args : rest)
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    if (error.kind === 'closed' && process.platform !== 'win32') explain(new Problem('closed', { command: ['sudo file-server', ...args].join(' ') }))
    else explain(error)
    return error.kind === 'usage' ? EXIT.usage : error.kind === 'closed' ? EXIT.closed : EXIT.failed
  }
}
