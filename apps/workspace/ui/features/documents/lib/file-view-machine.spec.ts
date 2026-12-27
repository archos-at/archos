// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { back, fileViewOf, holds, looking, take, type FileTool, type FileViewFacts, type FileViewState, type PlanLayer } from './file-view-machine'

type Tape = FileViewFacts['tape']
const facts = (over: Partial<Omit<FileViewFacts, 'tape'>> = {}, tape: Partial<Tape> = {}): FileViewFacts => ({
  tool: 'select',
  draft: null,
  scale: { setting: false, shown: false, canCalibrate: false },
  unscaled: false,
  frameHeld: false,
  selected: { frame: false, annotation: false, room: false, place: false },
  ...over,
  tape: { mode: 'drawn', phase: 'placing', points: [], reading: null, ...tape },
})
const POINT = { x: 0.1, y: 0.2 }
const DRAFT = { page: 1 }
const SHOWN = (canCalibrate: boolean) => ({ setting: false, shown: true, canCalibrate })
const TOOLS: readonly FileTool[] = ['point', 'region', 'measure', 'room', 'ask']

describe('what the tool in hand waits for', () => {
  it.each<[string, FileViewFacts, FileViewState['wait']]>([
    ['nothing in hand', facts(), null],
    ['Anmerkung: a spot', facts({ tool: 'point' }), 'point'],
    ['Anmerkung with its card open', facts({ tool: 'point', draft: DRAFT }), null],
    ['Fragen on touch: a frame', facts({ tool: 'ask' }), 'ask'],
    ['Fragen with a frame held', facts({ tool: 'ask', frameHeld: true }), null],
    ['a region', facts({ tool: 'region' }), null],
    ['Messen on a scaled sheet: the first point', facts({ tool: 'measure' }), 'measure'],
    ['Messen by rooms on a scaled sheet: a room', facts({ tool: 'measure' }, { mode: 'room' }), 'room'],
    ['Messen by count', facts({ tool: 'measure' }, { mode: 'count' }), null],
    ['Messen with a reading', facts({ tool: 'measure' }, { reading: { m: 2 } }), null],
    ['Messen with its value taken into a card: the next first point', facts({ tool: 'measure', draft: DRAFT }), 'measure'],
    ['Fragen with a card open from a change', facts({ tool: 'ask', draft: DRAFT }), 'ask'],
    ['Messen with a chain open: more points', facts({ tool: 'measure' }, { points: [POINT] }), 'chain'],
    ['Messen with the chain measured', facts({ tool: 'measure' }, { points: [POINT], phase: 'measuring' }), null],
    ['Messen by rooms with a point down', facts({ tool: 'measure' }, { mode: 'room', points: [POINT] }), null],
    ['Messen on an unscaled sheet: millimetres on the sheet', facts({ tool: 'measure', unscaled: true }), 'sheet'],
    ['rooms on an unscaled sheet that can be scaled', facts({ tool: 'measure', unscaled: true, scale: SHOWN(true) }, { mode: 'room' }), 'setScale'],
    ['rooms on an unscaled sheet that cannot', facts({ tool: 'measure', unscaled: true, scale: SHOWN(false) }, { mode: 'room' }), 'noScale'],
    ['rooms on an unscaled sheet before the scale shows', facts({ tool: 'measure', unscaled: true }, { mode: 'room' }), null],
    ['Maßstab prüfen over Messen', facts({ tool: 'measure', draft: DRAFT, scale: { setting: true, shown: true, canCalibrate: true } }), null],
  ])('%s', (_, given, wait) => {
    expect(fileViewOf(given).wait).toBe(wait)
  })
})

describe('the tool in hand', () => {
  it.each<[FileViewFacts['tool'], Tape['mode'], FileTool | null]>([
    ['select', 'drawn', null],
    ['point', 'drawn', 'point'],
    ['region', 'drawn', 'region'],
    ['ask', 'drawn', 'ask'],
    ['measure', 'drawn', 'measure'],
    ['measure', 'count', 'measure'],
    ['measure', 'room', 'room'],
  ])('%s by %s holds %s, under a draft and Maßstab prüfen too', (tool, mode, held) => {
    expect(fileViewOf(facts({ tool }, { mode })).tool).toBe(held)
    expect(fileViewOf(facts({ tool, draft: DRAFT, scale: { setting: true, shown: true, canCalibrate: true } }, { mode })).tool).toBe(held)
  })

  it('keeps Messen pressed for rooms and count, and no other word for another tool', () => {
    const pressed = (tool: FileViewFacts['tool'], mode: Tape['mode']) =>
      TOOLS.filter((word) => holds(fileViewOf(facts({ tool }, { mode })), word))
    expect(pressed('measure', 'room')).toEqual(['measure', 'room'])
    expect(pressed('measure', 'count')).toEqual(['measure'])
    expect(pressed('point', 'drawn')).toEqual(['point'])
    expect(pressed('select', 'drawn')).toEqual([])
  })

  it('lets marks and rooms take a press only with nothing in hand and no card open, whatever is selected', () => {
    expect(looking(fileViewOf(facts()))).toBe(true)
    expect(looking(fileViewOf(facts({ selected: { frame: true, annotation: true, room: true, place: false } })))).toBe(true)
    expect(looking(fileViewOf(facts({ draft: DRAFT })))).toBe(false)
    for (const tool of ['point', 'region', 'ask', 'measure'] as const) expect(looking(fileViewOf(facts({ tool })))).toBe(false)
  })
})

describe('a word in the bar', () => {
  const states: ReadonlyArray<[string, FileViewState]> = [
    ['nothing in hand', fileViewOf(facts())],
    ['a selection', fileViewOf(facts({ selected: { frame: false, annotation: true, room: false, place: false } }))],
    ...TOOLS.map((tool): [string, FileViewState] => [`${tool} in hand`, { tool, wait: null, layers: ['tool'] }]),
    ['Anmerkung with its card open', fileViewOf(facts({ tool: 'point', draft: DRAFT }))],
    ['Maßstab prüfen over Messen', fileViewOf(facts({ tool: 'measure', draft: DRAFT, scale: { setting: true, shown: true, canCalibrate: true } }))],
  ]
  it.each(states.flatMap(([name, state]) => TOOLS.map((tool) => [name, tool, state] as const)))('%s, then %s', (_, tool, state) => {
    expect(take(state, tool)).toBe(state.tool === tool ? null : tool)
  })
})

const CLOSES: Record<PlanLayer, (given: FileViewFacts) => FileViewFacts> = {
  scale: (given) => ({ ...given, scale: { ...given.scale, setting: false } }),
  draft: (given) => ({ ...given, draft: null }),
  placed: (given) => ({ ...given, tape: { ...given.tape, points: [], phase: 'placing', reading: null } }),
  tool: (given) => ({ ...given, tool: 'select' }),
  frame: (given) => ({ ...given, selected: { ...given.selected, frame: false } }),
  annotation: (given) => ({ ...given, selected: { ...given.selected, annotation: false } }),
  room: (given) => ({ ...given, selected: { ...given.selected, room: false } }),
  place: (given) => ({ ...given, selected: { ...given.selected, place: false } }),
}
const presses = (given: FileViewFacts): PlanLayer[] => {
  const steps: PlanLayer[] = []
  for (let step = back(fileViewOf(given)); step !== null; step = back(fileViewOf(given))) {
    steps.push(step)
    given = CLOSES[step](given)
  }
  return steps
}

describe('Escape', () => {
  it('closes one layer a press: Maßstab prüfen, the card, the points, the tool, then the frame, the annotation, the room, the place of an answer', () => {
    const everything = facts(
      { tool: 'measure', draft: DRAFT, scale: { setting: true, shown: true, canCalibrate: true }, selected: { frame: true, annotation: true, room: true, place: true } },
      { points: [POINT, POINT] }
    )
    expect(fileViewOf(everything).layers).toEqual(['scale', 'draft', 'placed', 'tool', 'frame', 'annotation', 'room', 'place'])
    expect(presses(everything)).toEqual(['scale', 'draft', 'placed', 'tool', 'frame', 'annotation', 'room', 'place'])
  })

  it.each<[string, FileViewFacts, PlanLayer[]]>([
    ['nothing open lets the view itself close', facts(), []],
    ['Anmerkung in hand', facts({ tool: 'point' }), ['tool']],
    ['Anmerkung with its card open', facts({ tool: 'point', draft: DRAFT }), ['draft', 'tool']],
    ['Messen with a chain open', facts({ tool: 'measure' }, { points: [POINT] }), ['placed', 'tool']],
    ['Messen with a reading', facts({ tool: 'measure' }, { points: [POINT, POINT], phase: 'measured', reading: { m: 2 } }), ['placed', 'tool']],
    ['Messen refused with no point left', facts({ tool: 'measure' }, { phase: 'refused' }), ['placed', 'tool']],
    ['a measurement card from the tape', facts({ tool: 'measure', draft: DRAFT }, { points: [POINT, POINT], phase: 'measured' }), ['draft', 'placed', 'tool']],
    ['a frame offered', facts({ selected: { frame: true, annotation: false, room: false, place: false } }), ['frame']],
    ['an annotation opened', facts({ selected: { frame: false, annotation: true, room: false, place: false } }), ['annotation']],
    ['a room opened', facts({ selected: { frame: false, annotation: false, room: true, place: false } }), ['room']],
    ['a place of an answer held', facts({ selected: { frame: false, annotation: false, room: false, place: true } }), ['place']],
  ])('%s', (_, given, steps) => {
    expect(presses(given)).toEqual(steps)
  })
})

describe('placing and finishing move the state through the facts', () => {
  it('Messen: armed for the first point, a chain once one is down, nothing to wait for once measured, empty again on Escape', () => {
    const armed = facts({ tool: 'measure' })
    expect(fileViewOf(armed)).toEqual({ tool: 'measure', wait: 'measure', layers: ['tool'] })
    const placed = { ...armed, tape: { ...armed.tape, points: [POINT] } }
    expect(fileViewOf(placed)).toEqual({ tool: 'measure', wait: 'chain', layers: ['placed', 'tool'] })
    const finished = { ...placed, tape: { ...placed.tape, points: [POINT, POINT], phase: 'measured', reading: { m: 2 } } }
    expect(fileViewOf(finished)).toEqual({ tool: 'measure', wait: null, layers: ['placed', 'tool'] })
    expect(fileViewOf(CLOSES.placed(finished))).toEqual(fileViewOf(armed))
  })

  it('Anmerkung: a spot placed opens its card over the tool, and dropping the card waits for the next spot', () => {
    const armed = facts({ tool: 'point' })
    const drafting = { ...armed, draft: DRAFT }
    expect(fileViewOf(drafting)).toEqual({ tool: 'point', wait: null, layers: ['draft', 'tool'] })
    expect(fileViewOf(CLOSES.draft(drafting))).toEqual({ tool: 'point', wait: 'point', layers: ['tool'] })
  })
})

describe('another surface', () => {
  type ModelKinds = { tool: 'measure' | 'section' | 'note'; wait: 'point'; layer: 'placed' | 'tool' | 'details' | 'properties' | 'mark' | 'selection' }
  const model: FileViewState<ModelKinds> = { tool: 'section', wait: null, layers: ['tool', 'details', 'properties', 'mark', 'selection'] }

  it('declares its own tools and layers, and Escape closes them in its own order', () => {
    expect(back(model)).toBe('tool')
    expect(back({ ...model, layers: model.layers.slice(1) })).toBe('details')
    expect(back({ ...model, layers: [] })).toBeNull()
    expect(take(model, 'section')).toBeNull()
    expect(take(model, 'note')).toBe('note')
  })
})
