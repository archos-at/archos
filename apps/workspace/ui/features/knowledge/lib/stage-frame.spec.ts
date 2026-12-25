import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextStageFrame } from './stage-frame'

let stage: HTMLElement
let field: HTMLTextAreaElement

const underAFinger = () =>
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ matches: query === '(pointer: coarse)' }) as MediaQueryList)

beforeEach(() => {
  stage = document.createElement('div')
  field = document.createElement('textarea')
  document.body.append(stage, field)
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const coveredBy = (px: number) => (stage.style.paddingBottom = `${64 + px}px`)
const resting = { width: 382, height: 708 }

describe('the room a page is fitted to', () => {
  it('is the same with a sheet over the foot of the stage', () => {
    coveredBy(249)
    expect(nextStageFrame(resting, stage, { width: 382, height: 459 })).toEqual(resting)
  })

  it('is kept while the keyboard is up for a field, and measured again when it goes', () => {
    underAFinger()
    coveredBy(249)
    field.focus()
    expect(nextStageFrame(resting, stage, { width: 382, height: 125 })).toEqual(resting)
    expect(nextStageFrame(resting, stage, { width: 382, height: 470 })).toEqual({ width: 382, height: 719 })
  })

  it('follows a lower window when nobody writes, and at a desk', () => {
    expect(nextStageFrame(resting, stage, { width: 382, height: 300 })).toEqual({ width: 382, height: 300 })
    field.focus()
    expect(nextStageFrame(resting, stage, { width: 382, height: 300 })).toEqual({ width: 382, height: 300 })
  })

  it('is measured again when the phone is turned, by width alone where the keyboard leaves too little height', () => {
    underAFinger()
    coveredBy(249)
    expect(nextStageFrame(resting, stage, { width: 836, height: 15 })).toEqual({ width: 836, height: 264 })
    field.focus()
    coveredBy(0)
    expect(nextStageFrame(resting, stage, { width: 836, height: 94 })).toEqual({ width: 836, height: 0 })
  })
})
