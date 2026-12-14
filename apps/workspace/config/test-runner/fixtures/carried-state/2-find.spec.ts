import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { it } from 'vitest'
import { CARRIED_STATE, RESULTS_DIR } from '../../carried-state'

it('finds what the earlier file left behind', () => {
  const dir = process.env[RESULTS_DIR]!
  const left = CARRIED_STATE.filter((state) => state.left()).map((state) => state.name)
  writeFileSync(path.join(dir, 'find.json'), JSON.stringify({ pid: process.pid, afterLeave: existsSync(path.join(dir, 'leave.json')), left }))
})
