import { expect, test } from 'vitest'

const { namesPublisher } = (await import(new URL('../build/publisher.mjs', import.meta.url).href)) as { namesPublisher: (file: { kind: string; system: string }, content: Buffer) => boolean | undefined }

function windowsProgram(certificateBytes: number): Buffer {
  const program = Buffer.alloc(512)
  program.writeUInt32LE(0x80, 0x3c)
  program.writeUInt16LE(0x20b, 0x98)
  program.writeUInt32LE(certificateBytes, 0x98 + 112 + 4 * 8 + 4)
  return program
}

test('a program names its publisher once it holds a certificate, an app once Apple has checked it, and for anything else nobody asks', () => {
  const windows = { kind: 'program', system: 'windows' }
  expect(namesPublisher(windows, windowsProgram(0))).toBe(false)
  expect(namesPublisher(windows, windowsProgram(9000))).toBe(true)
  const app = { kind: 'app', system: 'macos' }
  expect(namesPublisher(app, Buffer.from('Setup.app/Contents/_CodeSignature/CodeResources'))).toBe(false)
  expect(namesPublisher(app, Buffer.from('Setup.app/Contents/CodeResources'))).toBe(true)
  expect(namesPublisher({ kind: 'program', system: 'linux' }, Buffer.alloc(0))).toBeUndefined()
})
