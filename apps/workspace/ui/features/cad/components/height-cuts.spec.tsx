import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { drawn } from '@/app/dev/_fixtures/cad'
import { LOWER_WALL_SCENE, MOVED_SCENE, SILL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { I18nProvider } from '@/i18n'
import { heightChanges } from '../lib/heights'
import { onlyWhereItStays } from '../lib/plan-shapes'
import { ChangePicture } from './change-picture'

type Scene = Parameters<typeof drawn>[0]
const cutsOf = (scene: Scene, status: Parameters<typeof drawn>[1] = 'previewed'): string | null => {
  render(
    <I18nProvider initialLocale="de">
      <ChangePicture change={drawn(scene, status, { id: 'heights' })} />
    </I18nProvider>
  )
  return screen.queryByTestId('cad-height-cuts')?.querySelector('svg')?.getAttribute('aria-label')?.replaceAll('\u00A0', ' ') ?? null
}

describe('heights seen from the side', () => {
  it('tell both edges of a window whose sill rises, the most common case first', () => {
    expect(cutsOf(SILL_SCENE)).toBe(
      '8 Fenster, Unterkante 0,90 m → 1,05 m, Oberkante 2,30 m → 2,45 m. 2 Fenster, Unterkante 0,90 m → 1,20 m, Oberkante 2,30 m → 2,60 m'
    )
  })

  it('tell only the edge that moves', () => {
    expect(cutsOf(LOWER_WALL_SCENE)).toBe('10 Wände, Oberkante 3,00 m → 2,75 m')
  })

  it('are not drawn for what only moves in plan or was refused', () => {
    expect(cutsOf(MOVED_SCENE)).toBeNull()
    expect(cutsOf(SILL_SCENE, 'refused')).toBeNull()
  })

  it('leave out what the person takes out, and stand there as they were', () => {
    const plan = LOWER_WALL_SCENE.picture.plan
    expect(heightChanges([plan], LOWER_WALL_SCENE.changes.slice(0, 3))[0].elements).toBe(3)
    const back = onlyWhereItStays(plan.shapes, () => true).filter(({ role }) => role === 'changed')
    expect(new Set(back.map(({ height }) => height))).toEqual(new Set([3]))
    expect(heightChanges([{ ...plan, shapes: back }], LOWER_WALL_SCENE.changes)).toEqual([])
  })
})
