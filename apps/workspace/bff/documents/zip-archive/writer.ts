import { Zip, ZipPassThrough } from 'fflate'

export const ZIP_PART_BYTES = 8 * 1024 * 1024

export interface ZipSink {
  putPart(partNumber: number, body: Uint8Array): Promise<void>
}

function joined(chunks: readonly Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

export class ZipStream {
  private pending: Uint8Array[] = []
  private pendingBytes = 0
  private parts = 0
  private failure: Error | null = null
  private ended = false
  readonly zip: Zip
  written = 0

  constructor(private readonly sink: ZipSink, private readonly maxBytes: number) {
    this.zip = new Zip((error, chunk, final) => {
      if (error) {
        this.failure = error
        return
      }
      this.pending.push(chunk)
      this.pendingBytes += chunk.byteLength
      this.written += chunk.byteLength
      if (final) this.ended = true
    })
  }

  addDirectory(path: string): void {
    const entry = new ZipPassThrough(`${path}/`)
    this.zip.add(entry)
    entry.push(new Uint8Array(0), true)
  }

  async addFile(path: string, body: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<void> {
    const entry = new ZipPassThrough(path)
    this.zip.add(entry)
    const reader = body.getReader()
    try {
      for (;;) {
        if (signal?.aborted) throw new Error('the slice was aborted')
        const { done, value } = await reader.read()
        if (done) break
        entry.push(value)
        await this.flush(false)
      }
    } finally {
      reader.releaseLock()
    }
    entry.push(new Uint8Array(0), true)
    await this.flush(false)
  }

  async finish(): Promise<number> {
    this.zip.end()
    if (!this.ended) throw new Error('the archive did not end')
    await this.flush(true)
    return this.parts
  }

  private async flush(all: boolean): Promise<void> {
    if (this.failure) throw this.failure
    if (this.written > this.maxBytes) throw new ZipTooLargeError()
    if (this.pendingBytes < ZIP_PART_BYTES && !(all && (this.pendingBytes > 0 || this.parts === 0))) return
    const body = joined(this.pending, this.pendingBytes)
    this.pending = []
    this.pendingBytes = 0
    this.parts += 1
    await this.sink.putPart(this.parts, body)
  }
}

export class ZipTooLargeError extends Error {
  override name = 'ZipTooLargeError'
  constructor() {
    super('the archive grew past its cap while it was written')
  }
}
