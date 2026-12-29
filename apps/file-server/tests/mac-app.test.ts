import { expect, test } from 'vitest'

const { refuseMoved, universal, withRoom } = (await import(new URL('../build/inject.mjs', import.meta.url).href)) as {
  universal: (programs: Buffer[]) => Buffer
  withRoom: (original: Buffer) => Buffer
  refuseMoved: (original: Buffer, assembled: Buffer) => void
}

const APPLE = 0x0100000c
const INTEL = 0x01000007

function made(processor: number, length: number): Buffer {
  const program = Buffer.alloc(length, processor & 0xff)
  for (const [place, value] of [0xfeedfacf, processor, 3].entries()) program.writeUInt32LE(value, place * 4)
  return program
}

test('the app for a Mac holds a program for each kind of Mac, where the system looks for it', () => {
  const programs = [made(APPLE, 20_000), made(INTEL, 33_000)]
  const both = universal(programs)
  expect([both.readUInt32BE(0), both.readUInt32BE(4)]).toEqual([0xcafebabe, 2])
  for (const [index, program] of programs.entries()) {
    const [processor, , at, size, page] = Array.from({ length: 5 }, (_, place) => both.readUInt32BE(8 + (index * 5 + place) * 4)) as [number, number, number, number, number]
    expect([processor, page, at % 2 ** page]).toEqual([program.readUInt32LE(4), 14, 0])
    expect(both.subarray(at, at + size).equals(program)).toBe(true)
  }
})

type Section = readonly [name: string, kind: number, address: number, size: number, onDisk: number]

/** A program of one segment and one more command, whose code begins at `code`. */
function withSections(code: number, sections: readonly Section[]): Buffer {
  const program = Buffer.alloc(code + 64, 0xee).fill(0, 0, code)
  const segmentEnd = 32 + 72 + 80 * sections.length
  for (const [value, at] of [[2, 16], [segmentEnd - 32 + 24, 20], [0x19, 32], [segmentEnd - 32, 36], [sections.length, 96], [0x1b, segmentEnd], [24, segmentEnd + 4]] as const) program.writeUInt32LE(value, at)
  for (const [index, [name, kind, address, size, onDisk]] of sections.entries()) {
    const at = 104 + index * 80
    program.write(name, at)
    program.writeBigUInt64LE(BigInt(address), at + 32)
    program.writeBigUInt64LE(BigInt(size), at + 40)
    program.writeUInt32LE(onDisk, at + 48)
    program.writeUInt32LE(kind, at + 64)
  }
  return program
}

const CODE = 480
const INTEL_SECTIONS: readonly Section[] = [['__text', 0, 0x1000, 64, CODE], ['__bss', 1, 0x2000, 0x38, 0], ['__common', 1, 0x2040, 0x10, 0]]

test('room for the program inside comes from describing the empty memory once, and nothing moves', () => {
  const original = withSections(CODE, INTEL_SECTIONS)
  const roomy = withRoom(original)
  expect(roomy.equals(withSections(CODE, [INTEL_SECTIONS[0]!, ['__bss', 1, 0x2000, 0x50, 0]]))).toBe(true)
  expect(() => refuseMoved(original, roomy)).not.toThrow()
  const wide = withSections(CODE + 200, INTEL_SECTIONS.map(([name, kind, address, size, onDisk]) => [name, kind, address, size, onDisk && CODE + 200] as const))
  expect(withRoom(wide).equals(wide), 'where there is room already').toBe(true)
})

test('a program that has no room, or was moved, is not built', () => {
  expect(() => withRoom(withSections(CODE, INTEL_SECTIONS.map(([name, , ...rest]) => [name, 0, ...rest] as const)))).toThrow('no room')
  const moved = INTEL_SECTIONS.map(([name, kind, address, ...rest]) => [name, kind, address + 0x4000, ...rest] as const)
  expect(() => refuseMoved(withSections(CODE, INTEL_SECTIONS), withSections(CODE, moved))).toThrow('__text of Node.js was moved')
})
