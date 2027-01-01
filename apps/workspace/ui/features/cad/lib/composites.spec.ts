import { expect, it } from 'vitest'
import { WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { isToldByCuts, layerChange } from './composites'

it('lets the two cuts speak for the change only where every element gets the build-up they show', () => {
  const rows = WALL_SCENE.changes
  const cuts = layerChange(rows, WALL_SCENE.picture.composites)
  if (!cuts) throw new Error('the scene draws its build-up')
  const alike = rows.filter(({ before }) => before === cuts.before?.name)
  expect(isToldByCuts(alike, cuts, new Set())).toBe(true)
  const [first, ...rest] = alike
  expect(isToldByCuts([{ ...first, after: 'AW ohne Schichten' }, ...rest], cuts, new Set())).toBe(false)
})
