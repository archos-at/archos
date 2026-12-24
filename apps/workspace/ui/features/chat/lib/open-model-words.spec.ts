import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { ChatMessage } from '../types'
import { answerHasModelElements, openModelWords } from './open-model-words'
import { openPoints } from './derivation-basis'
import { recoveredFailures, workRounds } from './work-list'
import { settledHead, workParts } from './work-sentence'

const t = translatorFor(chatCopy, 'de')
const en = translatorFor(chatCopy, 'en')
const call = (over: Partial<StoredAction>): StoredAction => ({ verb: 'workspace', status: 'ok', target: 'cad-read', ...over })
const step = (id: string, action: StoredAction): StoredThinkingStep => ({
  id,
  userMessageId: 'q',
  timestamp: '2026-12-22T09:12:04+01:00',
  kind: 'action',
  isComplete: true,
  action,
})

describe('a step in the open model', () => {
  it('names what it reads', () => {
    expect(openModelWords(t, call({ query: 'Wall, Door' }), 'doing')).toBe('Liest in Archicad: Wände, Türen')
    expect(openModelWords(t, call({ query: 'selected' }), 'doing')).toBe('Liest Ihre Auswahl in Archicad')
    expect(openModelWords(t, call({ title: 'Brandschutz' }), 'doing')).toBe('Sucht im Modell die Eigenschaft „Brandschutz“')
    expect(openModelWords(t, call({ query: 'commands' }), 'doing')).toBe('Sucht den Befehl in Archicad')
    expect(openModelWords(t, call({ query: 'SomethingNew' }), 'doing')).toBeNull()
    expect(openModelWords(t, call({ target: 'project-list', query: 'Wall' }), 'doing')).toBeNull()
  })

  it('says how many elements it painted', () => {
    const shown = workParts(t, call({ target: 'cad-show', counts: { items: 57 } }))
    expect(shown.result.replace('\u00A0', ' ')).toBe('57 Elemente')
    expect(settledHead(t, call({ target: 'cad-show', query: 'clear' }))).toBe('Hervorhebung in Archicad aufgehoben')
  })

  it('does not call it a success when it painted nothing', () => {
    const nothing = call({ target: 'cad-show', counts: { items: 0 } })
    expect(workParts(t, nothing)).toMatchObject({ tone: 'empty', object: 'Nichts in Archicad hervorgehoben', result: 'kein passendes Element' })
    expect(settledHead(t, nothing)).toBe('Nichts in Archicad hervorgehoben')
    expect(workRounds([step('a', nothing)]).flatMap(({ rows }) => rows).map(({ action }) => action.status)).toEqual(['empty'])
  })

  it('says why Archicad did not answer, and what to do', () => {
    expect(workParts(t, call({ status: 'error', failure: 'not_answering' }))).toMatchObject({
      result: 'ohne Rückmeldung',
      note: expect.stringContaining('Dialog'),
    })
    expect(workParts(t, call({ status: 'error', failure: 'not_open' }))).toMatchObject({
      result: 'Modell nicht offen',
      note: expect.stringContaining('Öffnen Sie das Modell'),
    })
  })

  it('names the model of another project, or of none, that was open instead, never “model not open”', () => {
    const otherProject = call({ status: 'error', failure: 'other_model', openModel: { name: 'Bestand', link: 'other_project' } })
    const noProject = call({ status: 'error', failure: 'other_model', openModel: { name: 'Skizze', link: 'no_project' } })

    expect(workParts(t, otherProject)).toMatchObject({
      result: '„Bestand“ gehört zu einem anderen Projekt',
      tone: 'error',
      note: 'Öffnen Sie das Modell dieses Projekts in Archicad und fragen Sie noch einmal.',
    })
    expect(workParts(t, noProject)).toMatchObject({ result: '„Skizze“ ist mit keinem Projekt verknüpft', note: expect.stringContaining('Verknüpfen Sie es') })
    expect(workParts(en, otherProject)).toMatchObject({ result: '“Bestand” belongs to another project', note: 'Open this project’s model in Archicad, then ask again.' })
    expect(workParts(en, noProject).result).toBe('“Skizze” is linked to no project')
    expect(workParts(t, call({ status: 'error', failure: 'other_model' })).result).toBe('anderes Modell offen')
    for (const action of [otherProject, noProject]) expect(workParts(t, action).result).not.toBe('Modell nicht offen')
  })

  it('says in the turn’s open points which model was open and where it belongs', () => {
    const rounds = (action: StoredAction) => workRounds([step('a', action)])
    const otherProject = call({ status: 'error', failure: 'other_model', openModel: { name: 'Bestand', link: 'other_project' } })
    const noProject = call({ status: 'error', failure: 'other_model', openModel: { name: 'Skizze', link: 'no_project' } })

    expect(openPoints(t, rounds(otherProject))).toEqual([
      'In Archicad war „Bestand“ offen, ein Modell eines anderen Projekts. Öffnen Sie das Modell dieses Projekts und fragen Sie noch einmal.',
    ])
    expect(openPoints(en, rounds(noProject))).toEqual([
      '“Skizze” was open in Archicad, a model linked to no project. Link it to this project if it belongs here, or open this project’s model, then ask again.',
    ])
  })

  it('counts a silence as made good once Archicad answers the same kind of question', () => {
    const away = step('a', call({ status: 'error', failure: 'not_answering', query: 'Wall' }))
    const wrong = step('b', call({ status: 'error', query: 'Slab' }))
    const later = step('c', call({ query: 'Door' }))
    expect([...recoveredFailures([away, wrong, later])]).toEqual(['a'])
  })
})

describe('an answer with elements of the model to show', () => {
  const message = (over: Partial<ChatMessage>): ChatMessage => ({ id: 'q', role: 'user', content: '', timestamp: new Date(0), messageType: 'user', ...over })
  const turn = (action: StoredAction) => [message({ thinkingSteps: [step('s', action)] }), message({ id: 'a', role: 'assistant', messageType: 'agent_response' })]

  it('is found through its question, and only when the call worked', () => {
    expect(answerHasModelElements(turn(call({ target: 'cad-show' })), 'a')).toBe(true)
    expect(answerHasModelElements(turn(call({ target: 'cad-show', query: 'clear' })), 'a')).toBe(false)
    expect(answerHasModelElements(turn(call({ target: 'cad-show', counts: { items: 0 } })), 'a')).toBe(false)
    expect(answerHasModelElements(turn(call({ target: 'cad-show', status: 'error' })), 'a')).toBe(false)
    expect(answerHasModelElements([...turn(call({ target: 'cad-show' })), message({ id: 'q2' }), message({ id: 'a2', role: 'assistant', messageType: 'agent_response' })], 'a2')).toBe(false)
  })

  it('is also one that read elements it measured or named, and not one that read only the person’s selection', () => {
    expect(answerHasModelElements(turn(call({ query: 'Zone' })), 'a')).toBe(true)
    expect(answerHasModelElements(turn(call({ query: 'selected' })), 'a')).toBe(false)
    expect(answerHasModelElements(turn(call({ query: 'commands' })), 'a')).toBe(false)
    expect(answerHasModelElements(turn(call({ query: 'Zone', status: 'error' })), 'a')).toBe(false)
  })
})
