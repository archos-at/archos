import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { logLine, openLog, withoutNames } from './log.ts'

const folder = mkdtempSync(join(tmpdir(), 'file-server-log-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

test('a code or a token never reaches the log, whatever carries it', () => {
  const line = logLine('fault', { reason: 'refused 7K3QD-M9XTB-4RWHZ-P2VCE', other: 'Bearer Jm3kQ0c1T2u5v8xYzA1b2C0a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0u1' })
  expect(line).not.toMatch(/7K3QD|Jm3kQ0/)
  expect(JSON.parse(line)).toMatchObject({ event: 'fault', reason: 'refused [hidden]', other: 'Bearer [hidden]' })
})

test('the log turns over and never takes more room than allowed', () => {
  const path = join(folder, 'log', 'file-server.log')
  const log = openLog(path, { fileBytes: 1_000, kept: 3 })
  for (let number = 0; number < 200; number += 1) log('line', { number })
  expect(readdirSync(join(folder, 'log')).sort()).toEqual(['file-server.log', 'file-server.log.1', 'file-server.log.2'])
  for (const name of readdirSync(join(folder, 'log'))) expect(statSync(join(folder, 'log', name)).size).toBeLessThanOrEqual(1_000)
  expect(readFileSync(path, 'utf8')).toContain('"number":199')
})

test('a line about a file says what happened, never which file', () => {
  expect(withoutNames("read failed: ENOENT: no such file or directory, open '/srv/Projekte/Kündigung Huber.docx'")).toBe('read failed (ENOENT)')
  expect(withoutNames('“Pläne: streng geheim” could not be looked through: The folder Pläne moved')).toBe('… could not be looked through')
  expect(withoutNames('reading ahead ended: Kündigung Huber.docx is broken')).toBe('reading ahead ended')
  expect(withoutNames('a helper started')).toBe('a helper started')
})
