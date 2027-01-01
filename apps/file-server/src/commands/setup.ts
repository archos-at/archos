import { once } from 'node:events'
import { readConfig } from '../config/config.ts'
import { asProblem, Problem } from '../config/problem.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { ELEVATED } from '../install/administrator.ts'
import { applySettings, asAdministrator, installService, refuseAnotherService, setupForEverybody, startAnew, trustedDataFolder, uninstallService } from '../install/index.ts'
import { codeInName } from '../setup/code-in-name.ts'
import { olderVersion } from '../setup/older-version.ts'
import { openSetup } from '../setup/server.ts'
import { canShowPage, openAddress, openWindow } from '../setup/window.ts'
import { connect, isYes } from './connect.ts'
import { sayShutOut } from './shut-out.ts'
import { asked, canAsk, type Command, complain, EXIT, explain, flag, options, say, text, untilStopped, words } from './shell.ts'
import { status } from './status.ts'

export const setup: Command = async (args) => {
  const { values } = options(args, { code: text, workspace: text, 'no-browser': flag, [ELEVATED.slice(2)]: flag })
  if (process.platform === 'win32') {
    const code = await asAdministrator(['setup', ...args])
    if (code !== null) return code
  }
  const [code, workspace] = [values.code, values.workspace] as (string | undefined)[]
  const shows = !values['no-browser']
  if (shows && !canShowPage()) {
    const given = [...(code ? ['--code', code] : []), ...(workspace ? ['--workspace', workspace] : [])]
    return args.includes(ELEVATED) ? untilRead(() => inConsole(given)) : inConsole(given)
  }
  const { dataFolder, problem } = await whereToKeep()
  if (problem && !shows && !values.elevated) throw problem
  const { address, entered, finished, close } = await openSetup({
    dataFolder,
    problem,
    code: code ?? codeInName(process.execPath),
    workspace: workspace ?? process.env.FILE_SERVER_WORKSPACE,
    openAddress: shows ? openAddress : undefined,
    keeper: {
      install: async (account) => {
        const { scope, onMac } = await installService({ account })
        return { wholeMachine: scope === 'machine', onMac }
      },
      remove: uninstallService,
      apply: async () => void (await applySettings()),
    },
  })
  const window = shows ? openWindow(address, { entered }) : null
  say(shows ? words.setupOpen(address) : words.setupWaits(address))
  const stopped = new Promise((resolve) => untilStopped().addEventListener('abort', resolve, { once: true }))
  await Promise.race([finished, stopped, ...(window ? [window.closed] : [])])
  await close()
  await window?.close()
  say(words.setupClosed)
  return EXIT.fine
}

/** What stands in the way is shown in the window: whoever double-clicked has nothing else to look at. */
async function whereToKeep(): Promise<{ dataFolder: string; problem?: Problem }> {
  try {
    refuseAnotherService()
    const dataFolder = await trustedDataFolder()
    readConfig(dataFolder)
    return { dataFolder }
  } catch (error) {
    const problem = asProblem(error)
    const forAdministrators = problem.kind === 'closed' && process.platform !== 'win32'
    return { dataFolder: '', problem: forAdministrators ? new Problem('closed', { command: 'sudo file-server setup' }) : problem }
  }
}

async function inConsole(given: string[]): Promise<number> {
  say(words.noBrowser)
  refuseAnotherService()
  const dataFolder = await trustedDataFolder()
  if (readConfig(dataFolder).connection) {
    const older = olderVersion(dataFolder)
    if (older === null || !canAsk() || !isYes(await asked(words.renew(older, PROGRAM_VERSION)))) return status([])
  } else {
    process.env.FILE_SERVER_INSTALLS_NEXT = 'yes'
    const connected = await connect(given)
    if (connected !== EXIT.fine) return connected
  }
  await installService()
  say(words.installed)
  await sayShutOut()
  return EXIT.fine
}

/** A console that was opened for this program closes with it, so its last words wait for somebody to read them. */
async function untilRead(work: () => Promise<number>): Promise<number> {
  const code = await work().catch((error: unknown) => {
    explain(asProblem(error))
    return EXIT.failed
  })
  if (!canAsk()) return code
  complain(`\n${words.anyKey}`)
  process.stdin.setRawMode(true).resume()
  await once(process.stdin, 'data')
  process.stdin.setRawMode(false).pause()
  return code
}

/** A double-click. On Windows it opened a black console, which goes as soon as the setup runs without one. */
export const doubleClicked: Command = async () => {
  const forEverybody = await setupForEverybody(words.forEverybody)
  if (forEverybody !== null) {
    openAddress(forEverybody)
    return EXIT.fine
  }
  if (process.platform !== 'win32') return setup([])
  say(words.setupOpens)
  try {
    const code = await startAnew(['setup'], canShowPage() ? 'Hidden' : 'Normal')
    if (code !== EXIT.fine) throw new Problem('internal', { reason: `start ${code}` })
    return code
  } catch (error) {
    return untilRead(() => Promise.reject(error as Error))
  }
}
