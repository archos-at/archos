import { z } from 'zod'
import { isHelper } from './helpers/role.ts'
import { deviceOf } from './folders/device.ts'
import { HelperDied, HelperPool, HelperSilent } from './helpers/pool.ts'
import { segmentsOf } from './folders/names.ts'
import type { Scope } from './folders/resolve.ts'
import { TextReader } from './text/reader.ts'
import { Texts } from './text/store.ts'
import { ToolError } from './tools/errors.ts'
import type { LocatedOrNot, Searched, State } from './tools/look.ts'
import { readFiles } from './tools/read.ts'
import { clearDrafts, emptyIncoming, saveFile } from './tools/save.ts'
import { type Input, inputSchemas, type Output, type ToolName } from './tools/schemas.ts'
import { sendFile } from './tools/send.ts'
import { overStdio } from './tools/stdio.ts'

export interface SharedFolder {
  name: string
  path: string
  saves: boolean
}

export interface ServerOptions {
  folders: readonly SharedFolder[]
  hidden: readonly string[]
  dataFolder: string
  readAhead?: boolean
  log?: (line: string) => void
}

export interface Transfer {
  upload(stream: ReadableStream<Uint8Array>, size: number): Promise<void>
  download(): Promise<ReadableStream<Uint8Array>>
}

export interface CallOptions {
  signal?: AbortSignal
  deadline?: Date
  transfer?: Transfer
}

export interface FolderState {
  name: string
  saves: boolean
  problem: 'unreachable' | null
}

export interface ReadingState {
  files: number
  read: number
  withoutText: number
  waiting: number
}

export interface FileServer {
  callTool(name: ToolName | (string & {}), args: unknown, options?: CallOptions): Promise<Record<string, unknown>>
  /** As they were found last. Asking has them looked at again, and never waits for a disk. */
  folders(): Promise<FolderState[]>
  /** The same without having them looked at again. */
  foldersAsFound(): FolderState[]
  reading(): ReadingState | null
  serveStdio(): Promise<void>
  stop(): Promise<void>
}

const LOOKING_AT_ONCE = 4
const WITHOUT_DEADLINE_MS = 60_000
const LAST_MOMENT_MS = 300
const WALK_SILENT_MS = 60_000
const MATCHING_SILENT_MS = 10_000
const STATE_SILENT_MS = 5_000

const isKnown = (name: string): name is ToolName => Object.hasOwn(inputSchemas, name)

function until(moment: number, outer?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const late = new AbortController()
  const timer = setTimeout(() => late.abort(new ToolError('timeout', 'There was not enough time. Ask about a narrower folder or for fewer files.')), Math.max(0, moment - Date.now()))
  return { signal: outer ? AbortSignal.any([outer, late.signal]) : late.signal, done: () => clearTimeout(timer) }
}

class Running implements FileServer {
  readonly #options: ServerOptions
  readonly #log: (line: string) => void
  readonly #texts: Texts
  readonly #incoming: string
  readonly #look = new HelperPool('look', { most: LOOKING_AT_ONCE })
  readonly #reader: TextReader
  readonly #unreachable = new Set<string>()
  readonly #asking = new Set<string>()
  #stopped: Promise<void> | undefined

  constructor(options: ServerOptions) {
    this.#options = options
    this.#log = options.log ?? (() => {})
    this.#texts = new Texts(options.dataFolder)
    this.#incoming = emptyIncoming(options.dataFolder)
    this.#reader = new TextReader({ texts: this.#texts, folders: options.folders, hidden: options.hidden, look: this.#look, log: this.#log })
    void clearDrafts(this.#look, this.#incoming)
    if (options.readAhead !== false) this.#reader.begin()
  }

  async callTool(name: string, args: unknown, { signal: outer, deadline, transfer }: CallOptions = {}): Promise<Record<string, unknown>> {
    if (!isKnown(name)) throw new ToolError('invalid', `There is no tool “${name}”.`)
    const parsed = inputSchemas[name].safeParse(args)
    if (!parsed.success) throw new ToolError('invalid', z.prettifyError(parsed.error))
    const ends = (deadline?.getTime() ?? Date.now() + WITHOUT_DEADLINE_MS) - LAST_MOMENT_MS
    const { signal, done } = until(ends, outer)
    try {
      signal.throwIfAborted()
      const scope = this.#scopeOf(parsed.data.folder)
      switch (name) {
        case 'list':
        case 'glob':
          return await this.#look.run<Record<string, unknown>>(name, { scope, input: parsed.data, texts: this.#texts.file }, { signal, silentMs: name === 'glob' ? MATCHING_SILENT_MS : WALK_SILENT_MS, group: deviceOf(scope.shared) })
        case 'grep':
          return await this.#grep(scope, parsed.data as Input<'grep'>, ends, signal)
        case 'read':
          return await this.#read(scope, parsed.data as Input<'read'>, ends, signal)
        case 'send':
          return await this.#send(scope, parsed.data as Input<'send'>, transfer, signal)
        case 'save':
          return await this.#save(scope, parsed.data as Input<'save'>, transfer, signal)
      }
    } catch (error) {
      throw this.#explained(error, name, signal)
    } finally {
      done()
    }
  }

  async folders(): Promise<FolderState[]> {
    const found = this.foldersAsFound()
    for (const shared of this.#options.folders) if (!this.#asking.has(shared.name)) void this.#askState(shared)
    return found
  }

  foldersAsFound(): FolderState[] {
    return this.#options.folders.map(({ name, saves }) => ({ name, saves, problem: this.#unreachable.has(name) ? 'unreachable' : null }))
  }

  reading(): ReadingState | null {
    return this.#reader.counts
  }

  serveStdio(): Promise<void> {
    return overStdio((name, args, options) => this.callTool(name, args, options), this.#options.folders.map(({ name }) => name))
  }

  stop(): Promise<void> {
    this.#stopped ??= Promise.all([this.#reader.stop(), this.#look.stop()]).then(() => this.#texts.close())
    return this.#stopped
  }

  /** The shared folder by its own name only, like the folder below it: another of a similar name is another. */
  #scopeOf(asked: string): Scope & { saves: boolean } {
    const [first, ...below] = segmentsOf(asked) ?? []
    if (first === undefined) throw new ToolError(segmentsOf(asked) === null ? 'refused' : 'not_found', `“${asked}” names no shared folder.`)
    const { folders, hidden } = this.#options
    const shared = folders.find(({ name }) => name.normalize('NFC') === first.normalize('NFC'))
    if (!shared) throw new ToolError('not_found', `The office shares no folder “${first}”.`)
    const { name, path, saves } = shared
    return { shared: { name, path, hidden }, below: below.join('/'), asked: [name, ...below].join('/'), saves }
  }

  /** What is not read yet is read now, as far as the time goes, and then everything is searched once more. */
  async #grep(scope: Scope, input: Input<'grep'>, ends: number, signal: AbortSignal): Promise<Output<'grep'>> {
    const silentMs = input.mode === 'regex' || input.glob !== undefined ? MATCHING_SILENT_MS : WALK_SILENT_MS
    let slowest = 0
    const search = async (): Promise<Searched> => {
      const began = Date.now()
      const searched = await this.#look.run<Searched>('grep', { scope, input, texts: this.#texts.file }, { signal, silentMs, group: deviceOf(scope.shared) })
      slowest = Math.max(slowest, Date.now() - began)
      return searched
    }
    let { answer, missing } = await search()
    let left = Number.POSITIVE_INFINITY
    while (missing.length > 0 && answer.not_read_yet.count < left) {
      left = answer.not_read_yet.count
      const readUntil = ends - slowest * 1.5 - 1000
      if (Date.now() >= readUntil) break
      const reading = until(readUntil, signal)
      try {
        await this.#reader.readAll(missing, reading.signal)
      } finally {
        reading.done()
      }
      try {
        ;({ answer, missing } = await search())
      } catch (error) {
        if (signal.aborted && signal.reason instanceof ToolError) return answer
        throw error
      }
    }
    return answer
  }

  async #read(scope: Scope, input: Input<'read'>, ends: number, signal: AbortSignal): Promise<Output<'read'>> {
    const places = await this.#look.run<LocatedOrNot[]>('locate', { scope, paths: input.paths, anyKind: false }, { signal, silentMs: WALK_SILENT_MS, group: deviceOf(scope.shared) })
    const reading = until(ends - 1000, signal)
    try {
      return await readFiles(places, input, this.#texts, this.#reader, reading.signal)
    } finally {
      reading.done()
    }
  }

  async #send(scope: Scope, input: Input<'send'>, transfer: Transfer | undefined, signal: AbortSignal): Promise<Output<'send'>> {
    if (!transfer) throw new ToolError('invalid', 'Files are only sent over the link to the workspace.')
    const [place] = await this.#look.run<[LocatedOrNot]>('locate', { scope, paths: [input.path], anyKind: true }, { signal, silentMs: WALK_SILENT_MS, group: deviceOf(scope.shared) })
    return sendFile(place, input, transfer, signal)
  }

  async #save({ saves, ...scope }: Scope & { saves: boolean }, input: Input<'save'>, transfer: Transfer | undefined, signal: AbortSignal): Promise<Output<'save'>> {
    if (!transfer) throw new ToolError('invalid', 'Files are only saved over the link to the workspace.')
    if (!saves) throw new ToolError('refused', `The office does not allow files to be saved in “${scope.shared.name}”.`)
    return saveFile(scope, input, transfer, this.#look, this.#incoming, signal)
  }

  #explained(error: unknown, name: ToolName, signal: AbortSignal): unknown {
    if (error instanceof ToolError) return error
    if (signal.aborted) return signal.reason instanceof ToolError ? signal.reason : new ToolError('timeout', 'The question was withdrawn.', error)
    if (error instanceof HelperSilent && error.phase === 'searching') return new ToolError('invalid', 'This regular expression takes too long on a text here. Write it without one repetition inside another, or search for exact wording.')
    if (error instanceof HelperSilent && error.phase !== null) return new ToolError('unreachable', 'The office’s disk or network drive does not answer.')
    this.#log(`${name} failed: ${error instanceof Error ? error.message : String(error)}`)
    return new ToolError('internal', error instanceof HelperDied ? 'The program lost what it was working on. Ask about a narrower folder.' : 'The program has a fault. It is noted in its log.', error)
  }

  async #askState({ name, path }: SharedFolder): Promise<void> {
    this.#asking.add(name)
    try {
      const { unreachable, emptyAt } = await this.#look.run<State>('state', { shared: { name, path } }, { silentMs: STATE_SILENT_MS, first: true, group: deviceOf({ name, path }) })
      if (unreachable || (emptyAt !== null && this.#texts.knows(emptyAt))) this.#unreachable.add(name)
      else this.#unreachable.delete(name)
    } catch (error) {
      if (error instanceof HelperSilent) this.#unreachable.add(name)
    } finally {
      this.#asking.delete(name)
    }
  }
}

export function start(options: ServerOptions): FileServer {
  if (isHelper()) process.exit(64)
  return new Running(options)
}
