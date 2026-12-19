import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { it } from 'vitest'
import { CARRIED_STATE, RESULTS_DIR } from '../../carried-state'

it('leaves every carried state behind', () => {
  for (const state of CARRIED_STATE) state.leave()
  writeFileSync(path.join(process.env[RESULTS_DIR]!, 'leave.json'), JSON.stringify({ pid: process.pid }))
})
