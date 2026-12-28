import { Problem } from '../config/problem.ts'
import { ELEVATED } from '../install/administrator.ts'
import { applySettings, asAdministrator, installService, refuseAnotherService, startHidden, trustedDataFolder } from '../install/index.ts'
import { codeInName } from '../setup/code-in-name.ts'
import { openSetup } from '../setup/server.ts'
import { openAddress, openWindow } from '../setup/window.ts'
import { type Command, EXIT, flag, options, say, text, untilStopped, words } from './shell.ts'

export const setup: Command = async (args) => {
  const { values } = options(args, { code: text, workspace: text, 'no-browser': flag, [ELEVATED.slice(2)]: flag })
  if (process.platform === 'win32') {
    const code = await asAdministrator(['setup', ...args])
    if (code !== null) return code
  }
  const shows = !values['no-browser']
  const { dataFolder, problem } = await whereToKeep()
  if (problem && !shows) throw problem
  const { address, entered, finished, close } = await openSetup({
    dataFolder,
    problem,
    code: (values.code as string | undefined) ?? codeInName(process.execPath),
    workspace: (values.workspace as string | undefined) ?? process.env.FILE_SERVER_WORKSPACE,
    openAddress: shows ? openAddress : undefined,
    keeper: {
      install: async (account) => ({ wholeMachine: (await installService({ account })).scope === 'machine' }),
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
    return { dataFolder: await trustedDataFolder() }
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    return { dataFolder: '', problem: error }
  }
}

/** A double-click. On Windows it opened a black console, which goes as soon as this ends; the setup runs on without one. */
export const doubleClicked: Command = async () => {
  if (process.platform !== 'win32') return setup([])
  await startHidden(['setup', ELEVATED])
  say(words.setupOpens)
  return EXIT.fine
}
