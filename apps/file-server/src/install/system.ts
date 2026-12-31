import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Problem } from '../config/problem.ts'

const PATIENCE_MS = 180_000

export interface Ran {
  code: number
  said: string
}

/** Runs one of the system's own programs. Its words are kept short: they go to a person when it refuses. */
export async function ask(command: string, args: readonly string[], env: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env): Promise<Ran> {
  try {
    const { stdout } = await promisify(execFile)(command, [...args], { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8', env: { ...base, LC_ALL: 'C', ...env } })
    return { code: 0, said: stdout.trim() }
  } catch (error) {
    const { code, stderr, stdout } = error as { code?: number | string; stderr?: string; stdout?: string }
    if (code === 'ENOENT') throw new Problem('no_service_manager', { command })
    return { code: typeof code === 'number' ? code : 1, said: (stderr || stdout || '').trim().slice(-500) }
  }
}

export async function must(command: string, args: readonly string[], env?: Record<string, string>): Promise<string> {
  const { code, said } = await ask(command, args, env)
  if (code !== 0) throw new Problem('service_refused', { command: [command, ...args].join(' ').slice(0, 200), said })
  return said
}
