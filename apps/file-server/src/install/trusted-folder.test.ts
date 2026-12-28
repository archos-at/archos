import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { thisMachine } from '../config/data-folder.ts'
import { privateFolder } from '../config/private-file.ts'
import { openPlace, trustedDataFolder } from './trusted-folder.ts'

let root: string
let data: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'trusted-')))
  data = join(root, 'data')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe.skipIf(process.platform === 'win32')('a data folder', () => {
  const [root0, me, somebody] = [0, process.getuid?.() ?? 0, 12_345]

  test('that is not there yet, or closed by one of its owners, is trusted', () => {
    expect(openPlace(data, [root0, me])).toBeNull()
    privateFolder(data)
    expect(openPlace(data, [root0, me])).toBeNull()
  })

  test.skipIf(me === 0)('of somebody else is not, nor is one in a folder of somebody else', () => {
    expect(openPlace(data, [root0])).toBe(root)
    privateFolder(data)
    expect(openPlace(data, [root0, somebody])).toBe(data)
  })

  test('others may write into is not, whoever owns it', () => {
    mkdirSync(data)
    for (const mode of [0o770, 0o777, 0o1777]) {
      chmodSync(data, mode)
      expect(openPlace(data, [root0, me])).toBe(data)
    }
  })

  test('that could be exchanged from above is not', () => {
    privateFolder(data)
    chmodSync(root, 0o777)
    expect(openPlace(data, [root0, me])).toBe(root)
    chmodSync(root, 0o1777)
    expect(openPlace(data, [root0, me])).toBeNull()
  })

  test('that is a link is not', () => {
    privateFolder(join(root, 'elsewhere'))
    symlinkSync(join(root, 'elsewhere'), data)
    expect(openPlace(data, [root0, me])).toBe(data)
  })
})

describe.runIf(process.platform === 'win32' && thisMachine().administrator)('on Windows, for an administrator', () => {
  const refused = expect.objectContaining({ kind: 'data_folder_open', details: { path: expect.stringContaining('data') } })
  const USERS = '*S-1-5-32-545'

  test('a folder the program made is trusted, and so is none', async () => {
    await expect(trustedDataFolder(data)).resolves.toBe(data)
    privateFolder(data)
    await expect(trustedDataFolder(data)).resolves.toBe(data)
  })

  test('a folder that takes its rights from the one above is not', async () => {
    mkdirSync(data)
    await expect(trustedDataFolder(data)).rejects.toEqual(refused)
  })

  test('a closed folder of somebody else is not', async () => {
    privateFolder(data)
    execFileSync('icacls', [data, '/setowner', USERS])
    await expect(trustedDataFolder(data)).rejects.toEqual(refused)
  })

  test('a link is not, wherever it leads', async () => {
    privateFolder(join(root, 'elsewhere'))
    symlinkSync(join(root, 'elsewhere'), data, 'junction')
    await expect(trustedDataFolder(data)).rejects.toEqual(refused)
  })
})
