import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMarkAboveSheet, type MarkOnStage } from './mark-above-sheet'

const PAGE = { width: 1000, height: 1400 }
const STAGE = { width: 390, height: 780 }
let well: HTMLElement
let stage: HTMLElement
let page: { width: number }

beforeEach(() => {
  page = { width: PAGE.width }
  well = document.createElement('div')
  stage = document.createElement('div')
  stage.dataset.testid = 'pdf-scroll'
  const sheet = document.createElement('div')
  sheet.dataset.page = '1'
  stage.append(sheet)
  well.append(stage)
  document.body.append(well)
  Object.defineProperty(stage, 'clientWidth', { get: () => STAGE.width })
  Object.defineProperty(sheet, 'offsetWidth', { get: () => page.width })
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, STAGE.width, STAGE.height))
  vi.spyOn(sheet, 'getBoundingClientRect').mockImplementation(() => new DOMRect(-stage.scrollLeft, -stage.scrollTop, page.width, PAGE.height))
  stage.scrollTo = ((to: ScrollToOptions) => scrollStage(to.left ?? 0, to.top ?? 0)) as typeof stage.scrollTo
  scrollStage(200, 100)
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function scrollStage(left: number, top: number) {
  stage.scrollLeft = left
  stage.scrollTop = top
  stage.dispatchEvent(new Event('scroll'))
}
const pan = (left: number, top: number) => {
  stage.dispatchEvent(new Event('touchmove'))
  scrollStage(left, top)
}
const at = (x: number, y: number): MarkOnStage => ({ key: `${x}:${y}`, page: 1, x, y })
const pinOnScreen = ({ x, y }: MarkOnStage) => ({ x: x * page.width - stage.scrollLeft, y: y * PAGE.height - stage.scrollTop })
const scrolled = () => [stage.scrollLeft, stage.scrollTop]

type Props = { foot: number; mark: MarkOnStage | null }
const closed: Props = { foot: 0, mark: null }
const open = () => renderHook((props: Props) => useMarkAboveSheet({ well, ...props }), { initialProps: closed })

describe('the mark a sheet is about', () => {
  it('comes into the free part above the sheet, and closing brings the view back', () => {
    const view = open()
    const mark = at(0.98, 0.5)
    view.rerender({ foot: 300, mark })
    const pin = pinOnScreen(mark)
    expect(pin.x).toBeGreaterThan(0)
    expect(pin.x).toBeLessThan(STAGE.width)
    expect(pin.y).toBeGreaterThan(0)
    expect(pin.y).toBeLessThan(STAGE.height - 300)

    view.rerender(closed)
    expect(scrolled()).toEqual([200, 100])
  })

  it('leaves a plan alone whose mark is already in the free part', () => {
    const view = open()
    view.rerender({ foot: 300, mark: at(0.4, 0.2) })
    expect(scrolled()).toEqual([200, 100])
  })

  it('stays where the reader moved the plan, also after closing', () => {
    const view = open()
    const mark = at(0.4, 0.5)
    view.rerender({ foot: 300, mark })
    act(() => pan(0, 900))
    view.rerender({ foot: 340, mark })
    expect(scrolled()).toEqual([0, 900])
    view.rerender(closed)
    expect(scrolled()).toEqual([0, 900])
  })

  it('is brought back above the sheet when that grows over a mark the reader still had in view', () => {
    const view = open()
    const mark = at(0.4, 0.3)
    view.rerender({ foot: 300, mark })
    act(() => pan(210, 20))
    view.rerender({ foot: 500, mark })
    expect(pinOnScreen(mark).y).toBeLessThan(STAGE.height - 500)
  })

  it('does not go back to a place of another zoom', () => {
    const view = open()
    view.rerender({ foot: 300, mark: at(0.4, 0.5) })
    const now = scrolled()
    page.width = 2000
    view.rerender(closed)
    expect(scrolled()).toEqual(now)
  })
})
