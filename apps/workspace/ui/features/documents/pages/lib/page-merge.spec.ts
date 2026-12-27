import { describe, expect, it } from 'vitest'
import { mergedPage } from './merge/blocks'
import { Dice, EDITS_IN_PLACE, EVERY_EDIT, Writer, editedBy, pageOf, settledPage, wordsOnPage, writtenOf } from './merge/random-pages.fixtures'
import { mergedMarkdown, withUnsent } from './page-merge'

const merged = (base: string, mine: string, theirs: string): string => {
  const ours = mergedMarkdown(`${base}\n`, `${mine}\n`, `${theirs}\n`)
  expect(mergedMarkdown(`${base}\n`, `${theirs}\n`, `${mine}\n`), 'both sides settle on one text').toBe(ours)
  return ours.trimEnd()
}

describe('two people on one page', () => {
  it.each([
    ['nothing changed', 'a\n\nb', 'a\n\nb', 'a\n\nb', 'a\n\nb'],
    ['each changed another line', 'Dach\n\nKran', 'Dach neu\n\nKran', 'Dach\n\nKran alt', 'Dach neu\n\nKran alt'],
    ['each wrote in the same line', 'Der Rohbau beginnt im Mai.', 'Der Rohbau beginnt früh im Mai.', 'Der ganze Rohbau beginnt im Mai.', 'Der ganze Rohbau beginnt früh im Mai.'],
    ['each wrote on at the end of the same line', 'Dach', 'Dach Anna eins', 'Dach Ben zwei', 'Dach Anna eins Ben zwei'],
    ['both put another word for the same one', 'Das alte Dach.', 'Das neue Dach.', 'Das rote Dach.', 'Das neue rote Dach.'],
    ['both put the same words', 'Das alte Dach.', 'Das neue Dach.', 'Das neue Dach.', 'Das neue Dach.'],
    ['one took out the line the other changed: the words written stay', 'a\n\nDach\n\nc', 'a\n\nDach neu\n\nc', 'a\n\nc', 'a\n\nDach neu\n\nc'],
    ['both began the empty page', '', 'Anna', 'Ben', 'Anna\n\nBen'],
    ['each added an item', '- eins\n- zwei', '- eins\n- Anna\n- zwei', '- eins\n- zwei\n- Ben', '- eins\n- Anna\n- zwei\n- Ben'],
    ['each changed another item', '- [ ] Statik\n- [ ] Lift', '- [ ] Statik prüfen\n- [ ] Lift', '- [ ] Statik\n- [x] Lift', '- [ ] Statik prüfen\n- [x] Lift'],
    ['one ticks what the other writes on', '- [ ] Statik', '- [x] Statik', '- [ ] Statik prüfen', '- [x] Statik prüfen'],
    ['one draws an item in, the other writes in it', '- eins\n- zwei', '- eins\n  - zwei', '- eins\n- zwei neu', '- eins\n  - zwei neu'],
    ['each fills another cell', '| A | B |\n| - | - |\n| eins | zwei |', '| A | B |\n| - | - |\n| eins neu | zwei |', '| A | B |\n| - | - |\n| eins | zwei alt |', '| A | B |\n| - | - |\n| eins neu | zwei alt |'],
    ['one adds a row, the other a column', '| A | B |\n| - | - |\n| eins | zwei |', '| A | B |\n| - | - |\n| eins | zwei |\n| drei | vier |', '| A | B | C |\n| - | - | - |\n| eins | zwei | neu |', '| A | B | C |\n| - | - | - |\n| eins | zwei | neu |\n| drei | vier | |'],
    ['one changes the tone, the other the words', ':::callout{tone="note"}\nFrist\n:::', ':::callout{tone="warning"}\nFrist\n:::', ':::callout{tone="note"}\nFrist im Mai\n:::', ':::callout{tone="warning"}\nFrist im Mai\n:::'],
    ['one writes in a callout the other takes away', ':::callout{tone="note"}\nFrist\n:::', 'Frist', ':::callout{tone="note"}\nFrist im Mai\n:::', 'Frist im Mai'],
    ['one makes bold what the other writes on', 'Das alte Dach', 'Das **alte** Dach', 'Das alte Dach neu', 'Das **alte** Dach neu'],
    ['one starts a new line where the other writes on', 'Oben steht das. Unten jenes.', 'Oben steht das.\n\nUnten jenes.', 'Oben steht das. Unten jenes. Dazu dies.', 'Oben steht das.\n\nUnten jenes. Dazu dies.'],
    ['one joins two lines, the other writes in the second', 'Oben steht das.\n\nUnten jenes.', 'Oben steht das. Unten jenes.', 'Oben steht das.\n\nUnten steht jenes.', 'Oben steht das. Unten steht jenes.'],
    ['both cut the same item, each at another word', '- eins zwei drei vier fünf\n- sechs', '- eins\n- zwei drei vier fünf\n- sechs', '- eins zwei\n- drei vier fünf\n- sechs', '- eins\n- zwei\n- drei vier fünf\n- sechs'],
    ['one cuts an item with others below it, the other writes in those', '- eins zwei drei vier\n  - unten', '- eins\n- zwei drei vier\n  - unten', '- eins zwei drei vier\n  - unten neu', '- eins\n- zwei drei vier\n  - unten neu'],
    ['one drags the line the other writes in', 'Dach und Wand\n\nKran\n\nLift', 'Kran\n\nLift\n\nDach und Wand', 'Dach und Wand neu\n\nKran\n\nLift', 'Kran\n\nLift\n\nDach und Wand neu'],
  ])('%s', (_, base, mine, theirs, expected) => {
    expect(merged(base, mine, theirs)).toBe(expected)
  })
})

const seedsFrom = (first: number): number[] => Array.from({ length: 100 }, (_, index) => first * 100 + index)

function twoAtOnce(seed: number, edits: readonly string[]) {
  const dice = new Dice(seed)
  const base = settledPage(new Writer('x', dice).page())
  const [one, other] = [editedBy('a', base, dice, 1 + dice.upTo(4), edits), editedBy('b', base, dice, 1 + dice.upTo(4), edits)]
  const page = mergedPage(base, one.page, other.page)
  const told = [
    `seed ${seed}: one ${one.did.join(', ')}; the other ${other.did.join(', ')}`,
    ...[base, one.page, other.page, page].map((shown, at) => `--- ${['before', 'one', 'other', 'merged'][at]}\n${writtenOf(shown)}`),
  ].join('\n')
  return { base, one: one.page, other: other.page, page, told }
}

describe('any two changes to any page', () => {
  it.each(Array.from({ length: 12 }, (_, index) => index))('keep every word, say none twice and end in the same page on both sides (%i)', (first) => {
    for (const seed of seedsFrom(first)) {
      const { base, one, other, page, told } = twoAtOnce(seed, EVERY_EDIT)
      page.check()
      expect(mergedPage(base, other, one).eq(page), `not the same on both sides, ${told}`).toBe(true)
      const [before, ones, others, after] = [base, one, other, page].map(wordsOnPage) as [string[], string[], string[], string[]]
      expect(after.filter((word, at) => after.indexOf(word) !== at), `said twice, ${told}`).toEqual([])
      const wanted = [...new Set([...before, ...ones, ...others])].filter((word) => !before.includes(word) || (ones.includes(word) && others.includes(word)))
      expect(wanted.filter((word) => !after.includes(word)), `lost, ${told}`).toEqual([])
      expect(writtenOf(pageOf(writtenOf(page))), `read otherwise than written, ${told}`).toBe(writtenOf(page))
    }
  })

  it.each(Array.from({ length: 6 }, (_, index) => 500 + index))('leave the words in the order each side wrote them (%i)', (first) => {
    for (const seed of seedsFrom(first)) {
      const { one, other, page, told } = twoAtOnce(seed, EDITS_IN_PLACE)
      const after = wordsOnPage(page)
      for (const side of [one, other]) {
        const words = wordsOnPage(side)
        expect(after.filter((word) => words.includes(word)), told).toEqual(words.filter((word) => after.includes(word)))
      }
    }
  })
})

describe('what was not sent yet when the page was closed', () => {
  const base = { markdown: 'Dach\n', contentHash: 'h0' }

  it('comes on top of what others wrote since', () => {
    expect(withUnsent({ base, markdown: 'Dach neu\n', sent: null }, 'Dach\n\nKran\n')).toBe('Dach neu\n\nKran\n')
  })

  it('is not said twice when an earlier part of it had arrived without an answer', () => {
    expect(withUnsent({ base, markdown: 'Dach\n\nDer Rohbau beginnt\n', sent: 'Dach\n\nDer Roh\n' }, 'Dach\n\nDer Roh\n\nKran\n')).toBe('Dach\n\nDer Rohbau beginnt\n\nKran\n')
  })
})
