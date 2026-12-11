import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { changePages } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { ChangeMarks } from './change-marks'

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

let restoreLayout = () => {}
afterEach(() => restoreLayout())

const marks = ({ width, height, touch }: { width: number; height: number; touch: boolean }) => {
  restoreLayout = installLayoutObservers({ frameWidth: width, frameHeight: height })
  const select = vi.fn()
  render(<ChangeMarks page={1} changes={{ pages: CLUSTER, selected: null, select }} revision={null} pins={[PIN_SIX]} touch={touch} inert={false} />)
  return select
}

describe('change marks too close for a finger', () => {
  it('on a tablet at sheet zoom are one „△" that lists each change, and a press on one opens that one', async () => {
    const select = marks({ width: 400, height: 280, touch: true })

    expect(screen.queryAllByTestId('change-mark-label')).toEqual([])
    const fold = screen.getByTestId('change-mark-fold')
    expect(fold).toHaveAccessibleName('3 changes here: 2,30, war 1,20; Linien neu; Um 1,1 m verschoben')

    fireEvent.click(fold)
    const list = await screen.findByTestId('change-mark-fold-list')
    const items = within(list).getAllByTestId('change-mark-fold-item')
    expect(items.map((item) => item.textContent)).toEqual(['△2,30, war 1,20', '△Linien neu', '△Um 1,1 m verschoben'])

    fireEvent.click(items[2]!)

    expect(select).toHaveBeenCalledExactlyOnceWith('chg-door', 'mark')
    await waitFor(() => expect(screen.queryByTestId('change-mark-fold-list')).toBeNull())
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
})
