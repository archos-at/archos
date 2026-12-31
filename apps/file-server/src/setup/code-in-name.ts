import { win32 } from 'node:path'
import { readableCode } from '../link/wire.ts'

const CODE = /(?<![A-Z0-9])[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}(?![A-Z0-9])/gi

/** The code the workspace wrote into the name of the program it handed out, whatever a browser added when the same name was there already. */
export function codeInName(program: string): string | undefined {
  const found = win32.basename(program).match(CODE)?.at(-1)
  return (found && readableCode(found)) ?? undefined
}
