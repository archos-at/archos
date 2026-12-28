import { expect, test } from 'vitest'

const { universal } = (await import(new URL('../build/inject.mjs', import.meta.url).href)) as { universal: (programs: Buffer[]) => Buffer }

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
