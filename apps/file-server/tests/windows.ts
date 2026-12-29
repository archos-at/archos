import { vi } from 'vitest'

interface Windows {
  env?: Record<string, string | undefined>
  stdin?: unknown
}

/** This process as it is, only that it takes the computer for Windows. */
export function asWindows({ env = {}, stdin = process.stdin }: Windows = {}): void {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' }, stdin: { value: stdin } }))
}
