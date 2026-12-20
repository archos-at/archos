// @disk-inputs: tests/fixtures/ifc/sample-building-geometry.ifc
/** @vitest-environment node */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readElementBounds } from './element-bounds'

const FIXTURE = join(process.cwd(), 'tests', 'fixtures', 'ifc', 'sample-building-geometry.ifc')
const NORTH_WALL_EXPRESS_ID = 45

describe('the element bounds', () => {
  it('reads wall W-01 where the file places it, in IFC world metres with Z up', async () => {
    const bounds = await readElementBounds(new Uint8Array(readFileSync(FIXTURE)))

    expect(bounds.get(NORTH_WALL_EXPRESS_ID)).toEqual([-4, 2.7, 0, 4, 3, 3])
  }, 30_000)
})
