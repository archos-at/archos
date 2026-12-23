import { describe, expect, it } from 'vitest'
import { findPassage, quoteOf } from './find-passage'
import { wordsOfMarkdown } from './document-words'
import { movedPassage } from './moved-passage'
import { MAX_PASSAGE_CHARS, PASSAGE_CONTEXT_CHARS, type Passage } from './passage-wire'

function quoted(markdown: string, exact: string, nth = 0): Passage {
  const text = wordsOfMarkdown(markdown)
  let start = text.indexOf(exact)
  for (let seen = 0; seen < nth; seen += 1) start = text.indexOf(exact, start + 1)
  if (start < 0) throw new Error(`"${exact}" does not stand in the text`)
  return quoteOf(text, { start, end: start + exact.length })
}

function following(before: string, exact: string, after: string, nth = 0): Passage | null {
  return movedPassage(wordsOfMarkdown(before), wordsOfMarkdown(after), quoted(before, exact, nth))
}

const PAGE = '# Fluchtwege\n\nDie Fluchtweglänge darf 40 m nicht überschreiten. Die Tür schlägt nach außen auf.\n\nDas Stiegenhaus ist brandbeständig.\n'

describe('a mark whose words are reworded', () => {
  it('takes the changed word with it', () => {
    const moved = following(PAGE, 'Die Fluchtweglänge darf 40 m nicht überschreiten.', PAGE.replace('40 m', '35 m'))

    expect(moved?.exact).toBe('Die Fluchtweglänge darf 35 m nicht überschreiten.')
    expect(moved?.prefix).toBe('Fluchtwege\n')
    expect(moved?.suffix.startsWith(' Die Tür schlägt')).toBe(true)
  })

  it('follows a changed first or last word', () => {
    expect(following(PAGE, 'Fluchtweglänge darf 40', PAGE.replace('Die Fluchtweglänge', 'Die Weglänge'))?.exact).toBe('Weglänge darf 40')
    expect(following(PAGE, 'nach außen auf', PAGE.replace('außen auf', 'außen'))?.exact).toBe('nach außen')
  })

  it('follows words that are all replaced by what stands in their place', () => {
    expect(following(PAGE, 'Das Stiegenhaus ist brandbeständig.', PAGE.replace('Das Stiegenhaus ist brandbeständig.', 'Alle Treppen sind feuerfest.'))?.exact).toBe(
      'Alle Treppen sind feuerfest.'
    )
  })

  it('does not swallow the paragraph written below it in the same save', () => {
    const after = PAGE.replace('ist brandbeständig.', 'ist feuerfest.\n\nEin ganz neuer Absatz.')

    expect(following(PAGE, 'Das Stiegenhaus ist brandbeständig', after)?.exact).toBe('Das Stiegenhaus ist feuerfest')
  })

  it('keeps a quote within the length a mark may have', () => {
    const after = PAGE.replace('nach außen', `nach ${'überaus '.repeat(MAX_PASSAGE_CHARS / 8 + 10)}außen`)
    const moved = following(PAGE, 'Die Tür schlägt nach außen auf', after)

    expect(moved?.exact.length).toBeLessThanOrEqual(MAX_PASSAGE_CHARS)
    expect(moved?.exact.startsWith('Die Tür schlägt nach überaus')).toBe(true)
  })
})

describe('a mark whose words still stand', () => {
  const sentence = 'Die Tür schlägt nach außen auf.'

  it('keeps its quote and learns the words now around it', () => {
    const moved = following(PAGE, sentence, PAGE.replace(' Die Tür', ' Achtung: Die Tür').replace('außen auf.', 'außen auf. Immer.'))

    expect(moved).toEqual({
      exact: sentence,
      prefix: expect.stringMatching(/ Achtung: $/),
      suffix: expect.stringMatching(/^ Immer\.\n/),
    })
    expect(moved?.prefix.length).toBe(PASSAGE_CONTEXT_CHARS)
  })

  it('goes with a sentence moved to another block', () => {
    const after = '# Fluchtwege\n\nDie Fluchtweglänge darf 40 m nicht überschreiten.\n\nDas Stiegenhaus ist brandbeständig. Die Tür schlägt nach außen auf.\n'

    expect(following(PAGE, sentence, after)).toEqual({ exact: sentence, prefix: expect.stringMatching(/brandbeständig\. $/), suffix: '' })
  })

  it('goes with a sentence moved past longer text, not to what is written in its old place', () => {
    const marked = 'Das Stiegenhaus ist brandbeständig.'
    const after = `${marked}\n\n${PAGE.replace(marked, 'Der Keller hat zwei Ausgänge.')}`

    expect(following(PAGE, marked, after)).toEqual({ exact: marked, prefix: '', suffix: expect.stringMatching(/^\nFluchtwege/) })
  })

  it('goes on over a sentence split into two paragraphs', () => {
    const moved = following(PAGE, sentence, PAGE.replace('Die Tür schlägt nach', 'Die Tür schlägt\n\nnach'))

    expect(moved?.exact).toBe(sentence)
    expect(findPassage(wordsOfMarkdown(PAGE.replace('Die Tür schlägt nach', 'Die Tür schlägt\n\nnach')), moved as Passage)).not.toBeNull()
  })

  it('is not moved by formatting, links, columns or a table put around the words', () => {
    const formatted = [
      PAGE.replace('Die Tür schlägt', 'Die **Tür** _schlägt_'),
      PAGE.replace('Die Tür', 'Die [Tür](/app/documents?doc=11111111-0000-4000-8000-000000000001)'),
      `::::columns\n:::column\n${PAGE}\n:::\n:::column\nRechts\n:::\n::::\n`,
      `:::callout{tone="warning"}\n${PAGE}\n:::\n`,
    ]
    for (const after of formatted) expect(following(PAGE, sentence, after)?.exact).toBe(sentence)
    expect(following(PAGE, 'Das Stiegenhaus', `| Bauteil | Klasse |\n| --- | --- |\n| Das Stiegenhaus | REI 90 |\n`)?.exact).toBe('Das Stiegenhaus')
  })

  it('stays on its own place when a sentence that begins alike is written before it', () => {
    const before = 'Die Wand ist tragend.'
    const after = 'Die Decke ist neu. Die Wand ist tragend.'

    expect(following(before, before, after)).toEqual({ exact: before, prefix: 'Die Decke ist neu. ', suffix: '' })
    expect(following(before, before, 'Die Decke ist neu. Die Wand ist nicht tragend.')?.exact).toBe('Die Wand ist nicht tragend.')
  })
})

describe('a phrase that stands twice', () => {
  const twice = 'Die Tür ist breit genug.\n\nDas Fenster ist schmal.\n\nDie Tür ist breit genug.'

  it('is followed where it was marked, not to the other place', () => {
    const second = following(twice, 'Die Tür ist breit genug.', `${twice.slice(0, twice.lastIndexOf('breit'))}zu schmal.`, 1)
    const first = following(twice, 'Die Tür ist breit genug.', twice.replace('breit', 'nicht breit'))

    expect(second).toMatchObject({ exact: 'Die Tür ist zu schmal.', suffix: '' })
    expect(first).toMatchObject({ exact: 'Die Tür ist nicht breit genug.', prefix: '' })
  })
})

describe('a page rewritten from top to bottom', () => {
  const long = (word: string) => Array.from({ length: 800 }, (_, at) => `${word}${at}`).join(' ')
  const before = `${long('alt')}\n\nDie Tür schlägt nach außen auf.\n\n${long('früher')}`

  it('keeps the marks whose words still stand and leaves the others as they were', () => {
    const after = `${long('neu')}\n\nDie Tür schlägt nach außen auf.\n\n${long('jetzt')}`

    expect(following(before, 'Die Tür schlägt', after)).toMatchObject({ exact: 'Die Tür schlägt', suffix: expect.stringMatching(/^ nach außen auf\./) })
    expect(following(before, 'alt700 alt701', after)).toBeNull()
  })
})

describe('a mark whose words are gone', () => {
  it('is left as it was when all of them are deleted', () => {
    expect(following(PAGE, 'Die Tür schlägt nach außen auf.', PAGE.replace(' Die Tür schlägt nach außen auf.', ''))).toBeNull()
    expect(following(PAGE, 'Das Stiegenhaus ist brandbeständig.', PAGE.replace('\n\nDas Stiegenhaus ist brandbeständig.', ''))).toBeNull()
  })

  it('does not cling to a word the next sentence begins with as well', () => {
    expect(following('Die Tür ist breit. Die Wand ist tragend.', 'Die Tür ist breit.', 'Die Wand ist tragend.')).toBeNull()
  })

  it('is found again once its words are back', () => {
    const passage = quoted(PAGE, 'Die Tür schlägt nach außen auf.')
    const without = wordsOfMarkdown(PAGE.replace('Die Tür schlägt nach außen auf.', ''))

    expect(movedPassage(without, wordsOfMarkdown(PAGE), passage)).toEqual(passage)
  })
})
