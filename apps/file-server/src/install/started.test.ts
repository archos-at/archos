import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { type Status, writeStatus } from '../link/status.ts'
import { untilStarted } from './started.ts'

let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'started-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const status = (pid: number): Status => ({ state: 'connecting', since: '', at: new Date().toISOString(), pid, version: '1', lastContactAt: null, problem: null, folders: [], reading: null })
const NOBODY = 2 ** 30

test('the program counts as started once it says so itself, not when the one before it did', async () => {
  writeStatus(folder, status(NOBODY))
  let started = false
  const waiting = untilStarted(folder, { patienceMs: 30_000, lookMs: 1 }).then(() => (started = true))
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(started).toBe(false)
  writeStatus(folder, status(process.pid))
  await waiting
})

test('one that never does is told, with where it wrote why', async () => {
  await expect(untilStarted(folder, { patienceMs: 5, lookMs: 1 })).rejects.toMatchObject({ kind: 'not_started', details: { log: join(folder, 'log', 'service.log') } })
})
