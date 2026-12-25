import { renderHook } from '@/test-utils'
import { describe, expect, test } from 'vitest'

import type { RailSide } from './rail-side'
import { useStandingSide } from './use-standing-side'

const standing = (pathname: string, lastSide?: RailSide) =>
  renderHook(({ at }) => useStandingSide(at, lastSide, ['p1', 'p2']), { initialProps: { at: pathname } })

describe('useStandingSide', () => {
  test('a page of the office keeps the side the person came from', () => {
    const { result, rerender } = standing('/app/projects/p2/files')
    expect(result.current).toEqual({ side: { mode: 'project', projectId: 'p2' }, onSide: true })
    rerender({ at: '/app/inbox' })
    expect(result.current).toEqual({ side: { mode: 'project', projectId: 'p2' }, onSide: false })
  })

  test('opened directly, a page of the office stands beside the last side, if that project is still reachable', () => {
    expect(standing('/app/inbox', { mode: 'project', projectId: 'p1' }).result.current.side).toEqual({ mode: 'project', projectId: 'p1' })
    expect(standing('/app/inbox', { mode: 'project', projectId: 'gone' }).result.current.side).toEqual({ mode: 'personal', projectId: null })
  })
})
