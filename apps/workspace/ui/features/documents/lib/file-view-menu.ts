import { back, type FileViewState } from './file-view-machine'

/** What a right-click in an open file lands on. */
export type MenuTarget = 'spot' | 'mark' | 'frame' | 'background' | 'passage'

export type MenuHeading = 'place' | 'mark' | 'measure' | 'annotate' | 'ask' | 'draft' | 'frame' | 'passage'

export type MenuEntry =
  | 'annotateHere'
  | 'measureFrom'
  | 'ask'
  | 'keepRoom'
  | 'countAlike'
  | 'copySpot'
  | 'open'
  | 'nextStep'
  | 'assignee'
  | 'due'
  | 'visibleTo'
  | 'delegate'
  | 'delete'
  | 'takeRoom'
  | 'checkScale'
  | 'stopMeasuring'
  | 'finish'
  | 'closeArea'
  | 'undoPoint'
  | 'discardMeasure'
  | 'asNote'
  | 'cancel'
  | 'discardDraft'
  | 'annotate'
  | 'copy'
  | 'fit'

export type MenuKey = 'Esc' | '↵' | '⌫'

export type MenuLine = { heading: MenuHeading } | { entry: MenuEntry; off?: true; key?: MenuKey } | 'separator' | 'file'

/** What the place, the person's rights and the tape allow; false leaves the entry out, or greys it in an open chain. */
export interface MenuFacts {
  annotate: boolean
  measure: boolean
  ask: boolean
  keepRoom: boolean
  countAlike: boolean
  copySpot: boolean
  takeRoom: boolean
  checkScale: boolean
  step: boolean
  editable: boolean
  guests: boolean
  delegate: boolean
  deletable: boolean
  finish: boolean
  close: boolean
  asNote: boolean
  file: boolean
}

const measuring = (state: FileViewState): boolean => state.tool === 'measure' || state.tool === 'room'

function escapeEntry(state: FileViewState): MenuEntry | null {
  const layer = back(state)
  if (layer === 'draft') return 'discardDraft'
  if (layer === 'placed') return 'discardMeasure'
  if (layer === 'tool') return measuring(state) ? 'stopMeasuring' : 'cancel'
  return null
}

function tidy(lines: readonly MenuLine[]): MenuLine[] {
  const kept: MenuLine[] = []
  for (const line of lines) {
    const last = kept.at(-1)
    if (line === 'separator' && (last === undefined || last === 'separator' || (typeof last === 'object' && 'heading' in last))) continue
    kept.push(line)
  }
  return kept.at(-1) === 'separator' ? kept.slice(0, -1) : kept
}

/** The right-click menu as lines: what this state allows at this target, its heading first and the file's own actions last; Esc marks the entry the next Escape does. */
export function entriesAt(state: FileViewState, target: MenuTarget, facts: MenuFacts): MenuLine[] {
  const escape = escapeEntry(state)
  const entry = (name: MenuEntry, shown = true, more: { off?: boolean; key?: MenuKey } = {}): MenuLine[] => {
    if (!shown) return []
    const key = more.key ?? (name === escape ? 'Esc' : undefined)
    return [{ entry: name, ...(more.off ? { off: true } : {}), ...(key ? { key } : {}) }]
  }
  const file: MenuLine[] = facts.file ? ['separator', 'file'] : []
  const onSheet = target !== 'background'
  if (target === 'passage') return tidy([{ heading: 'passage' }, ...entry('copy'), ...entry('annotate', facts.annotate), ...entry('ask', facts.ask), ...file])
  if (state.layers.includes('draft')) return tidy([{ heading: 'draft' }, ...entry('discardDraft'), ...file])
  if (state.wait === 'chain') {
    return tidy([
      { heading: 'measure' },
      ...entry('finish', true, { off: !facts.finish, key: '↵' }),
      ...entry('closeArea', true, { off: !facts.close }),
      'separator',
      ...entry('undoPoint', true, { key: '⌫' }),
      ...entry('discardMeasure'),
    ])
  }
  if (measuring(state) && state.layers.includes('placed')) {
    return tidy([{ heading: 'measure' }, ...entry('asNote', facts.asNote), ...entry('discardMeasure'), 'separator', ...entry('checkScale', facts.checkScale), ...entry('stopMeasuring'), ...file])
  }
  if (measuring(state)) {
    return tidy([
      { heading: 'measure' },
      ...entry('measureFrom', onSheet && facts.measure),
      ...entry('takeRoom', onSheet && facts.takeRoom && state.tool !== 'room'),
      'separator',
      ...entry('checkScale', facts.checkScale),
      ...entry('stopMeasuring'),
      ...file,
    ])
  }
  if (state.tool !== null) {
    return tidy([{ heading: state.tool === 'ask' ? 'ask' : 'annotate' }, ...entry('annotateHere', onSheet && state.tool === 'point' && facts.annotate), 'separator', ...entry('cancel'), ...file])
  }
  if (target === 'background') return tidy([...entry('fit'), ...file])
  if (target === 'frame') return tidy([{ heading: 'frame' }, ...entry('ask', facts.ask), ...entry('annotate', facts.annotate), ...file])
  if (target === 'mark') {
    return tidy([
      { heading: 'mark' },
      ...entry('open'),
      ...entry('nextStep', facts.step),
      'separator',
      ...entry('assignee', facts.editable),
      ...entry('due', facts.editable),
      ...entry('visibleTo', facts.editable && facts.guests),
      'separator',
      ...entry('delegate', facts.editable && facts.delegate),
      ...entry('delete', facts.deletable),
      ...file,
    ])
  }
  return tidy([
    { heading: 'place' },
    ...entry('annotateHere', facts.annotate),
    ...entry('measureFrom', facts.measure),
    ...entry('ask', facts.ask),
    ...entry('keepRoom', facts.keepRoom),
    'separator',
    ...entry('countAlike', facts.countAlike),
    'separator',
    ...entry('copySpot', facts.copySpot),
    ...file,
  ])
}
