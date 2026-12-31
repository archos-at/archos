import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { I18nProvider } from '@/i18n'
import type { FileShelf } from '../lib/file-shelf'
import { useAdvancedEntries } from './use-advanced-entries'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('./use-root-sort-param', () => ({ useRootSortParam: () => {} }))

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider initialLocale="de">{children}</I18nProvider>
const entriesOf = (shelf: Partial<FileShelf>, mayRootSort = false) =>
  renderHook(() => useAdvancedEntries(shelf as FileShelf, mayRootSort, true), { wrapper }).result.current.advancedEntries

describe('useAdvancedEntries', () => {
  it('leads from a project to its open points, for whoever may only read too', () => {
    const [label, openPoints] = entriesOf({ source: 'project', projectId: 'p1' })
    expect(label).toEqual({ type: 'label', label: 'Erweitert' })
    expect(openPoints).toMatchObject({ type: 'item', label: 'Offene Punkte' })
    if (openPoints?.type === 'item') openPoints.onSelect?.()
    expect(push).toHaveBeenCalledWith('/app/projects/p1/open-points')
  })

  it('has nothing to say on a shelf without a project', () => {
    expect(entriesOf({ source: 'office', projectId: null })).toEqual([])
  })

  it('gives every entry an icon, so its label stands in the menu column of the others', () => {
    const entries = entriesOf({ source: 'project', projectId: 'p1' }, true).filter((entry) => entry.type === 'item')
    expect(entries).toHaveLength(2)
    expect(entries.every((entry) => entry.icon !== undefined)).toBe(true)
  })

  it('keeps sorting the top level beside it', () => {
    expect(entriesOf({ source: 'project', projectId: 'p1' }, true).map((entry) => ('id' in entry ? entry.id : entry.type))).toEqual(['label', 'open-points', 'root-sort'])
  })
})
