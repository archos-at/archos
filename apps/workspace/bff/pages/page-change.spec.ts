import { describe, expect, it } from 'vitest'
import { changedBehindMask, changedText, refusalWords, type ChangeRefusal } from './page-change'
import { MAX_PAGE_CHARACTERS, editPageRequestSchema, type EditPageRequest } from './page-wire'

const PAGE = '# Dach\n\nU-Wert 0,20 am Dach\n\n- [ ] Statiker\n'

const changed = (text: string, request: EditPageRequest): string => {
  const outcome = changedText(text, request)
  if (!outcome.ok) throw new Error(outcome.refusal.reason)
  return outcome.text
}
const refusal = (text: string, request: EditPageRequest): ChangeRefusal => {
  const outcome = changedText(text, request)
  if (outcome.ok) throw new Error(`was changed to ${outcome.text}`)
  return outcome.refusal
}
const said = (text: string, request: EditPageRequest): string => refusalWords(refusal(text, request))

describe('a change of a page', () => {
  it('takes the edits in order, then the new blocks, each on the text the one before left', () => {
    const request = {
      edits: [
        { oldText: '0,20', newText: '0,18' },
        { oldText: '0,18', newText: '0,15' },
      ],
      insert: [
        { markdown: '## Wand', position: 'end' as const },
        { markdown: 'U-Wert 0,20', after: '## Wand' },
      ],
    }
    expect(changed(PAGE, request)).toBe('# Dach\n\nU-Wert 0,15 am Dach\n\n- [ ] Statiker\n\n## Wand\n\nU-Wert 0,20\n')
  })

  it('writes the whole text anew', () => {
    expect(changed(PAGE, { wholeText: '\n# Neu\n\n\n' })).toBe('# Neu\n')
  })

  it('leaves the line ends of the page as they are', () => {
    expect(changed('# Dach\r\n\r\nText\r\n', { edits: [{ oldText: '# Dach\n\nText', newText: '# Dach\n\nMehr' }], insert: [{ markdown: 'Neu', position: 'end' }] })).toBe(
      '# Dach\r\n\r\nMehr\r\n\r\nNeu\r\n',
    )
  })
})

describe('a change that does not fit', () => {
  it('names the field and the line that comes closest', () => {
    expect(said(PAGE, { edits: [{ oldText: 'U-Wert 0,2 am Dach', newText: 'x' }] })).toBe(
      '`edits[0].oldText` is not in the text as sent, so nothing was changed. The nearest line is: U-Wert 0,20 am Dach\nCopy it from there word for word.',
    )
    expect(said(PAGE, { insert: [{ markdown: 'x', after: 'Statiker' }] })).toBe(
      '`insert[0].after` is not in the text as sent, so nothing was changed. The nearest line is: - [ ] Statiker\nCopy it from there word for word, from its start.',
    )
  })

  it('sends back to the page where nothing comes close', () => {
    expect(said(PAGE, { edits: [{ oldText: 'Brandabschnitte', newText: 'x' }] })).toContain('Read the page again and copy it word for word')
  })

  it('looks at the text the edits before it left', () => {
    const words = said(PAGE, { edits: [{ oldText: '0,20', newText: '0,18' }, { oldText: 'U-Wert 0,20', newText: 'x' }] })
    expect(words).toContain('`edits[1].oldText`')
    expect(words).toContain('nearest line is: U-Wert 0,18 am Dach')
  })

  it('says how often the text is there and how to say which', () => {
    expect(said('EI 60 oder EI 60', { edits: [{ oldText: 'EI 60', newText: 'EI 90' }] })).toBe(
      '`edits[0].oldText` is in the page 2 times, so nothing was changed. Take in more of the text around it, or send `replaceAll: true` to change all 2.',
    )
    expect(said('## Wand\n\na\n\n## Wand\n', { insert: [{ markdown: 'x', before: '## Wand' }] })).toBe(
      '2 lines of the page start with `insert[0].before`, so nothing was changed. Send more of the line, or a line near it that is there once.',
    )
  })

  it('says that a change meets masked words, never what they are', () => {
    const stored = 'Konto AT61 1904 bei der Bank'
    const behindMask = (request: EditPageRequest): string => {
      const outcome = changedBehindMask(stored, request)
      return outcome.ok ? outcome.text : refusalWords(outcome.refusal)
    }
    expect(behindMask({ edits: [{ oldText: 'Konto [IBAN]', newText: 'x' }] })).toBe(
      '`edits[0].oldText` meets words that are masked for you, so nothing was changed. Leave them out and name only what is around them.',
    )
    expect(behindMask({ wholeText: 'Neu' })).toContain('`wholeText` would lose them')
    expect(behindMask({ edits: [{ oldText: 'der Bank', newText: 'der Hausbank' }] })).toBe('Konto AT61 1904 bei der Hausbank')
  })

  it('names a block that is not whole, a page that lets nothing follow, and one that would grow too long', () => {
    expect(said(PAGE, { insert: [{ markdown: ':::callout\nText', position: 'end' }] })).toContain('`insert[0].markdown` opens a ``` or ::: block without closing it')
    expect(said('```\nx\n', { insert: [{ markdown: 'Text', position: 'end' }] })).toContain('Close it with `edits` first')
    expect(said('a\n', { insert: [{ markdown: 'b'.repeat(MAX_PAGE_CHARACTERS), position: 'end' }] })).toContain(`over the ${MAX_PAGE_CHARACTERS} a page holds`)
  })

  it('says so when the page reads that way already', () => {
    expect(refusal(PAGE, { edits: [{ oldText: '0,20', newText: '0,20' }] })).toEqual({ reason: 'nothing_changed' })
    expect(refusal(PAGE, { wholeText: PAGE })).toEqual({ reason: 'nothing_changed' })
  })
})

describe('what a change may be sent as', () => {
  const refusedFor = (request: unknown): string[] => {
    const parsed = editPageRequestSchema.safeParse(request)
    return parsed.success ? [] : parsed.error.issues.map(({ message }) => message)
  }

  it('is edits, new blocks or both, or the whole text alone', () => {
    const edits = [{ oldText: 'a', newText: 'b' }]
    const insert = [{ markdown: 'c', position: 'end' }]
    expect(refusedFor({ edits, insert })).toEqual([])
    expect(refusedFor({ wholeText: 'a' })).toEqual([])
    expect(refusedFor({})).toEqual(['Send `edits`, `insert` or `wholeText`.'])
    expect(refusedFor({ wholeText: 'a', insert })).toEqual(['`wholeText` replaces everything, so it goes without `edits` and `insert`.'])
  })

  it('names one place for new blocks', () => {
    const oneOf = ['Say where with exactly one of `position`, `before` or `after`.']
    expect(refusedFor({ insert: [{ markdown: 'a' }] })).toEqual(oneOf)
    expect(refusedFor({ insert: [{ markdown: 'a', position: 'end', after: 'b' }] })).toEqual(oneOf)
    expect(refusedFor({ insert: [{ markdown: 'a', before: 'b' }] })).toEqual([])
  })
})
