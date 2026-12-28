import { expect, test } from 'vitest'

const { universal, withEmptySectionsMoved } = (await import(new URL('../build/inject.mjs', import.meta.url).href)) as {
  universal: (programs: Buffer[]) => Buffer
  withEmptySectionsMoved: (original: Buffer, assembled: Buffer) => Buffer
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

/** One segment with the beginning of a thread's memory, which is in the file, and its rest, which is not. */
function withThreadMemory(segment: number, sections: readonly [kind: number, address: number][]): Buffer {
  const program = Buffer.alloc(32 + 72 + 80 * sections.length)
  program.writeUInt32LE(1, 16)
  program.writeUInt32LE(0x19, 32)
  program.writeUInt32LE(program.length - 32, 36)
  program.write('__DATA', 40)
  program.writeBigUInt64LE(BigInt(segment), 56)
  program.writeUInt32LE(sections.length, 96)
  for (const [index, [kind, address]] of sections.entries()) {
    program.writeBigUInt64LE(BigInt(address), 104 + index * 80 + 32)
    program.writeUInt32LE(kind, 104 + index * 80 + 64)
  }
  return program
}

test('the memory of a thread stays in one piece when the program inside needs room', () => {
  const original = withThreadMemory(0x1000, [[0x11, 0x1800], [0x12, 0x1808]])
  const forgotten = withThreadMemory(0x5000, [[0x11, 0x5800], [0x12, 0x1808]])
  const whole = withThreadMemory(0x5000, [[0x11, 0x5800], [0x12, 0x5808]])
  expect(withEmptySectionsMoved(original, forgotten).equals(whole)).toBe(true)
  expect(withEmptySectionsMoved(original, whole).equals(whole)).toBe(true)
})
