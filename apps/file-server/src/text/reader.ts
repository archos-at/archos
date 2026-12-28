import { availableParallelism } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type { SharedFolder } from '../server.ts'
import { HelperDied, HelperPool, HelperSilent } from '../helpers/pool.ts'
import type { Located, Scanned } from '../tools/look.ts'
import { type Extraction, PATIENCE_MS } from './extract.ts'
import type { ReadText, StoredText, Texts } from './store.ts'

const EXTRACTION_MS = PATIENCE_MS + 15_000
const WALK_SILENT_MS = 60_000
const AT_ONCE = Math.max(1, Math.min(4, availableParallelism() - 1))
const BATCH = 1000
const REST_MS = 10 * 60_000
const REST_PER_SCAN = 40
const STEP_ASIDE_MS = 500
const UNREADABLE: ReadText = { state: 'unreadable', pages: 0, gaps: [], againAt: null, original: null, key: null }

export interface Counts {
  files: number
  read: number
  withoutText: number
  waiting: number
}

interface Reading {
  done: Promise<StoredText | null>
  drop: () => void
  wanted: number
}

const keyOf = ({ path, size, modified }: Located): string => `${path}\0${size}\0${modified}`

/** Gets the text of files into the list: at once for a question, and ahead of time, newest first, when nobody asks. */
export class TextReader {
  readonly #texts: Texts
  readonly #folders: readonly SharedFolder[]
  readonly #look: HelperPool
  readonly #asked = new HelperPool('extract', { most: AT_ONCE })
  readonly #ahead = new HelperPool('extract', { most: 1, low: true })
  readonly #reading = new Map<string, Reading>()
  readonly #counts = new Map<string, Counts>()
  readonly #stop = new AbortController()
  readonly #log: (line: string) => void
  #background: Promise<void> = Promise.resolve()

  constructor({ texts, folders, look, log }: { texts: Texts; folders: readonly SharedFolder[]; look: HelperPool; log: (line: string) => void }) {
    this.#texts = texts
    this.#folders = folders
    this.#look = look
    this.#log = log
  }

  get counts(): Counts | null {
    if (this.#folders.length === 0 || this.#counts.size < this.#folders.length) return null
    const total: Counts = { files: 0, read: 0, withoutText: 0, waiting: 0 }
    for (const one of this.#counts.values()) for (const name of Object.keys(total) as (keyof Counts)[]) total[name] += one[name]
    return total
  }

  /** The text of one file, read now unless it is known. Null when `signal` ended the wait; what has begun goes on. */
  async textOf(file: Located, signal: AbortSignal): Promise<StoredText | null> {
    const known = this.#texts.find(file)
    if (known && known.againAt === null) return known
    return this.#ask(file, this.#asked, signal)
  }

  /** Reads as many of these as it can before `signal`. */
  async readAll(files: readonly Located[], signal: AbortSignal): Promise<void> {
    let next = 0
    const work = async (): Promise<void> => {
      while (next < files.length && !signal.aborted) {
        const file = files[next++] as Located
        await this.#ask(file, this.#asked, signal)
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE * 2 }, work))
  }

  begin(): void {
    this.#background = this.#readAhead().catch((error: unknown) => {
      if (!this.#stop.signal.aborted) this.#log(`reading ahead ended: ${(error as Error).message}`)
    })
  }

  async stop(): Promise<void> {
    this.#stop.abort()
    await Promise.all([this.#asked.stop(), this.#ahead.stop()])
    await this.#background
    await Promise.allSettled([...this.#reading.values()].map(({ done }) => done))
  }

  async #ask(file: Located, pool: HelperPool, signal: AbortSignal): Promise<StoredText | null> {
    if (signal.aborted) return null
    const key = keyOf(file)
    const reading = this.#reading.get(key) ?? this.#start(key, file, pool)
    reading.wanted += 1
    let leave = (): void => {}
    const left = new Promise<null>((resolve) => {
      leave = () => resolve(null)
      signal.addEventListener('abort', leave, { once: true })
    })
    try {
      return await Promise.race([reading.done, left])
    } finally {
      signal.removeEventListener('abort', leave)
      reading.wanted -= 1
      if (reading.wanted === 0) reading.drop()
    }
  }

  #start(key: string, file: Located, pool: HelperPool): Reading {
    const unwanted = new AbortController()
    const { path: real, identity, kind } = file
    let begun = false
    const task: Extraction = { real, identity, kind }
    const done = pool
      .run<ReadText>('extract', task, { silentMs: EXTRACTION_MS, signal: unwanted.signal, onBegin: () => (begun = true) })
      .catch((error: unknown) => {
        // Its reader died of it or never came to an end: it would again.
        if (error instanceof HelperDied || error instanceof HelperSilent) return UNREADABLE
        throw error
      })
      .then((text) => {
        this.#texts.put(file, text)
        return this.#texts.find(file)
      })
      .catch((error: unknown) => {
        if (!unwanted.signal.aborted && !this.#stop.signal.aborted) this.#log(`a file could not be read: ${(error as Error).message}`)
        return null
      })
      .finally(() => {
        if (this.#reading.get(key) === reading) this.#reading.delete(key)
      })
    const reading: Reading = {
      done,
      wanted: 0,
      drop: () => {
        if (begun) return
        this.#reading.delete(key)
        unwanted.abort()
      },
    }
    this.#reading.set(key, reading)
    return reading
  }

  async #readAhead(): Promise<void> {
    const { signal } = this.#stop
    while (!signal.aborted) {
      const began = Date.now()
      let left = 0
      for (const folder of this.#folders) left += await this.#readFolder(folder, signal)
      if (left > 0) continue
      const spent = Date.now() - began
      await sleep(Math.max(REST_MS, spent * REST_PER_SCAN), undefined, { signal, ref: false })
    }
  }

  /** One round through a shared folder. Answers how many files still wait after it. */
  async #readFolder(shared: SharedFolder, signal: AbortSignal): Promise<number> {
    let scanned: Scanned
    try {
      scanned = await this.#look.run<Scanned>('scan', { shared: { name: shared.name, path: shared.path }, texts: this.#texts.file, most: BATCH }, { silentMs: WALK_SILENT_MS, signal })
    } catch (error) {
      if (!signal.aborted) this.#log(`“${shared.name}” could not be looked through: ${(error as Error).message}`)
      this.#counts.set(shared.name, this.#counts.get(shared.name) ?? { files: 0, read: 0, withoutText: 0, waiting: 0 })
      return 0
    }
    const { missing, gone, ...counts } = scanned
    this.#texts.forget(gone)
    this.#counts.set(shared.name, counts)
    let done = 0
    for (const file of missing) {
      while (this.#asked.busy > 0) await sleep(STEP_ASIDE_MS, undefined, { signal })
      signal.throwIfAborted()
      const text = this.#texts.find(file)
      const read = text && text.againAt === null ? text : await this.#ask(file, this.#ahead, signal)
      if (!read) continue
      done += 1
      counts.waiting -= 1
      if (read.state === 'text' || read.state === 'empty') counts.read += 1
      else counts.withoutText += 1
    }
    return done > 0 ? counts.waiting : 0
  }
}
