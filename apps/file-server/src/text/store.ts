import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'

/** Raised whenever a text would come out differently, so that everything is read again. */
const EDITION = 1
const FILE_NAME = 'texts.sqlite'

/** `empty`: a document in which nothing stands. `no_text`: something is drawn or scanned, and only a look tells what. */
export type TextState = 'text' | 'empty' | 'no_text' | 'locked' | 'unreadable'

export interface StoredText {
  id: number
  state: TextState
  pages: number
  gaps: number[]
  againAt: number | null
}

export interface ReadText extends Omit<StoredText, 'id'> {
  original: Uint8Array | null
  key: Uint8Array | null
}

export interface Version {
  path: string
  size: number
  modified: number
}

/** A folder and the newest date of all files below it, as the last look through the disk found it. */
export type FolderDate = [path: string, newest: number]

interface Row {
  id: number
  path: string
  size: number
  modified: number
  state: TextState
  pages: number
  gaps: string | null
  again_at: number | null
}

const storedOf = (row: Row): StoredText => ({ id: row.id, state: row.state, pages: row.pages, gaps: row.gaps ? (JSON.parse(row.gaps) as number[]) : [], againAt: row.again_at })

function rangeBelow(directory: string): [string, string] {
  const from = directory.endsWith(path.sep) ? directory : directory + path.sep
  return [from, from.slice(0, -1) + String.fromCharCode(path.sep.charCodeAt(0) + 1)]
}

export const textsPath = (dataFolder: string): string => path.join(dataFolder, FILE_NAME)

export class TextsToRead {
  readonly #database: DatabaseSync
  readonly #below: StatementSync
  readonly #key: StatementSync
  readonly #original: StatementSync
  readonly #newest: StatementSync

  constructor(file: string) {
    this.#database = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
    this.#below = this.#database.prepare('SELECT id, path, size, modified, state, pages, gaps, again_at FROM files WHERE path >= ? AND path < ?')
    this.#key = this.#database.prepare('SELECT key FROM texts WHERE id = ?')
    this.#original = this.#database.prepare('SELECT original FROM texts WHERE id = ?')
    this.#newest = this.#database.prepare('SELECT newest FROM folder_dates WHERE path = ?')
  }

  newestBelow(directory: string): number | null {
    return (this.#newest.get(directory) as { newest: number } | undefined)?.newest ?? null
  }

  below(directory: string): Map<string, StoredText & Version> {
    const found = new Map<string, StoredText & Version>()
    for (const row of this.#below.iterate(...rangeBelow(directory)) as Iterable<unknown> as Iterable<Row>) {
      found.set(row.path, { ...storedOf(row), path: row.path, size: row.size, modified: row.modified })
    }
    return found
  }

  key(id: number): Uint8Array | null {
    return (this.#key.get(id) as { key: Uint8Array } | undefined)?.key ?? null
  }

  original(id: number): Uint8Array | null {
    return (this.#original.get(id) as { original: Uint8Array } | undefined)?.original ?? null
  }

  close(): void {
    this.#database.close()
  }
}

function opened(file: string): DatabaseSync {
  const database = new DatabaseSync(file, { timeout: 5000 })
  database.exec('PRAGMA auto_vacuum = INCREMENTAL; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA journal_size_limit = 67108864; PRAGMA foreign_keys = ON')
  return database
}

/** The list of texts is a copy of what is on the disk: when it is broken or from another edition it is made anew. */
function openedOrRemade(file: string): DatabaseSync {
  let database: DatabaseSync | null = null
  try {
    database = opened(file)
    const { user_version: edition } = database.prepare('PRAGMA user_version').get() as { user_version: number }
    if (edition === EDITION) {
      database.prepare('SELECT count(*) FROM files').get()
      return database
    }
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 5) throw error
  }
  database?.close()
  for (const ending of ['', '-wal', '-shm']) rmSync(file + ending, { force: true })
  database = opened(file)
  database.exec(`
    CREATE TABLE files (
      id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, modified INTEGER NOT NULL,
      state TEXT NOT NULL, pages INTEGER NOT NULL, gaps TEXT, again_at INTEGER
    );
    CREATE TABLE texts (id INTEGER PRIMARY KEY REFERENCES files (id) ON DELETE CASCADE, original BLOB NOT NULL, key BLOB NOT NULL);
    PRAGMA user_version = ${EDITION};
  `)
  return database
}

export class Texts {
  readonly file: string
  readonly #database: DatabaseSync
  readonly #find: StatementSync
  readonly #put: StatementSync
  readonly #putText: StatementSync
  readonly #dropText: StatementSync
  readonly #original: StatementSync
  readonly #forget: StatementSync
  readonly #any: StatementSync
  readonly #dropDates: StatementSync
  readonly #putDate: StatementSync

  constructor(dataFolder: string) {
    mkdirSync(dataFolder, { recursive: true, mode: 0o700 })
    this.file = textsPath(dataFolder)
    this.#database = openedOrRemade(this.file)
    if (process.platform !== 'win32') chmodSync(this.file, 0o600)
    this.#find = this.#database.prepare('SELECT id, path, size, modified, state, pages, gaps, again_at FROM files WHERE path = ?')
    this.#put = this.#database.prepare(`
      INSERT INTO files (path, size, modified, state, pages, gaps, again_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (path) DO UPDATE SET size = excluded.size, modified = excluded.modified, state = excluded.state,
        pages = excluded.pages, gaps = excluded.gaps, again_at = excluded.again_at
      RETURNING id`)
    this.#putText = this.#database.prepare('INSERT INTO texts (id, original, key) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET original = excluded.original, key = excluded.key')
    this.#dropText = this.#database.prepare('DELETE FROM texts WHERE id = ?')
    this.#original = this.#database.prepare('SELECT original FROM texts WHERE id = ?')
    this.#forget = this.#database.prepare('DELETE FROM files WHERE id = ?')
    this.#any = this.#database.prepare('SELECT 1 FROM files WHERE path >= ? AND path < ? LIMIT 1')
    this.#database.exec('CREATE TABLE IF NOT EXISTS folder_dates (path TEXT PRIMARY KEY, newest INTEGER NOT NULL) WITHOUT ROWID')
    this.#dropDates = this.#database.prepare('DELETE FROM folder_dates WHERE path >= ? AND path < ?')
    this.#putDate = this.#database.prepare('INSERT OR REPLACE INTO folder_dates (path, newest) VALUES (?, ?)')
  }

  find({ path: at, size, modified }: Version): StoredText | null {
    const row = this.#find.get(at) as unknown as Row | undefined
    return row && row.size === size && row.modified === modified ? storedOf(row) : null
  }

  original(id: number): Uint8Array | null {
    return (this.#original.get(id) as { original: Uint8Array } | undefined)?.original ?? null
  }

  put({ path: at, size, modified }: Version, text: ReadText): void {
    this.#together(() => {
      const { id } = this.#put.get(at, size, modified, text.state, text.pages, text.gaps.length ? JSON.stringify(text.gaps) : null, text.againAt) as { id: number }
      if (text.original && text.key) this.#putText.run(id, text.original, text.key)
      else this.#dropText.run(id)
    })
  }

  date(directory: string, dates: readonly FolderDate[]): void {
    this.#together(() => {
      this.#dropDates.run(...rangeBelow(directory))
      for (const [at, newest] of dates) this.#putDate.run(at, newest)
    })
  }

  forget(ids: readonly number[]): void {
    if (ids.length === 0) return
    this.#together(() => {
      for (const id of ids) this.#forget.run(id)
    })
    this.#database.exec('PRAGMA incremental_vacuum(2000)')
  }

  knows(directory: string): boolean {
    return this.#any.get(...rangeBelow(directory)) !== undefined
  }

  close(): void {
    this.#database.close()
  }

  #together(action: () => void): void {
    this.#database.exec('BEGIN IMMEDIATE')
    try {
      action()
      this.#database.exec('COMMIT')
    } catch (error) {
      this.#database.exec('ROLLBACK')
      throw error
    }
  }
}
