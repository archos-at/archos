// @disk-inputs: ../../contracts/wire/v2/**, ../../packages/agent/src/agent/common/status_keys.py, ../../packages/agent/src/agent/skills/events.py, ../contracts/wire/v2, contracts/wire/v2
/**
 * @vitest-environment node
 */

import { describe, test, expect } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import { getByPath } from '@/i18n/translate'
import { fixtureSteps, storedStep } from '@/test-utils/wire-v2-steps'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { FOLD_EVENT_KEYS, TURN_EVENT_KEYS } from './turn-event-keys'
import { answerDegradations, deepResearchCutoff, liveLine, researchTruncation } from './turn-events'

const tDe = translatorFor(chatCopy, 'de')
const tEn = translatorFor(chatCopy, 'en')

const status = (slot: string, fields: Record<string, unknown> = {}) =>
  storedStep({ id: `status:${slot}`, kind: 'status', slot, ...fields })

const retrieval = (round: number, key: string, values: Record<string, string>, extra = {}) =>
  storedStep({ id: `status:retrieval:${round}`, kind: 'retrieval', round, key, values, ...extra })

const tool = () =>
  storedStep({ id: 'tool:1', kind: 'tool', tool: 'knowledge_search', status: 'ok' })

const technical = (slot: string, detail: Record<string, unknown>) =>
  status(slot, { channel: 'technical', detail })

describe('liveLine', () => {
  test('a read names the document by its title, never by its stored file, and no page it only asked for', () => {
    const titled = [retrieval(1, 'status.retrieval.page', { document: 'OIB-Richtlinie 2, Ausgabe Mai 2023' })]
    expect(liveLine(titled, tDe, '')).toBe('Liest OIB-Richtlinie 2, Ausgabe Mai 2023 …')
    const stored = [
      retrieval(1, 'status.retrieval.page', { page: '2-3', document: 'oib-rl-2-2023-text-80c174ce27a0…' }),
    ]
    expect(liveLine(stored, tDe, '')).toBe('Liest ein Dokument …')
    expect(liveLine(stored, tEn, '')).toBe('Reading a document …')
    const uploaded = [retrieval(1, 'status.retrieval.clause', { document: 'Brandschutzkonzept.pdf', clause: '3' })]
    expect(liveLine(uploaded, tDe, '')).toBe('Liest Brandschutzkonzept, Pkt.\u00A03 …')
  })

  test('once its call is under way, the line says what the call does, with the title it carries', () => {
    const steps = [
      retrieval(1, 'status.retrieval.read', {}),
      {
        ...storedStep({
          id: 'action:1',
          kind: 'action',
          call_id: '1',
          round: 1,
          verb: 'read',
          status: 'running',
          target: 'oib-rl-2-2023-text-80c174ce27a0.pdf',
          title: 'OIB-Richtlinie 2, Ausgabe Mai 2023',
          pages: '2',
        }),
        isComplete: false,
      },
    ]
    expect(liveLine(steps, tDe, '')).toBe('Liest OIB-Richtlinie 2, Ausgabe Mai 2023, S.\u00A02 …')
  })

  const call = (id: string, state: string, title: string) => ({
    ...storedStep({ id: `action:${id}`, kind: 'action', call_id: id, round: 1, verb: 'read', status: state, target: `${title}.pdf`, title }),
    isComplete: state !== 'running',
  })

  test('of parallel calls it names one that still runs, not the one that ended last', () => {
    const steps = [call('1', 'running', 'OIB-Richtlinie 2'), call('2', 'ok', 'OIB-Richtlinie 4')]
    expect(liveLine(steps, tDe, '')).toBe('Liest OIB-Richtlinie 2 …')
  })

  test('once every call ended it says the results are being weighed, until the next step says more', () => {
    const steps = [retrieval(1, 'status.retrieval.read', {}), call('1', 'ok', 'OIB-Richtlinie 2')]
    expect(liveLine(steps, tDe, '')).toBe('Wertet die Ergebnisse aus …')
    expect(liveLine(steps, tEn, '')).toBe('Going through the results …')
    const next = retrieval(2, 'status.retrieval.page', { document: 'OIB-Richtlinie 4' })
    expect(liveLine([...steps, next], tDe, '')).toBe('Liest OIB-Richtlinie 4 …')
  })

  test('says what is done in the open model while the call runs, and what follows from it once the call ended', () => {
    const inModel = (state: string, target: string, over: Record<string, unknown> = {}) => [{
      ...storedStep({ id: 'action:1', kind: 'action', call_id: '1', round: 1, verb: 'workspace', status: state, target, ...over }),
      isComplete: state !== 'running',
    }]
    expect(liveLine(inModel('running', 'cad-read'), tDe, '')).toBe('Liest das offene Modell …')
    expect(liveLine(inModel('ok', 'cad-read'), tDe, '')).toBe('Wertet das Modell aus …')
    expect(liveLine(inModel('ok', 'cad-read', { query: 'Zone' }), tDe, '')).toBe('Wertet aus: Räume …')
    expect(liveLine(inModel('running', 'cad-change-preview'), tDe, '')).toBe('Erstellt die Vorschau in Archicad …')
    expect(liveLine(inModel('ok', 'cad-change-preview'), tDe, '')).toBe('Fasst die Vorschau zusammen …')
    expect(liveLine(inModel('running', 'cad-change-preview'), tEn, '')).toBe('Creates the preview in Archicad …')
    expect(liveLine(inModel('error', 'cad-change-preview'), tDe, '')).toBe('Wertet die Ergebnisse aus …')
  })

  test('says a preview of a change is made, never that the change is tried out in the model', () => {
    const wordsOf = (copy: unknown): string[] =>
      typeof copy === 'string' ? [copy] : copy && typeof copy === 'object' ? Object.values(copy).flatMap(wordsOf) : []
    const previewWords = (copy: unknown): string[] =>
      copy && typeof copy === 'object'
        ? Object.entries(copy).flatMap(([key, value]) => (key === 'openModelPreview' ? wordsOf(value) : previewWords(value)))
        : []
    for (const copy of Object.values(chatCopy.messages)) {
      const said = previewWords(copy)
      expect(said.length).toBeGreaterThan(3)
      for (const words of said) expect(words).not.toMatch(/prob|rehears|tries|tried|trial/i)
    }
  })

  test('the newest phraseable step wins; a technical record says nothing', () => {
    const steps = [
      status('synthesis', { key: 'status.synthesis' }),
      technical('budget', { truncated: true }),
      tool(),
    ]
    expect(liveLine(steps, tDe, '')).toBe('Formuliert die Antwort …')
  })

  test('a search names what it looks for, unless the query was clipped or is the question itself', () => {
    const searching = (query: string) => [retrieval(0, 'status.retrieval.withQuery', { corpus: 'knowledge', query })]
    expect(liveLine(searching('Brandschutz Fluchtwege'), tDe, '')).toBe('Sucht nach „Brandschutz Fluchtwege“ …')
    expect(liveLine(searching('Brandschutz Fluchtwege'), tEn, '')).toBe('Searching for “Brandschutz Fluchtwege” …')
    expect(liveLine(searching('OIB-Richtlinie 2 Brandschutz Au…'), tDe, '')).toBe('Sucht in den Dokumenten …')
    expect(liveLine(searching('Fluchtwege im Büro'), tDe, 'Fluchtwege im Büro?')).toBe('Sucht in den Dokumenten …')
    expect(liveLine(searching('Brandschutz Fluchtwege'), tDe, null)).toBe('Sucht in den Dokumenten …')
  })

  test.each(['officeShelf', 'project', 'session', 'several', 'openWork'])(
    'what every turn is given before it starts (%s) is no step of the work and says nothing',
    (given) => {
      expect(liveLine([status('documents', { key: `status.documents.${given}` })], tDe, '')).toBeNull()
    }
  )

  test('an unknown key renders NOTHING — never the key', () => {
    expect(liveLine([status('x', { key: 'status.nope' })], tDe, '')).toBeNull()
  })

  test('a corpus id we cannot name drops the whole line', () => {
    expect(
      liveLine([retrieval(0, 'status.retrieval.plain', { corpus: 'intranet' })], tDe, '')
    ).toBeNull()
  })
})

describe('every declared key has words in every locale', () => {
  test.each(['de', 'en'] as const)('%s has a string for every declared key', (locale) => {
    const chat = chatCopy.messages[locale]
    const missing = Object.entries({ ...TURN_EVENT_KEYS, ...FOLD_EVENT_KEYS }).filter(
      ([key, prefix]) => typeof getByPath(chat, `${prefix}${key}`) !== 'string'
    )
    expect(missing.map(([key]) => key)).toEqual([])
  })

  test.each(['de', 'en'])('%s names every corpus the backend can send', (locale) => {
    const t = locale === 'de' ? tDe : tEn
    for (const corpus of ['knowledge', 'ris', 'web', 'documents', 'ifc', 'otherProjects']) {
      expect(liveLine([retrieval(0, 'status.retrieval.plain', { corpus })], t, ''), corpus).toBeTruthy()
    }
  })
})

describe('researchTruncation', () => {
  test('a turn with no budget record was never truncated', () => {
    expect(researchTruncation(fixtureSteps('turn-answered.jsonl'))).toBeNull()
  })

  test('the last tool of the record is where the chain stopped', () => {
    const steps = [
      technical('budget', { truncated: true, tools: ['knowledge_search', 'ris_search_tool'] }),
    ]
    expect(researchTruncation(steps)).toEqual({ lastTool: 'ris_search_tool' })
  })

  test('the input-token ceiling is a truncation in its own slot', () => {
    expect(researchTruncation([technical('budget:input', { truncated: true })])).toEqual({})
  })

  test('a budget record that is not a truncation says nothing', () => {
    expect(researchTruncation([technical('budget', { spent: 3 })])).toBeNull()
  })
})

describe('deepResearchCutoff', () => {
  test('an unknown reason becomes null and an absent salvage is not one', () => {
    expect(
      deepResearchCutoff([technical('budget:deep', { truncated: true, reason: 'oom' })])
    ).toEqual({
      reason: null,
      salvaged: false,
      sourceCount: undefined,
      elapsedSeconds: undefined,
    })
  })

  test('no record, no cutoff', () => {
    expect(deepResearchCutoff([technical('budget', { truncated: true })])).toBeNull()
  })
})

describe('answerDegradations', () => {
  test('known reasons survive in order, deduped; unknown tokens are dropped', () => {
    const steps = [
      technical('degraded', {
        degraded: true,
        reasons: ['no_valid_citations', 'mystery', 'no_report_file', 'no_valid_citations'],
      }),
    ]
    expect(answerDegradations(steps)).toEqual(['no_valid_citations', 'no_report_file'])
  })

  test('a step stored with the former reason token still says the basis was not read', () => {
    expect(answerDegradations([technical('degraded', { degraded: true, reasons: ['grundlage_unread'] })])).toEqual(['basis_unread'])
  })

  test('no record is the ordinary case', () => {
    expect(answerDegradations(fixtureSteps('turn-answered.jsonl'))).toEqual([])
  })
})

describe('a steering note on the live line', () => {
  test('says it was added, then which round read it, in the reader’s language', () => {
    const steer = (key: string, values: Record<string, string>) =>
      ({ id: 'steer:s1', userMessageId: 't', timestamp: '', isComplete: false, kind: 'status', slot: 'steer', turnEvent: { key, values } }) as StoredThinkingStep
    expect(liveLine([steer('status.steer.received', { text: 'die Treppe' })], tDe, '')).toContain('die Treppe')
    expect(liveLine([steer('status.steer.applied', { text: 'die Treppe', round: '2' })], tEn, '')).toContain('round 2')
  })
})
