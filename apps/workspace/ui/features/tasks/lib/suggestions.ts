type LineTone = 'open' | 'late' | 'done' | 'calm'

export interface Suggestion {
  key: 'planCompare' | 'openPoints' | 'siteMeeting'
  /** Set up from the built-in template of the same name. */
  template: boolean
  lines: readonly [LineTone, LineTone, LineTone]
}

export const SUGGESTIONS: readonly Suggestion[] = [
  { key: 'planCompare', template: true, lines: ['open', 'open', 'calm'] },
  { key: 'openPoints', template: false, lines: ['late', 'open', 'calm'] },
  { key: 'siteMeeting', template: false, lines: ['open', 'calm', 'done'] },
]
