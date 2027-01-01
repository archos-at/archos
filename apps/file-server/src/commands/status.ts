import { type Config, readConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { trustedDataFolder } from '../install/index.ts'
import { serverName } from '../link/connect.ts'
import { logPath } from '../link/log.ts'
import { isRunning, readStatus, type Status } from '../link/status.ts'
import { folderRows, rowsBelow } from './folders.ts'
import { type Command, count, EXIT, explain, flag, moment, options, say, told, words } from './shell.ts'

function statusExit(config: Config, status: Status | null): number {
  if (!config.connection || status?.state === 'revoked' || status?.state === 'not_connected') return EXIT.notConnected
  if (!status) return EXIT.notRunning
  return status.state === 'connected' ? EXIT.fine : EXIT.away
}

function versionLine(running: Status | null): string {
  const version = running?.version ?? PROGRAM_VERSION
  const update = running?.update
  if (update === undefined || (update === null && running?.state !== 'connected')) return version
  return `${version}, ${update ? words.updates[update.state](update.version) : words.upToDate}`
}

const filesLine = ({ files, read, withoutText, waiting }: NonNullable<Status['reading']>): string =>
  waiting > 0 ? words.readSoFar(count(files), count(read + withoutText)) : words.allRead(count(files), count(withoutText))

export const status: Command = async (args) => {
  const { values } = options(args, { json: flag })
  const dataFolder = await trustedDataFolder()
  const config = readConfig(dataFolder)
  const written = readStatus(dataFolder)
  const running = isRunning(written) ? written : null
  const state = running?.state ?? (config.connection ? 'still' : 'not_connected')
  const code = statusExit(config, running)
  const { connection } = config
  if (values.json) {
    const shown = {
      server: serverName(),
      version: running?.version ?? PROGRAM_VERSION,
      update: running?.update,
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
  if (!connection && !running) {
    explain(new Problem('not_connected'))
    return code
  }
  const isLinked = state === 'connected'
  const rows: [string, string | null | undefined | false][] = [
    [words.state, running && (isLinked || state === 'away') ? words.stateSince(words.states[state], moment(running.since)) : words.states[running ? state : 'still']],
    [words.organization, connection && `${connection.organizationName ?? '?'} (${connection.workspace})`],
    [words.lastContact, !isLinked && written?.lastContactAt && moment(written.lastContactAt)],
    [words.version, versionLine(running)],
    [words.files, running?.reading && filesLine(running.reading)],
    ...(folderRows(config, running) as [string, string][]),
    [words.log, !isLinked && logPath(dataFolder)],
  ]
  say(rowsBelow(rows.filter((row): row is [string, string] => Boolean(row[1]))))
  for (const problem of [running?.problem, running?.update?.problem]) if (problem) say(`\n${told(problem as Problem)}`)
  return code
}
