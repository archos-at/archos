import { afterEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import { measureResponseSchema, type TapeCount } from '@/lib/drawing-tape/wire'
import { CountFindings, countFindingMarks } from './count-findings'

const COUNT: TapeCount = {
  total: 2,
  withExample: 3,
  example: [0.9, 0.9, 0.04, 0.04],
  boxes: [
    [0.1, 0.2, 0.05, 0.05],
    [0.6, 0.7, 0.05, 0.05],
  ],
  unsure: [],
  suggestions: [],
  kinds: [],
  pointed: true,
}

const countOf = (answer: unknown): TapeCount => {
  const parsed = measureResponseSchema.parse({ count: answer })
  if (!('count' in parsed)) throw new Error('not a count')
  return parsed.count
}

const choose = async (finding: string) => {
  const user = userEvent.setup()
  await user.click(screen.getByTestId('measure-count-findings'))
  await user.click(await screen.findByTestId(`measure-count-findings-${finding}`))
  return user
}

afterEach(() => {
  vi.useRealTimers()
})

describe('findings from a count', () => {
  it('raises no finding on the example boxed in the legend', () => {
    const legend: [number, number, number, number] = [0.9, 0.9, 0.04, 0.04]
    const count = countOf({ total: 2, withExample: 3, example: legend, boxes: COUNT.boxes })

    const marks = countFindingMarks(count.boxes, 1, 'deviation', (index, total) => `Sockets ${index} of ${total}`)

    expect([count.total, count.withExample]).toEqual([2, 3])
    expect(marks.map(({ x, y }) => [x, y])).toEqual([
      [0.1, 0.2],
      [0.6, 0.7],
    ])
    expect(marks.map(({ body }) => body)).toEqual(['Sockets 1 of 2', 'Sockets 2 of 2'])
  })

  it('turns every counted box into a region finding on its page, numbered and named', () => {
    const marks = countFindingMarks(COUNT.boxes, 3, 'deviation', (index, total) => `Doors ${index} of ${total}`)
    expect(marks).toEqual([
      { page: 3, shape: 'region', x: 0.1, y: 0.2, w: 0.05, h: 0.05, kind: 'defect', body: 'Doors 1 of 2', finding: 'deviation' },
      { page: 3, shape: 'region', x: 0.6, y: 0.7, w: 0.05, h: 0.05, kind: 'defect', body: 'Doors 2 of 2', finding: 'deviation' },
    ])
    expect(countFindingMarks(COUNT.boxes, 1, 'undecidable', String)[0].kind).toBe('question')
  })

  it('marks all places in one request once the moment to undo has passed', async () => {
    const onCreate = vi.fn(async () => [])
    render(<CountFindings boxes={COUNT.boxes} page={2} name="Doors" onCreate={onCreate} undoMs={5_000} />)

    await userEvent.setup().click(screen.getByTestId('measure-count-findings'))
    const deviation = await screen.findByTestId('measure-count-findings-deviation')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fireEvent.click(deviation)

      await act(async () => {
        vi.advanceTimersByTime(4_999)
      })
      expect(screen.getByTestId('measure-count-findings-held')).toHaveTextContent('2 findings as “Deviation” in a moment')
      expect(onCreate).not.toHaveBeenCalled()

      await act(async () => {
        vi.advanceTimersByTime(1)
      })
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(screen.getByTestId('measure-count-findings-done')).toHaveTextContent('2 findings set'))
    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(onCreate).toHaveBeenCalledWith([
      expect.objectContaining({ page: 2, body: 'Doors 1 of 2', finding: 'deviation', kind: 'defect' }),
      expect.objectContaining({ page: 2, body: 'Doors 2 of 2', finding: 'deviation', kind: 'defect' }),
    ])
  })

  it('sends nothing when the person undoes in time, by the button or by Ctrl+Z inside the review dialog', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onCreate = vi.fn(async () => [])
    render(
      <div role="dialog">
        <CountFindings boxes={COUNT.boxes} page={1} name="" onCreate={onCreate} undoMs={60_000} />
      </div>
    )

    const user = await choose('met')
    await user.click(screen.getByTestId('measure-count-findings-undo'))
    expect(screen.getByTestId('measure-count-findings-undone')).toBeInTheDocument()

    await choose('undecidable')
    fireEvent.keyDown(screen.getByTestId('measure-count-findings-held'), { key: 'z', ctrlKey: true })
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('says nothing was marked when the request fails, and offers it again', async () => {
    const onCreate = vi.fn(async () => {
      throw new Error('down')
    })
    render(<CountFindings boxes={COUNT.boxes} page={1} name="" onCreate={onCreate} undoMs={10} />)

    await choose('not_read')

    expect(await screen.findByTestId('measure-count-findings-failed')).toHaveTextContent('Nothing was marked')
    expect(screen.getByTestId('measure-count-findings')).toHaveTextContent('Try again')
    expect(onCreate).toHaveBeenCalledWith([expect.objectContaining({ body: 'Counted symbol 1 of 2', finding: 'not_read' }), expect.anything()])
  })
})
