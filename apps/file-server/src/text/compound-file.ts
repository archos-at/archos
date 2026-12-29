import { Unreadable } from './binary.ts'

const MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
const FREE = 0xfffffffa
const MINI_SECTOR = 64
const ENTRY_BYTES = 128
const NONE = 0xffffffff

export const isCompoundFile = (bytes: Uint8Array): boolean => MAGIC.equals(bytes.subarray(0, 8))

interface Entry {
  name: string
  kind: number
  left: number
  right: number
  child: number
  start: number
  size: number
}

/** The container of Office files before 2007 and of Outlook's messages: a small file system in a file. */
export class CompoundFile {
  readonly #bytes: Buffer
  readonly #sector: number
  readonly #cutoff: number
  readonly #next: Uint32Array
  readonly #miniNext: Uint32Array
  readonly #mini: Buffer
  readonly #streams = new Map<string, Entry>()

  constructor(bytes: Buffer) {
    if (!isCompoundFile(bytes) || bytes.length < 1536) throw new Unreadable('no compound file')
    this.#bytes = bytes
    this.#sector = 1 << bytes.readUInt16LE(30)
    if (this.#sector !== 512 && this.#sector !== 4096) throw new Unreadable('damaged compound file')
    this.#cutoff = bytes.readUInt32LE(56)
    this.#next = this.#table(this.#tableSectors())
    this.#miniNext = this.#table(this.#chain(bytes.readUInt32LE(60), this.#next))
    const directory = this.#joined(bytes.readUInt32LE(48))
    const entries: Entry[] = []
    for (let at = 0; at + ENTRY_BYTES <= directory.length; at += ENTRY_BYTES) {
      const length = Math.min(64, directory.readUInt16LE(at + 64))
      entries.push({
        name: directory.toString('utf16le', at, at + Math.max(0, length - 2)),
        kind: directory[at + 66] as number,
        left: directory.readUInt32LE(at + 68),
        right: directory.readUInt32LE(at + 72),
        child: directory.readUInt32LE(at + 76),
        start: directory.readUInt32LE(at + 116),
        size: directory.readUInt32LE(at + 120),
      })
    }
    const root = entries[0]
    if (!root) throw new Unreadable('damaged compound file')
    this.#mini = this.#joined(root.start).subarray(0, root.size)
    this.#name(entries, root.child, '')
  }

  /** The paths of all streams, storages divided by `/`. */
  names(): string[] {
    return [...this.#streams.keys()]
  }

  stream(name: string): Buffer | null {
    const entry = this.#streams.get(name)
    if (!entry) return null
    if (entry.size >= this.#cutoff) return this.#joined(entry.start).subarray(0, entry.size)
    const parts = this.#chain(entry.start, this.#miniNext).map((sector) => this.#mini.subarray(sector * MINI_SECTOR, (sector + 1) * MINI_SECTOR))
    return Buffer.concat(parts).subarray(0, entry.size)
  }

  #name(entries: readonly Entry[], first: number, parent: string): void {
    const open: [number, string][] = [[first, parent]]
    const seen = new Set<number>()
    for (let next = open.pop(); next; next = open.pop()) {
      const [index, above] = next
      const entry = entries[index]
      if (index === NONE || !entry || seen.has(index)) continue
      seen.add(index)
      open.push([entry.left, above], [entry.right, above])
      if (entry.kind === 1) open.push([entry.child, `${above}${entry.name}/`])
      else if (entry.kind === 2) this.#streams.set(above + entry.name, entry)
    }
  }

  #at(sector: number): Buffer {
    const start = (sector + 1) * this.#sector
    return this.#bytes.subarray(start, start + this.#sector)
  }

  #tableSectors(): number[] {
    const sectors: number[] = []
    for (let at = 76; at < 512; at += 4) sectors.push(this.#bytes.readUInt32LE(at))
    let more = this.#bytes.readUInt32LE(68)
    for (let turns = 0; more < FREE && turns < 100_000; turns += 1) {
      const sector = this.#at(more)
      if (sector.length < this.#sector) break
      for (let at = 0; at < this.#sector - 4; at += 4) sectors.push(sector.readUInt32LE(at))
      more = sector.readUInt32LE(this.#sector - 4)
    }
    return sectors.filter((sector) => sector < FREE)
  }

  #table(sectors: readonly number[]): Uint32Array {
    const table = new Uint32Array((sectors.length * this.#sector) / 4).fill(NONE)
    for (const [index, sector] of sectors.entries()) {
      const content = this.#at(sector)
      for (let at = 0; at + 4 <= content.length; at += 4) table[(index * this.#sector + at) / 4] = content.readUInt32LE(at)
    }
    return table
  }

  #chain(first: number, next: Uint32Array): number[] {
    const chain: number[] = []
    for (let sector = first; sector < FREE && sector < next.length && chain.length < next.length; sector = next[sector] as number) chain.push(sector)
    return chain
  }

  #joined(first: number): Buffer {
    return Buffer.concat(this.#chain(first, this.#next).map((sector) => this.#at(sector)))
  }
}
