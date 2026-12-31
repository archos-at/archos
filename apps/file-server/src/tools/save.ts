import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { open, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Scope } from '../folders/resolve.ts'
import type { HelperPool } from '../helpers/pool.ts'
import type { Transfer } from '../server.ts'
import { ToolError } from './errors.ts'
import { draftNoteOf } from './look.ts'
import type { Input, Output } from './schemas.ts'

const CREATE_SILENT_MS = 15 * 60_000
const CHECK_SILENT_MS = 30_000

/** Where a file waits until it is whole. Emptied at every start but for the notes of what was being written into an office's folder. */
export function emptyIncoming(dataFolder: string): string {
  const incoming = path.join(dataFolder, 'incoming')
  mkdirSync(incoming, { recursive: true, mode: 0o700 })
  for (const name of readdirSync(incoming)) if (name !== draftNoteOf(path.parse(name).name)) rmSync(path.join(incoming, name), { recursive: true, force: true })
  return incoming
}

const clearDraft = (look: HelperPool, note: string): Promise<void> => look.run('clearDraft', { note }, { silentMs: CHECK_SILENT_MS })

/** Takes away what an interruption left half written. A folder that is out of reach is tried again at the next start. */
export async function clearDrafts(look: HelperPool, incoming: string): Promise<void> {
  await Promise.allSettled(readdirSync(incoming).map((name) => clearDraft(look, path.join(incoming, name))))
}

async function receive(input: Input<'save'>, transfer: Transfer, into: string, signal: AbortSignal): Promise<void> {
  const hash = createHash('sha256')
  let size = 0
  const file = await open(into, 'wx', 0o600)
  try {
    for await (const piece of await transfer.download()) {
      signal.throwIfAborted()
      size += piece.length
      if (size > input.size) break
      hash.update(piece)
      await file.writeFile(piece)
    }
  } finally {
    await file.close()
  }
  if (size !== input.size || hash.digest('hex') !== input.sha256.toLowerCase()) throw new ToolError('internal', 'The file did not arrive as it was sent. Nothing was saved.')
}

/** The office's folder is not touched before the file has arrived whole, and once it is being written nobody interrupts. */
export async function saveFile(scope: Scope, input: Input<'save'>, transfer: Transfer, look: HelperPool, incoming: string, signal: AbortSignal): Promise<Output<'save'>> {
  const group = scope.shared.name
  await look.run('create', { scope, written: input.path, from: null }, { silentMs: CHECK_SILENT_MS, signal, group })
  const from = path.join(incoming, randomUUID())
  try {
    await receive(input, transfer, from, signal)
    signal.throwIfAborted()
    return await look.run<Output<'save'>>('create', { scope, written: input.path, from }, { silentMs: CREATE_SILENT_MS, first: true, group })
  } finally {
    await rm(from, { force: true })
    if (existsSync(draftNoteOf(from))) void clearDraft(look, draftNoteOf(from)).catch(() => {})
  }
}
