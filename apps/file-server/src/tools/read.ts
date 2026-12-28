import { promisify } from 'node:util'
import { zstdDecompress } from 'node:zlib'
import { wantedPages } from '../text/pages.ts'
import type { TextReader } from '../text/reader.ts'
import type { StoredText, Texts } from '../text/store.ts'
import { PAGE_BREAK } from '../text/wording.ts'
import type { LocatedOrNot } from './look.ts'
import type { Input, Output } from './schemas.ts'

type ReadFile = Output<'read'>['files'][number]

const unpack = promisify(zstdDecompress) as (packed: Uint8Array) => Promise<Buffer>
/** An answer over the wire ends at 8 MB, whatever it was allowed in characters. */
const MOST_BYTES = 7_000_000

const nothing = { text: [], cut: false }
const dated = ({ size, modified }: { size: number; modified: number }): { size: number; modified: string } => ({ size, modified: new Date(modified).toISOString() })

function problemOf(stored: StoredText | null): ReadFile['problem'] {
  if (!stored) return 'timeout'
  return stored.state === 'text' || stored.state === 'empty' ? undefined : stored.state
}

class Room {
  #characters: number
  #bytes = MOST_BYTES

  constructor(characters: number) {
    this.#characters = characters
  }

  /** As much of the page as still fits, and nothing of it when `whole` pages came before it. */
  take(text: string, whole: boolean): { text: string; cut: boolean } {
    let taken = text.length <= this.#characters ? text : text.slice(0, this.#characters).toWellFormed()
    let bytes = Buffer.byteLength(JSON.stringify(taken))
    while (bytes > this.#bytes && taken !== '') {
      taken = taken.slice(0, Math.floor((taken.length * this.#bytes) / bytes) - 1).toWellFormed()
      bytes = Buffer.byteLength(JSON.stringify(taken))
    }
    const cut = taken.length < text.length
    if (cut && whole) return { text: '', cut }
    this.#characters -= taken.length
    this.#bytes -= bytes
    return { text: taken, cut }
  }
}

export async function readFiles(places: readonly LocatedOrNot[], input: Input<'read'>, texts: Texts, reader: TextReader, signal: AbortSignal): Promise<Output<'read'>> {
  const stored = await Promise.all(places.map((place) => ('problem' in place ? null : reader.textOf(place, signal))))
  const wanted = wantedPages(input.pages)
  const room = new Room(input.max_characters)
  const files: ReadFile[] = []
  for (const [index, place] of places.entries()) {
    if ('problem' in place) {
      const { path, problem, size, modified } = place
      files.push({ path, ...(size === undefined || modified === undefined ? {} : dated({ size, modified })), ...nothing, problem })
      continue
    }
    const known = stored[index] ?? null
    const problem = problemOf(known)
    const head = { path: place.shown, ...dated(place), ...(known && known.pages > 0 ? { pages: known.pages } : {}) }
    if (problem || !known) files.push({ ...head, ...nothing, problem })
    else files.push({ ...head, ...(await pagesOf(texts, known, wanted, room)), ...gaps(known, wanted) })
  }
  return { files }
}

function gaps({ gaps: numbers }: StoredText, wanted: (page: number) => boolean): { without_text?: number[] } {
  const asked = numbers.filter(wanted)
  return asked.length > 0 ? { without_text: asked } : {}
}

async function pagesOf(texts: Texts, known: StoredText, wanted: (page: number) => boolean, room: Room): Promise<Pick<ReadFile, 'text' | 'cut'>> {
  const packed = texts.original(known.id)
  if (!packed) return { text: [], cut: false }
  const pages = (await unpack(packed)).toString('utf8').split(PAGE_BREAK)
  const text: ReadFile['text'] = []
  for (const [index, page] of pages.entries()) {
    if (page === '' || !wanted(index + 1)) continue
    const taken = room.take(page, text.length > 0)
    if (taken.text !== '') text.push({ page: index + 1, text: taken.text })
    if (taken.cut) return { text, cut: true }
  }
  return { text, cut: false }
}

