import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { readIfThere, writePrivateFile } from './private-file.ts'

export const MACHINE_ID_FILE = 'machine-id'
export const machineIdSchema = z.uuid()

/** By this the workspace knows this machine again, whatever it is called. Made once, and kept when the connection ends. */
export function machineId(dataFolder: string): string {
  const path = join(dataFolder, MACHINE_ID_FILE)
  const kept = machineIdSchema.safeParse(readIfThere(path)?.trim())
  if (kept.success) return kept.data
  const made = randomUUID()
  writePrivateFile(path, `${made}\n`)
  return made
}
