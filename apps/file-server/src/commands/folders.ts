import { type Config, isHidden, readConfig, type SharedFolder, withFolder, withFolders, withHidden, writeConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { applySettings, trustedDataFolder } from '../install/index.ts'
import type { Status } from '../link/status.ts'
import { folderArgument } from './folder-argument.ts'
import { proofOf } from './hidden.ts'
import { asked, canAsk, type Command, EXIT, flag, options, quiet, say, table, usage, words } from './shell.ts'

export function wantedFolders(written: readonly string[] = [], saves: readonly string[] = [], hidden: readonly string[] = []): SharedFolder[] {
  const folders = withFolders(written.map(folderArgument), hidden)
  const unknown = saves.find((name) => !folders.some((folder) => folder.name === name))
  if (unknown !== undefined) throw new Problem('folder_unknown', { name: unknown })
  return folders.map((folder) => ({ ...folder, saves: saves.includes(folder.name) }))
}

/** What is shared and what is not, as rows below one another. */
export const folderRows = ({ folders, hidden }: Config, status: Status | null = null): string[][] => [
  [words.folders, folders.length === 0 ? words.noFolders : table(folders.map(({ name, path, saves }) => [name, quiet(path), [saves && words.saves, status?.folders.find((one) => one.name === name)?.problem && words.unreachable].filter(Boolean).join(', ')]))],
  ...(hidden.length > 0 ? [[words.hidden, hidden.join(', ')]] : []),
]

export async function applied(): Promise<void> {
  if (await applySettings()) say(words.startedAnew)
}

/** The name as it was written is hidden before this asks, so nothing lies open while somebody thinks about it. */
async function hiddenOrMeant(config: Config, which: string): Promise<string> {
  const { said, near } = await proofOf(which, config.folders)
  const [meant, ...others] = near.filter((name) => !isHidden(config.hidden, name) && !isHidden(config.folders.map((folder) => folder.name), name))
  if (meant === undefined || others.length > 0 || !canAsk() || !words.yes.test(await asked(words.hideInstead(which, meant)))) return said
  writeConfig(await trustedDataFolder(), { ...config, hidden: withHidden([...config.hidden.filter((name) => !isHidden([which], name)), meant], config.folders) })
  await applied()
  return (await proofOf(meant, config.folders)).said
}

const CHANGES: Record<string, (config: Config, which: string, saves?: boolean) => { config: Config; said: string | (() => Promise<string>) }> = {
  add(config, which, saves) {
    const folders = withFolder(config.folders, { ...folderArgument(which), saves }, config.hidden)
    return { config: { ...config, folders }, said: words.folderAdded(folders.at(-1)!.name) }
  },
  remove(config, which) {
    const folders = config.folders.filter(({ name }) => name !== which)
    if (folders.length === config.folders.length) throw new Problem('folder_unknown', { name: which })
    return { config: { ...config, folders }, said: words.folderRemoved(which) }
  },
  hide(config, which) {
    const after = { ...config, hidden: withHidden([...config.hidden, which], config.folders) }
    return { config: after, said: () => hiddenOrMeant(after, which) }
  },
  unhide(config, which) {
    if (!isHidden(config.hidden, which)) throw new Problem('not_hidden', { name: which })
    return { config: { ...config, hidden: config.hidden.filter((name) => !isHidden([which], name)) }, said: words.folderUnhidden(which) }
  },
}

export const folders: Command = async (args) => {
  const { values, positionals } = options(args, { saves: flag, json: flag }, 2)
  const [what = 'list', which] = positionals
  const dataFolder = await trustedDataFolder()
  const config = readConfig(dataFolder)
  if (what === 'list') {
    say(values.json ? JSON.stringify(config.folders, null, 2) : rowsBelow(folderRows(config)))
    return EXIT.fine
  }
  const change = Object.hasOwn(CHANGES, what) ? CHANGES[what] : undefined
  if (!change) throw usage(words.unknown(`folders ${what}`))
  if (!which) throw usage(words.missing(what === 'add' ? 'NAME=PATH' : 'NAME'))
  const { config: after, said } = change(config, which, values.saves)
  writeConfig(dataFolder, after)
  await applied()
  say(typeof said === 'string' ? said : await said())
  return EXIT.fine
}

/** Each name once at the left, and what has more than one line kept in its column. */
export function rowsBelow(rows: readonly (readonly string[])[]): string {
  return table(rows.flatMap(([name = '', value = '']) => value.split('\n').map((line, index) => [quiet(index === 0 ? name : ''), line])))
}
