// @vitest-environment node
// @disk-inputs: ../../configs/knowledge-packs/at-setup.json, tests/fixtures/setup-parity.json
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUSTRIA_RELEASED, parityCases, parityRow } from './setup-parity.fixtures'

type Row = ReturnType<typeof parityRow>

const FIXTURE: Row[] = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/setup-parity.json'), 'utf8'))
const CASES = await parityCases()
const ROWS = CASES.map((parityCase) => parityRow(parityCase))
const READINGS = ['needs', 'derivations', 'register', 'derived'] as const

function differences(index: number): string[] {
  return READINGS.filter((reading) => ROWS[index][reading] !== FIXTURE[index][reading])
}

const KNOWN_ABROAD_CHANGES = ['needs']

const KNOWN_UNPLACED_CHANGES = ['needs', 'register']

const KNOWN_CONTRADICTORY_CHANGES = ['derivations', 'needs']

describe('the setup on records, against develop', () => {
  it('runs on the same 400 profiles develop ran on', () => {
    expect(ROWS.map(({ name, placement }) => ({ name, placement }))).toEqual(
      FIXTURE.map(({ name, placement }) => ({ name, placement }))
    )
  })

  it('reads every profile placed in Austria exactly as develop did', () => {
    const austrian = ROWS.flatMap((row, index) => (row.placement === 'austria' ? [index] : []))
    expect(austrian.length).toBeGreaterThan(100)
    const changed = austrian.flatMap((index) => differences(index).map((reading) => `${ROWS[index].name}: ${reading}`))
    expect(changed).toEqual([])
  })

  it.each([
    ['unplaced', KNOWN_UNPLACED_CHANGES],
    ['abroad', KNOWN_ABROAD_CHANGES],
    ['contradictory', KNOWN_CONTRADICTORY_CHANGES],
  ] as const)('changes for a project %s only what is listed, on purpose', (placement, known) => {
    const changed = new Set(ROWS.flatMap((row, index) => (row.placement === placement ? differences(index) : [])))
    expect([...changed].sort()).toEqual(known)
  })

  it('reads every profile the same once Austria’s pack is released as from the build’s records', () => {
    expect(AUSTRIA_RELEASED.some((record) => record.id.startsWith('shipped:'))).toBe(false)
    const released = CASES.map((parityCase) => parityRow(parityCase, AUSTRIA_RELEASED))
    expect(released).toEqual(ROWS)
  })
})
