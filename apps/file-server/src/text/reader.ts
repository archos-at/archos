import { availableParallelism } from 'node:os'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { deviceOf } from '../folders/device.ts'
import type { SharedFolder } from '../server.ts'
import { HelperDied, HelperPool, HelperSilent } from '../helpers/pool.ts'
import { type Located, type Scanned, type State, unpackDates, unpackLocated } from '../tools/look.ts'
import { type Extraction, PATIENCE_MS } from './extract.ts'
import type { ReadText, StoredText, Texts } from './store.ts'

const EXTRACTION_MS = PATIENCE_MS + 15_000
const WALK_SILENT_MS = 60_000
const AT_ONCE = Math.max(1, Math.min(4, availableParallelism() - 1))
const REST_MS = 10 * 60_000
const REST_PER_SCAN = 40
const STEP_ASIDE_MS = 500
const AWAY_REST_MS = 60_000
const ANSWERS_MS = 5_000
const TRY_SILENT_AGAIN_MS = 24 * 60 * 60_000
const unreadable = (againAt: number | null): ReadText => ({ state: 'unreadable', pages: 0, gaps: [], againAt, original: null, key: null })

export interface Counts {
  files: number
  read: number
  withoutText: number
  waiting: number
}

interface Waiting {
  path: string
  packed: readonly Uint8Array[]
  counts: Counts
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
  readonly #hidden: readonly string[]
  readonly #look: HelperPool
  readonly #asked = new HelperPool('extract', { most: AT_ONCE + 1 })
  readonly #ahead = new HelperPool('extract', { most: 1, low: true })
  readonly #reading = new Map<string, Reading>()
  readonly #counts = new Map<string, Counts>()
  readonly #stop = new AbortController()
  readonly #log: (line: string) => void
  #background: Promise<void> = Promise.resolve()

  constructor({ texts, folders, hidden, look, log }: { texts: Texts; folders: readonly SharedFolder[]; hidden: readonly string[]; look: HelperPool; log: (line: string) => void }) {
    this.#texts = texts
    this.#folders = folders
    this.#hidden = hidden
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
      .run<ReadText | null>('extract', task, { silentMs: EXTRACTION_MS, signal: unwanted.signal, group: String(identity.dev), onBegin: () => (begun = true) })
      .catch((error: unknown) => {
        // Its reader died of it: it would again. One that never came to an end may have waited for a disk.
        if (error instanceof HelperDied) return unreadable(null)
        if (error instanceof HelperSilent) return this.#answers(dirname(real)).then((answers) => (answers ? unreadable(Date.now() + TRY_SILENT_AGAIN_MS) : null))
        throw error
      })
      .then((text) => {
        if (!text) return null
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

  /** Whether the disk or the share a folder lies on answers now. */
  async #answers(path: string): Promise<boolean> {
    try {
      const { unreachable } = await this.#look.run<State>('state', { shared: { name: path, path } }, { silentMs: ANSWERS_MS, group: deviceOf({ name: path, path }) })
      return !unreachable
    } catch {
      return false
    }
  }

  async #readAhead(): Promise<void> {
    const { signal } = this.#stop
    while (!signal.aborted) {
      const began = Date.now()
      const found: Waiting[] = []
      for (const folder of this.#folders) found.push(await this.#lookThrough(folder, signal))
      const lookAgainAt = Date.now() + Math.max(REST_MS, (Date.now() - began) * REST_PER_SCAN)
      let away = false
      for (const waiting of found) away = !(await this.#readWaiting(waiting, lookAgainAt, signal)) || away
      const restsUntil = away ? Math.min(lookAgainAt, Date.now() + AWAY_REST_MS) : lookAgainAt
      await sleep(Math.max(0, restsUntil - Date.now()), undefined, { signal, ref: false })
    }
  }

  async #lookThrough({ name, path }: SharedFolder, signal: AbortSignal): Promise<Waiting> {
    try {
      const { missing, gone, dates, root, ...counts } = await this.#look.run<Scanned>('scan', { shared: { name, path, hidden: this.#hidden }, texts: this.#texts.file }, { silentMs: WALK_SILENT_MS, signal, group: deviceOf({ name, path }) })
      this.#texts.forget(gone)
      this.#texts.date(root, unpackDates(dates))
      this.#counts.set(name, counts)
      return { path, packed: missing, counts }
    } catch (error) {
      if (!signal.aborted) this.#log(`“${name}” could not be looked through: ${(error as Error).message}`)
      const counts = this.#counts.get(name) ?? { files: 0, read: 0, withoutText: 0, waiting: 0 }
      this.#counts.set(name, counts)
      return { path, packed: [], counts }
    }
  }

  /** False when the folder went away before all of it was read. */
  async #readWaiting({ path, packed, counts }: Waiting, until: number, signal: AbortSignal): Promise<boolean> {
    for (const files of packed) {
      for (const file of unpackLocated(files)) {
        if (Date.now() >= until) return true
        while (this.#asked.busy > 0) await sleep(STEP_ASIDE_MS, undefined, { signal })
        signal.throwIfAborted()
        const text = this.#texts.find(file)
        const read = text && text.againAt === null ? text : await this.#ask(file, this.#ahead, signal)
        if (!read) {
          if (await this.#answers(path)) continue
          return false
        }
        counts.waiting -= 1
        if (read.state === 'text' || read.state === 'empty') counts.read += 1
        else counts.withoutText += 1
      }
    }
    return true
  }
}
