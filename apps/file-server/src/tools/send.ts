import { createHash } from 'node:crypto'
import type { FileHandle } from 'node:fs/promises'
import { identityOf, isSameFile, openProven } from '../folders/anchored.ts'
import type { Transfer } from '../server.ts'
import type { Located, LocatedOrNot } from './look.ts'
import type { Input, Output } from './schemas.ts'

type SentFile = Output<'send'>['files'][number]

const PIECE_BYTES = 1024 * 1024

class ChangedWhileRead extends Error {}

/** Exactly the file that was found, or an error in the stream: never the start of one and the end of another. */
function streamOf(handle: FileHandle, { identity }: Located, signal: AbortSignal): { stream: ReadableStream<Uint8Array>; hash: () => string; failure: () => unknown } {
  const hash = createHash('sha256')
  let position = 0
  let failure: unknown = null
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          signal.throwIfAborted()
          const wanted = Math.min(PIECE_BYTES, identity.size - position)
          const { bytesRead, buffer } = wanted > 0 ? await handle.read(Buffer.allocUnsafe(wanted), 0, wanted, position) : { bytesRead: 0, buffer: Buffer.alloc(0) }
          if (bytesRead > 0) {
            const piece = buffer.subarray(0, bytesRead)
            hash.update(piece)
            position += bytesRead
            controller.enqueue(new Uint8Array(piece.buffer, piece.byteOffset, piece.length))
          }
          if (position < identity.size && bytesRead > 0) return
          if (position < identity.size || !isSameFile(identityOf(await handle.stat()), identity)) throw new ChangedWhileRead()
          controller.close()
        } catch (error) {
          failure = error
          controller.error(error)
        }
      },
    },
    { highWaterMark: 1 },
  )
  return { stream, hash: () => hash.digest('hex'), failure: () => failure }
}

async function sendOne(place: Located, index: number, transfer: Transfer, signal: AbortSignal): Promise<SentFile> {
  const told = { path: place.shown, index, size: place.size, modified: new Date(place.modified).toISOString() }
  let handle: FileHandle
  try {
    handle = await openProven(place.path, place.identity)
  } catch (error) {
    return { ...told, problem: (error as NodeJS.ErrnoException).code === 'ECHANGED' ? 'changed' : 'unreadable' }
  }
  try {
    const { stream, hash, failure } = streamOf(handle, place, signal)
    try {
      await transfer.upload(index, stream, place.size)
    } catch (error) {
      signal.throwIfAborted()
      if (failure() instanceof ChangedWhileRead) return { ...told, problem: 'changed' }
      if (failure()) return { ...told, problem: 'unreadable' }
      throw error
    }
    return failure() ? { ...told, problem: 'changed' } : { ...told, sha256: hash() }
  } finally {
    await handle.close()
  }
}

export async function sendFiles(places: readonly LocatedOrNot[], input: Input<'send'>, transfer: Transfer, signal: AbortSignal): Promise<Output<'send'>> {
  let left = input.max_bytes
  const files: SentFile[] = []
  for (const [position, { path, index }] of input.files.entries()) {
    const place = places[position]
    if (!place || 'problem' in place) {
      files.push({ path: place?.path ?? path, index, problem: place?.problem === 'refused' ? 'refused' : 'not_found' })
      continue
    }
    if (place.size > left) {
      files.push({ path: place.shown, index, size: place.size, modified: new Date(place.modified).toISOString(), problem: 'too_large' })
      continue
    }
    const sent = await sendOne(place, index, transfer, signal)
    if (sent.sha256) left -= place.size
    files.push(sent)
  }
  return { files }
}
