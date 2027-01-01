import { inflateRaw } from 'node:zlib'
import { promisify } from 'node:util'
import { type Source, Unreadable } from './binary.ts'

const inflate = promisify(inflateRaw)

const END = 0x06054b50
const END_64 = 0x06064b50
const LOCATOR_64 = 0x07064b50
const ENTRY = 0x02014b50
const END_BYTES = 22
const LONGEST_COMMENT = 65_535
const LOCAL_BYTES = 30
/** Nothing an office writes unpacks to more, and an archive made to fill the memory does. */
const MOST_UNPACKED = 400 * 1024 * 1024

interface Entry {
  method: number
  packed: number
  unpacked: number
  at: number
}

/** The parts of an Office file, unpacked one by one. */
export class Archive {
  readonly #source: Source
  readonly #entries: Map<string, Entry>
  #left = MOST_UNPACKED

  private constructor(source: Source, entries: Map<string, Entry>) {
    this.#source = source
    this.#entries = entries
  }

  static async open(source: Source): Promise<Archive> {
    const tail = await source.read(Math.max(0, source.size - END_BYTES - LONGEST_COMMENT), END_BYTES + LONGEST_COMMENT)
    let end = tail.length - END_BYTES
    while (end >= 0 && tail.readUInt32LE(end) !== END) end -= 1
    if (end < 0) throw new Unreadable('no archive')
    let count = tail.readUInt16LE(end + 10)
    let bytes = tail.readUInt32LE(end + 12)
    let at = tail.readUInt32LE(end + 16)
    if ((count === 0xffff || at === 0xffffffff) && end >= 20 && tail.readUInt32LE(end - 20) === LOCATOR_64) {
      const large = await source.read(Number(tail.readBigUInt64LE(end - 12)), 56)
      if (large.length < 56 || large.readUInt32LE(0) !== END_64) throw new Unreadable('damaged archive')
      count = Number(large.readBigUInt64LE(32))
      bytes = Number(large.readBigUInt64LE(40))
      at = Number(large.readBigUInt64LE(48))
    }
    const list = await source.read(at, bytes)
    const entries = new Map<string, Entry>()
    let position = 0
    for (let index = 0; index < count && position + 46 <= list.length; index += 1) {
      if (list.readUInt32LE(position) !== ENTRY) throw new Unreadable('damaged archive')
      const nameLength = list.readUInt16LE(position + 28)
      const name = list.toString('utf8', position + 46, position + 46 + nameLength)
      entries.set(name.replace(/^\//, ''), {
        method: list.readUInt16LE(position + 10),
        packed: list.readUInt32LE(position + 20),
        unpacked: list.readUInt32LE(position + 24),
        at: list.readUInt32LE(position + 42),
      })
      position += 46 + nameLength + list.readUInt16LE(position + 30) + list.readUInt16LE(position + 32)
    }
    return new Archive(source, entries)
  }

  names(): string[] {
    return [...this.#entries.keys()]
  }

  has(name: string): boolean {
    return this.#entries.has(name)
  }

  async text(name: string): Promise<string | null> {
    const entry = this.#entries.get(name)
    if (!entry) return null
    const local = await this.#source.read(entry.at, LOCAL_BYTES)
    if (local.length < LOCAL_BYTES) throw new Unreadable('damaged archive')
    const start = entry.at + LOCAL_BYTES + local.readUInt16LE(26) + local.readUInt16LE(28)
    if (entry.unpacked > this.#left) throw new Unreadable('unpacks to too much')
    const packed = await this.#source.read(start, entry.packed)
    const content = entry.method === 0 ? packed : ((await inflate(packed, { maxOutputLength: Math.max(1, Math.min(this.#left, entry.unpacked)) })) as Buffer)
    this.#left -= content.length
    return content[0] === 0xff && content[1] === 0xfe ? new TextDecoder('utf-16le').decode(content) : content.toString('utf8')
  }
}
