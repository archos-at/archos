import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { ACTION_VERBS, type ActionVerb, type StoredAction } from '@/lib/conversations/message-provenance'
import { failedWords, joinedSteps } from './failed-steps'

const LANGUAGES = ['en', 'de'] as const

const failed = (verb: ActionVerb, target?: string, query?: string): StoredAction => ({
  verb,
  status: 'error',
  ...(target ? { target } : {}),
  ...(query ? { query } : {}),
})

const MODEL_READ = failed('workspace', 'cad-read', 'Door')

describe('the words for failed steps', () => {
  it('name every kind of step there is, in every language, with its count', () => {
    for (const language of LANGUAGES) {
      const t = translatorFor(chatCopy, language)
      for (const step of [...ACTION_VERBS.map((verb) => failed(verb)), MODEL_READ]) {
        const said = failedWords(t, [step, step]).full
        expect(said, `${language} ${step.verb}`).toMatch(/^2\u00A0\S/)
        expect(said, `${language} ${step.verb}`).not.toContain('thinking.')
      }
    }
  })

  it('say how many failed in all and of which kind, the most first', () => {
    const steps = joinedSteps([[failed('search'), failed('model'), failed('model')], [failed('model'), failed('law')]])
    expect(failedWords(translatorFor(chatCopy, 'de'), steps)).toEqual({
      full: '5\u00A0Schritte fehlgeschlagen: 3\u00A0Modellabfragen, 1\u00A0Suche, 1\u00A0Rechtsabfrage',
      short: '5\u00A0Schritte fehlgeschlagen',
    })
    expect(failedWords(translatorFor(chatCopy, 'en'), [failed('search'), failed('search')]).short).toBe('2\u00A0searches failed')
  })

  it('name one failed step by what it did, as its row in the list does', () => {
    expect(failedWords(translatorFor(chatCopy, 'de'), [MODEL_READ])).toEqual({
      full: 'Liest in Archicad: Türen · fehlgeschlagen',
      short: '1\u00A0Abfrage in Archicad fehlgeschlagen',
    })
    expect(failedWords(translatorFor(chatCopy, 'en'), [failed('workspace', 'task-list')]).short).toBe('1\u00A0work step failed')
  })
})
