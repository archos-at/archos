import { createHash } from 'node:crypto'
import type { FileHandle } from 'node:fs/promises'
import { identityOf, isSameFile, openProven } from '../folders/anchored.ts'
import type { Transfer } from '../server.ts'
import type { Located, LocatedOrNot } from './look.ts'
import type { Input, Output } from './schemas.ts'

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

const thrownAway: Transfer['upload'] = (stream) => stream.pipeTo(new WritableStream())

async function readWhole(place: Located, take: Transfer['upload'], signal: AbortSignal): Promise<Pick<Output<'send'>, 'sha256' | 'problem'>> {
  let handle: FileHandle
  try {
    handle = await openProven(place.path, place.identity)
  } catch (error) {
    return { problem: (error as NodeJS.ErrnoException).code === 'ECHANGED' ? 'changed' : 'unreadable' }
  }
  try {
    const { stream, hash, failure } = streamOf(handle, place, signal)
    try {
      await take(stream, place.size)
    } catch (error) {
      signal.throwIfAborted()
      if (failure() instanceof ChangedWhileRead) return { problem: 'changed' }
      if (failure()) return { problem: 'unreadable' }
      throw error
    }
    return failure() ? { problem: 'changed' } : { sha256: hash() }
  } finally {
    await handle.close()
  }
}

export async function sendFile(place: LocatedOrNot, { max_bytes: most, fingerprint }: Input<'send'>, transfer: Transfer, signal: AbortSignal): Promise<Output<'send'>> {
  if ('problem' in place) return { path: place.path, problem: place.problem === 'refused' ? 'refused' : 'not_found' }
  const told = { path: place.shown, size: place.size, modified: new Date(place.modified).toISOString() }
  if (fingerprint) return { ...told, ...(await readWhole(place, thrownAway, signal)) }
  return { ...told, ...(place.size > most ? { problem: 'too_large' as const } : await readWhole(place, transfer.upload, signal)) }
}
