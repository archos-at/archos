// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fileViewOf, type FileViewFacts, type FileViewState } from './file-view-machine'
import { entriesAt, type MenuFacts, type MenuLine, type MenuTarget } from './file-view-menu'

const ALL: MenuFacts = {
  annotate: true,
  measure: true,
  ask: true,
  keepRoom: true,
  countAlike: true,
  copySpot: true,
  takeRoom: true,
  checkScale: true,
  step: true,
  editable: true,
  guests: true,
  delegate: true,
  deletable: true,
  finish: true,
  close: true,
  asNote: true,
  file: true,
}
const NONE: MenuFacts = Object.fromEntries(Object.keys(ALL).map((key) => [key, false])) as unknown as MenuFacts

const view = (over: Partial<Omit<FileViewFacts, 'tape'>> = {}, tape: Partial<FileViewFacts['tape']> = {}): FileViewState =>
  fileViewOf({
    tool: 'select',
    draft: null,
    scale: { setting: false, shown: false, canCalibrate: false },
    unscaled: false,
    frameHeld: false,
    selected: { frame: false, annotation: false, room: false, place: false },
    ...over,
    tape: { mode: 'drawn', phase: 'placing', points: [], reading: null, ...tape },
  })
const POINT = { x: 0.2, y: 0.3 }
const STATES = {
  looking: view(),
  measuring: view({ tool: 'measure' }),
  rooms: view({ tool: 'measure' }, { mode: 'room' }),
  chain: view({ tool: 'measure' }, { points: [POINT] }),
  measured: view({ tool: 'measure' }, { points: [POINT, POINT], phase: 'measured', reading: { m: 2 } }),
  annotating: view({ tool: 'point' }),
  asking: view({ tool: 'ask' }),
  drafting: view({ tool: 'point', draft: { page: 1 } }),
} satisfies Record<string, FileViewState>

const words = (lines: readonly MenuLine[]): string[] =>
  lines.map((line) =>
    typeof line === 'string' ? (line === 'separator' ? '|' : 'FILE') : 'heading' in line ? `# ${line.heading}` : `${line.entry}${line.off ? ' (off)' : ''}${line.key ? ` ${line.key}` : ''}`
  )

describe('the right-click menu, by state and target', () => {
  it.each<[keyof typeof STATES, MenuTarget, string[]]>([
    ['looking', 'spot', ['# place', 'annotateHere', 'measureFrom', 'ask', 'keepRoom', '|', 'countAlike', '|', 'copySpot', '|', 'FILE']],
    ['looking', 'mark', ['# mark', 'open', 'nextStep', '|', 'assignee', 'due', 'visibleTo', '|', 'delegate', 'delete', '|', 'FILE']],
    ['looking', 'frame', ['# frame', 'ask', 'annotate', '|', 'FILE']],
    ['looking', 'background', ['fit', '|', 'FILE']],
    ['looking', 'passage', ['# passage', 'copy', 'annotate', 'ask', '|', 'FILE']],
    ['measuring', 'spot', ['# measure', 'measureFrom', 'takeRoom', '|', 'checkScale', 'stopMeasuring Esc', '|', 'FILE']],
    ['measuring', 'mark', ['# measure', 'measureFrom', 'takeRoom', '|', 'checkScale', 'stopMeasuring Esc', '|', 'FILE']],
    ['measuring', 'background', ['# measure', 'checkScale', 'stopMeasuring Esc', '|', 'FILE']],
    ['rooms', 'spot', ['# measure', 'measureFrom', '|', 'checkScale', 'stopMeasuring Esc', '|', 'FILE']],
    ['chain', 'spot', ['# measure', 'finish ↵', 'closeArea', '|', 'undoPoint ⌫', 'discardMeasure Esc']],
    ['chain', 'mark', ['# measure', 'finish ↵', 'closeArea', '|', 'undoPoint ⌫', 'discardMeasure Esc']],
    ['chain', 'background', ['# measure', 'finish ↵', 'closeArea', '|', 'undoPoint ⌫', 'discardMeasure Esc']],
    ['measured', 'spot', ['# measure', 'asNote', 'discardMeasure Esc', '|', 'checkScale', 'stopMeasuring', '|', 'FILE']],
    ['measured', 'background', ['# measure', 'asNote', 'discardMeasure Esc', '|', 'checkScale', 'stopMeasuring', '|', 'FILE']],
    ['annotating', 'spot', ['# annotate', 'annotateHere', '|', 'cancel Esc', '|', 'FILE']],
    ['annotating', 'mark', ['# annotate', 'annotateHere', '|', 'cancel Esc', '|', 'FILE']],
    ['annotating', 'background', ['# annotate', 'cancel Esc', '|', 'FILE']],
    ['asking', 'spot', ['# ask', 'cancel Esc', '|', 'FILE']],
    ['drafting', 'spot', ['# draft', 'discardDraft Esc', '|', 'FILE']],
    ['drafting', 'mark', ['# draft', 'discardDraft Esc', '|', 'FILE']],
    ['drafting', 'background', ['# draft', 'discardDraft Esc', '|', 'FILE']],
    ['drafting', 'passage', ['# passage', 'copy', 'annotate', 'ask', '|', 'FILE']],
  ])('%s at a %s', (state, target, lines) => {
    expect(words(entriesAt(STATES[state], target, ALL))).toEqual(lines)
  })

  it('greys what an open chain cannot do yet, and keeps the rest', () => {
    expect(words(entriesAt(STATES.chain, 'spot', NONE))).toEqual(['# measure', 'finish (off) ↵', 'closeArea (off)', '|', 'undoPoint ⌫', 'discardMeasure Esc'])
  })

  it('leaves out what the place and the rights do not allow, and never leaves a separator dangling', () => {
    expect(words(entriesAt(STATES.looking, 'spot', NONE))).toEqual(['# place'])
    expect(words(entriesAt(STATES.looking, 'spot', { ...NONE, copySpot: true }))).toEqual(['# place', 'copySpot'])
    expect(words(entriesAt(STATES.looking, 'mark', { ...NONE, deletable: true, file: true }))).toEqual(['# mark', 'open', '|', 'delete', '|', 'FILE'])
    expect(words(entriesAt(STATES.looking, 'mark', { ...ALL, guests: false, delegate: false }))).toEqual(['# mark', 'open', 'nextStep', '|', 'assignee', 'due', '|', 'delete', '|', 'FILE'])
    expect(words(entriesAt(STATES.measuring, 'spot', { ...NONE, measure: true }))).toEqual(['# measure', 'measureFrom', '|', 'stopMeasuring Esc'])
    expect(words(entriesAt(STATES.measured, 'spot', { ...NONE, file: true }))).toEqual(['# measure', 'discardMeasure Esc', '|', 'stopMeasuring', '|', 'FILE'])
  })

  it('gives a host without a machine, the guest review, the menu of nothing in hand', () => {
    expect(entriesAt(STATES.looking, 'spot', { ...ALL, file: false }).includes('file')).toBe(false)
    expect(words(entriesAt(view({ selected: { frame: false, annotation: true, room: true, place: false } }), 'spot', ALL))[0]).toBe('# place')
  })
})
