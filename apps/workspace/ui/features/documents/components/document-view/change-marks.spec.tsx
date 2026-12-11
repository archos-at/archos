import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FOLD_COUNT_PX } from '../../lib/change-mark-layout'
import { changePages } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import type { PinView } from '../../lib/drawn-pins'
import { ChangeMarks, markPins } from './change-marks'
import { mark } from './document-view-changes.fixtures'

const CLUSTER = changePages(
  changesResponse(
    [comparisonRow(1)],
    [
      changeRow('chg-dimension', { foundAt: 0, words: '2,30, war 1,20', newerBox: { x: 0.3, y: 0.4, w: 0.02, h: 0.02 } }),
      changeRow('chg-lines', { foundAt: 1, words: 'Linien neu', newerBox: { x: 0.33, y: 0.41, w: 0.02, h: 0.02 } }),
      changeRow('chg-door', { foundAt: 2, words: 'Um 1,1 m verschoben', newerBox: { x: 0.31, y: 0.44, w: 0.02, h: 0.02 } }),
    ]
  )
)
const PIN_SIX = { page: 1, x: 0.36, y: 0.47 }
const CLIPS = /(^|\s)(truncate|overflow-\S+|text-ellipsis|line-clamp-\S+|contain-\S+)(\s|$)/

let restoreLayout = () => {}
afterEach(() => restoreLayout())

const marks = ({ width, height, touch, selected = null }: { width: number; height: number; touch: boolean; selected?: string | null }) => {
  restoreLayout = installLayoutObservers({ frameWidth: width, frameHeight: height })
  const select = vi.fn()
  const open = CLUSTER.flatMap((page) => page.changes).find((change) => change.id === selected) ?? null
  render(<ChangeMarks page={1} changes={{ pages: CLUSTER, selected: open, select }} revision={null} pins={[PIN_SIX]} touch={touch} inert={false} />)
  return select
}

describe('change marks too close for a finger', () => {
  it('on a tablet at sheet zoom are one „△" that lists each change, and a press on one opens that one', async () => {
    const select = marks({ width: 400, height: 280, touch: true })

    expect(screen.queryAllByTestId('change-mark-label')).toEqual([])
    const fold = screen.getByTestId('change-mark-fold')
    expect(fold).toHaveAccessibleName('3 changes here: 2,30, war 1,20; Linien neu; Um 1,1 m verschoben')
    expect(fold).toHaveClass('touch-target')
    for (const box of [fold, fold.parentElement!]) expect(box.className).not.toMatch(CLIPS)

    fireEvent.click(fold)
    const list = await screen.findByTestId('change-mark-fold-list')
    const items = within(list).getAllByTestId('change-mark-fold-item')
    expect(items.map((item) => item.textContent)).toEqual(['△2,30, war 1,20', '△Linien neu', '△Um 1,1 m verschoben'])

    fireEvent.click(items[2]!)

    expect(select).toHaveBeenCalledExactlyOnceWith('chg-door', 'mark')
    await waitFor(() => expect(screen.queryByTestId('change-mark-fold-list')).toBeNull())
  })

  it('carry on their corner how many changes they hold, as far out as the layout keeps free, so a finger sees there is more than one before it presses', () => {
    marks({ width: 400, height: 280, touch: true })

    const count = within(screen.getByTestId('change-mark-fold')).getByTestId('change-mark-fold-count')
    expect(count).toHaveTextContent(/^3×$/)
    expect(count).toHaveAttribute('aria-hidden', 'true')
    expect(count).toHaveClass('change-mark-fold-count')
    expect(count.style.top).toBe(`-${FOLD_COUNT_PX}px`)
    expect(count.style.right).toBe(`-${FOLD_COUNT_PX}px`)
  })

  it('are ringed as the open change while they hold it, and only then', () => {
    marks({ width: 400, height: 280, touch: true, selected: 'chg-lines' })
    expect(screen.getByTestId('change-mark-fold')).toHaveAttribute('aria-current', 'true')
  })

  it('are not ringed while the open change is elsewhere', () => {
    marks({ width: 400, height: 280, touch: true })
    expect(screen.getByTestId('change-mark-fold')).toHaveAttribute('aria-current', 'false')
  })

  it('at 200 % each get their own label in words, and a press on a label opens the change it names', () => {
    const select = marks({ width: 2000, height: 1400, touch: false })

    expect(screen.queryByTestId('change-mark-fold')).toBeNull()
    const patches = screen.getAllByTestId('change-mark')
    expect(patches.map((patch) => within(patch).getByTestId('change-mark-label').textContent)).toEqual([
      '△ 2,30, war 1,20',
      '△ Linien neu',
      '△ Um 1,1 m verschoben',
    ])

    fireEvent.click(within(patches[2]!).getByTestId('change-mark-label'))

    expect(select).toHaveBeenCalledExactlyOnceWith('chg-door', 'mark')
  })

  it('leaves a label\'s finger room unclipped: only the words inside it shorten', () => {
    marks({ width: 2000, height: 1400, touch: true })

    for (const label of screen.getAllByTestId('change-mark-label')) {
      expect(label.className).not.toMatch(CLIPS)
      expect(within(label).getByTestId('change-mark-label-text')).toHaveClass('truncate')
    }
  })
})

describe('the pins a change label keeps clear of', () => {
  const annotations = [
    mark({ id: 'open-here', x: 0.1, y: 0.2 }),
    mark({ id: 'resolved-here', status: 'resolved', x: 0.2, y: 0.3 }),
    mark({ id: 'ghost', onCurrentRevision: false, x: 0.3, y: 0.4 }),
    mark({ id: 'settled-ghost', onCurrentRevision: false, status: 'resolved', x: 0.5, y: 0.6 }),
    mark({ id: 'elsewhere', documentId: 'doc-other', onCurrentRevision: false, x: 0.7, y: 0.8 }),
    mark({ id: 'measure-here', shape: 'line', points: [[0.4, 0.5], [0.6, 0.5]], x: 0.4, y: 0.5 }),
  ]
  const view: Omit<PinView, 'page'> = { documentId: 'doc-1', selectedId: null, focus: null, findingFilter: 'all', older: false, focused: true }

  it('are only the pins the plan draws: the open ones of this Fassung and an earlier one\'s, not one resolved here, settled, on another document or a kept measure, which is drawn as its line', () => {
    expect(markPins(annotations, view)).toEqual([
      { page: 1, x: 0.1, y: 0.2 },
      { page: 1, x: 0.3, y: 0.4 },
    ])
  })

  it('follow what the plan draws: a resolved one while it is selected, and the closed ones without the ghosts while those are in focus', () => {
    expect(markPins(annotations, { ...view, selectedId: 'resolved-here' })).toEqual([
      { page: 1, x: 0.1, y: 0.2 },
      { page: 1, x: 0.2, y: 0.3 },
      { page: 1, x: 0.3, y: 0.4 },
    ])
    expect(markPins(annotations, { ...view, focus: 'closed' })).toEqual([
      { page: 1, x: 0.1, y: 0.2 },
      { page: 1, x: 0.2, y: 0.3 },
    ])
  })
})
