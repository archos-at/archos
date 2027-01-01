import { thisMachine } from '../config/data-folder.ts'
import { Problem } from '../config/problem.ts'
import { type Console, elevated } from './windows.ts'

/** Added when a program starts itself again with more rights, so that it can never do so twice. */
export const ELEVATED = '--elevated'

export const startAnew = (args: readonly string[], console: Console): Promise<number> => elevated([...args, ELEVATED], console)

/** Null when this program runs as administrator already; otherwise the exit code of the same command run again with the rights. */
export async function asAdministrator(args: readonly string[]): Promise<number | null> {
  if (thisMachine().administrator) return null
  if (process.platform !== 'win32' || args.includes(ELEVATED)) throw new Problem('no_rights', { path: process.execPath })
  return elevated([...args, ELEVATED])
}
