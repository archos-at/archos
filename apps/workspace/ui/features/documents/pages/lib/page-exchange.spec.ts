import { describe, expect, it } from 'vitest'
import { Dice, Writer, editedBy, pageOf, settledPage, wordsOnPage, writtenOf } from './merge/random-pages.fixtures'
import { PageRequestError } from './page-client'
import { mergedMarkdown } from './page-merge'
import { PageSaver } from './page-saver'

function serverWith(markdown: string) {
  const held = { markdown, contentHash: 'h0', saves: 0 }
  return {
    held,
    load: async () => ({ markdown: held.markdown, contentHash: held.contentHash }),
    save: async (sent: string, ifMatch: string) => {
      await Promise.resolve()
      if (ifMatch !== held.contentHash) throw new PageRequestError(409, 'CONFLICT', 'changed', { reason: 'page_changed', markdown: held.markdown, contentHash: held.contentHash, standing: 'typing' })
      held.saves += 1
      Object.assign(held, { markdown: sent, contentHash: `h${held.saves}` })
      return { id: 'page-1', contentHash: held.contentHash, standing: 'typing' as const, held: [], draftVersionId: null, editedAt: null, editedBy: null }
    },
  }
}

function browserOn({ held, save, load }: ReturnType<typeof serverWith>) {
  const shown = { text: held.markdown }
  const mergeIn = (base: string, theirs: string): void => void (shown.text = mergedMarkdown(base, shown.text, theirs))
  return { shown, saver: new PageSaver({ markdown: held.markdown, contentHash: held.contentHash }, { read: () => shown.text, mergeIn }, { save, load }) }
}

describe('two browsers on one page', () => {
  it.each(Array.from({ length: 5 }, (_, index) => index))('end with the same text after any number of saves, say nothing twice and then rest (%i)', async (first) => {
    for (let seed = 7_000 + first * 20; seed < 7_020 + first * 20; seed += 1) {
      const dice = new Dice(seed)
      const server = serverWith(writtenOf(settledPage(new Writer('x', dice).page())))
      const browsers = [browserOn(server), browserOn(server)]
      for (const writers of ['ab', 'cd', 'ef']) {
        browsers.forEach(({ shown }, at) => (shown.text = writtenOf(editedBy(writers[at] as string, pageOf(shown.text), dice, 1 + dice.upTo(2)).page)))
        await Promise.all(browsers.map(({ saver }) => saver.flush()))
      }
      for (const { saver } of browsers) await saver.refresh()
      const { saves } = server.held
      for (const { saver } of [...browsers, ...browsers]) {
        await saver.refresh()
        await saver.flush()
      }
      const [one, other] = browsers.map(({ shown }) => shown.text)
      expect(one, `seed ${seed}`).toBe(other)
      expect(server.held.markdown, `seed ${seed}`).toBe(one)
      expect(server.held.saves, `seed ${seed}: goes on saving`).toBe(saves)
      const words = wordsOnPage(pageOf(server.held.markdown))
      expect(words.filter((word, at) => words.indexOf(word) !== at), `seed ${seed}: said twice`).toEqual([])
    }
  })
})
