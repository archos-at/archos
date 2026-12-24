/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { modelName } from './model-makers'
import { keepingStatus, providerKeeping, withoutModelNames, type ProviderKeeping, type ZdrStanding } from './provider-keeping'
import { UNKNOWN_COVERAGE, type ZdrCoverage } from './zdr-coverage'

const CHECKED: ZdrCoverage = { status: 'checked', blockedGroups: [], unresolvedGroups: [] }
const BLOCKED: ZdrCoverage = {
  ...CHECKED,
  blockedGroups: [
    { group: 'small', modelId: 'lab/jev-1', source: 'org', reason: 'not_zdr' },
    { group: 'vision', modelId: 'lab/jev-1', source: 'org', reason: 'zdr_endpoint_lacks_capability' },
    { group: 'deep', modelId: 'lab/kor-2', source: 'platform', reason: 'not_zdr' },
  ],
}

describe('what may be said the AI providers keep', () => {
  it.each<[string, ZdrStanding, ProviderKeeping]>([
    ['the office lets them keep', { zdrOnly: false, zdrApplicable: true, zdrCoverage: null }, { kind: 'allowed' }],
    ['the office lets them keep, whatever else is unknown', { zdrOnly: false, zdrApplicable: null, zdrCoverage: UNKNOWN_COVERAGE }, { kind: 'allowed' }],
    ['the office’s own key goes to a provider the rule cannot reach', { zdrOnly: true, zdrApplicable: false, zdrCoverage: null }, { kind: 'unenforceable' }],
    ['the office forbids it and every model was checked', { zdrOnly: true, zdrApplicable: true, zdrCoverage: CHECKED }, { kind: 'met' }],
    ['the list of providers could not be read', { zdrOnly: true, zdrApplicable: true, zdrCoverage: UNKNOWN_COVERAGE }, { kind: 'models-unchecked' }],
    ['no coverage came at all', { zdrOnly: true, zdrApplicable: true, zdrCoverage: null }, { kind: 'models-unchecked' }],
    ['the model of a task could not be told', { zdrOnly: true, zdrApplicable: true, zdrCoverage: { ...CHECKED, unresolvedGroups: ['small'] } }, { kind: 'models-unchecked' }],
    ['whether the rule reaches the office’s key is unknown', { zdrOnly: true, zdrApplicable: null, zdrCoverage: CHECKED }, { kind: 'key-unchecked' }],
  ])('when %s', (_case, standing, said) => {
    expect(providerKeeping(standing, modelName)).toEqual(said)
  })

  it('names each model once that has no provider keeping nothing, in words rather than its catalogue id', () => {
    expect(providerKeeping({ zdrOnly: true, zdrApplicable: true, zdrCoverage: BLOCKED }, modelName)).toEqual({ kind: 'refused', count: 2, models: ['Jev 1', 'Kor 2'] })
  })

  it('tells a reader who may not see the models how many there are, and nothing else', () => {
    expect(withoutModelNames(providerKeeping({ zdrOnly: true, zdrApplicable: true, zdrCoverage: BLOCKED }, modelName))).toEqual({ kind: 'refused', count: 2, models: null })
    expect(withoutModelNames({ kind: 'met' })).toEqual({ kind: 'met' })
  })
})

describe('the line that says it', () => {
  const KINDS: ProviderKeeping[] = [
    { kind: 'met' },
    { kind: 'refused', count: 1, models: ['Jev 1'] },
    { kind: 'refused', count: 2, models: null },
    { kind: 'models-unchecked' },
    { kind: 'key-unchecked' },
    { kind: 'allowed' },
    { kind: 'unenforceable' },
  ]
  const say = (locale: 'de' | 'en', keeping: ProviderKeeping): string =>
    keepingStatus(keeping, translatorFor(organizationCopy, locale), locale)

  it.each(['de', 'en'] as const)('starts in %s with whether it is met, so it can be repeated as it stands', (locale) => {
    const opening = locale === 'de' ? /^(Erfüllt|Nicht erfüllt|Nicht für jedes Modell erfüllt|Gerade nicht (für jedes Modell )?prüfbar)\b/ : /^(Met|Not met|Not met for every model|Cannot be checked)\b/
    for (const keeping of KINDS) expect(say(locale, keeping)).toMatch(opening)
  })

  it.each(['de', 'en'] as const)('says in %s for every state what happens to the questions of colleagues, in words of their own', (locale) => {
    const lines = KINDS.map((keeping) => say(locale, keeping))
    expect(new Set(lines).size).toBe(KINDS.length)
    for (const line of lines) expect(line).toMatch(locale === 'de' ? /Frage/ : /[Qq]uestion/)
    for (const line of lines) expect(line).not.toMatch(/\{|ZDR|Zero Data|OpenRouter|BYOK|Endpunkt|endpoint/)
  })

  it('names the models a question is refused for', () => {
    expect(say('de', { kind: 'refused', count: 2, models: ['Jev 1', 'Kor 2'] })).toMatch(/^Nicht für jedes Modell erfüllt: Jev 1 und Kor 2 gibt es bei keinem Anbieter, der nichts speichert\. Fragen, die über diese Modelle laufen, werden abgelehnt/)
    expect(say('en', { kind: 'refused', count: 1, models: ['Jev 1'] })).toMatch(/^Not met for every model: Jev 1 is offered by no provider that keeps nothing\. Questions that run on this model are refused/)
  })
})
