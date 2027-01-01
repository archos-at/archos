import { win32 } from 'node:path'

type Environment = Record<string, string | undefined>

/** A program of Windows by its full path: a bare name is looked for in the current folder first, and that may be the downloads. */
export const system32 = (name: string, env: Environment = process.env): string => win32.join(env.SystemRoot ?? 'C:\\Windows', 'System32', name)

const ANSWERS_IN_UTF8 = '[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\n'

export interface PowershellCall {
  command: string
  args: string[]
  env: NodeJS.ProcessEnv
}

/** How Windows PowerShell runs a script. Values travel in the environment, so nothing somebody typed is ever part of the script; the modules of a PowerShell 7 above it stay out. */
export function powershellCall(script: string, values: Record<string, string> = {}, env: Environment = process.env): PowershellCall {
  const inherited = Object.entries(env).filter(([name]) => name.toLowerCase() !== 'psmodulepath')
  return {
    command: system32('WindowsPowerShell\\v1.0\\powershell.exe', env),
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ANSWERS_IN_UTF8 + script],
    env: { ...Object.fromEntries(inherited), ...values },
  }
}
