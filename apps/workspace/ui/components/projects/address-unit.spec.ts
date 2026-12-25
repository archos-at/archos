/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import type { SiteCandidate } from '@/lib/site-resolution/wire'
import { withEditedUnit } from './address-unit'

const PICKED = { addressId: 'at-bev:wald-28', label: 'Waldweg Hollabrunn 28, 2020 Hollabrunn' } as SiteCandidate

describe('editing a picked address', () => {
  test.each([
    ['Waldweg Hollabrunn 28/2, 2020 Hollabrunn', '/2'],
    ['Waldweg Hollabrunn 28/2/5, 2020 Hollabrunn', '/2/5'],
    ['Waldweg Hollabrunn 28 Stiege 2 Top 5, 2020 Hollabrunn', ' Stiege 2 Top 5'],
    ['Waldweg Hollabrunn 28/Top 3, 2020 Hollabrunn', '/Top 3'],
  ])('keeps the picked address when only a unit is added: %s', (typed, unit) => {
    expect(withEditedUnit(PICKED, typed)).toMatchObject({ addressId: 'at-bev:wald-28', unit, label: typed })
  })

  test('keeps it when the unit is changed or taken away again', () => {
    const withUnit = withEditedUnit(PICKED, 'Waldweg Hollabrunn 28/2, 2020 Hollabrunn')
    expect(withUnit && withEditedUnit(withUnit, 'Waldweg Hollabrunn 28/3, 2020 Hollabrunn')).toMatchObject({ unit: '/3' })
    expect(withUnit && withEditedUnit(withUnit, 'Waldweg Hollabrunn 28, 2020 Hollabrunn')).toMatchObject({ addressId: 'at-bev:wald-28', unit: undefined })
  })

  test.each([
    ['another number', 'Waldweg Hollabrunn 280, 2020 Hollabrunn'],
    ['another street', 'Waldgasse 28/2, 2020 Hollabrunn'],
    ['another place', 'Waldweg Hollabrunn 28/2, 2020 Wien'],
    ['a half-typed line', 'Waldweg Hollabrunn 28/'],
  ])('lets go of it for %s', (_, typed) => {
    expect(withEditedUnit(PICKED, typed)).toBeNull()
  })
})
