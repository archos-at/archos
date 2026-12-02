import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { ZIP_PART_BYTES, ZipStream, ZipTooLargeError } from './writer'

function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
}

function collector() {
  const parts: { partNumber: number; body: Uint8Array }[] = []
  return {
    parts,
    sink: { putPart: async (partNumber: number, body: Uint8Array) => void parts.push({ partNumber, body }) },
    archive: () => {
      const size = parts.reduce((sum, part) => sum + part.body.byteLength, 0)
      const out = new Uint8Array(size)
      let at = 0
      for (const part of parts) {
        out.set(part.body, at)
        at += part.body.byteLength
      }
      return out
    },
  }
}

const text = (value: string) => new TextEncoder().encode(value)

describe('ZipStream', () => {
  it('writes files and folders, UTF-8 names included, into an archive that unpacks', async () => {
    const out = collector()
    const zip = new ZipStream(out.sink, 1024)
    zip.addDirectory('Pläne/Leer')
    await zip.addFile('Pläne/Grundriss.txt', streamOf(text('Erd'), text('geschoss')))
    await zip.finish()
    const files = unzipSync(out.archive())
    expect(Object.keys(files).sort()).toEqual(['Pläne/Grundriss.txt', 'Pläne/Leer/'])
    expect(strFromU8(files['Pläne/Grundriss.txt'])).toBe('Erdgeschoss')
  })

  it('uploads in parts of at least the part size, the last one excepted', async () => {
    const out = collector()
    const zip = new ZipStream(out.sink, 4 * ZIP_PART_BYTES)
    const big = new Uint8Array(ZIP_PART_BYTES / 2).fill(7)
    await zip.addFile('a.bin', streamOf(big, big, big))
    await zip.finish()
    expect(out.parts.map((part) => part.partNumber)).toEqual([1, 2])
    expect(out.parts[0].body.byteLength).toBeGreaterThanOrEqual(ZIP_PART_BYTES)
    expect(unzipSync(out.archive())['a.bin'].byteLength).toBe(3 * big.byteLength)
  })

  it('still writes one part for an archive smaller than a part', async () => {
    const out = collector()
    await new ZipStream(out.sink, 1024).finish()
    expect(out.parts).toHaveLength(1)
  })

  it('stops once the archive grows past its cap', async () => {
    const out = collector()
    const zip = new ZipStream(out.sink, 100)
    await expect(zip.addFile('a.bin', streamOf(new Uint8Array(200)))).rejects.toBeInstanceOf(ZipTooLargeError)
  })
})
