/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { providerKeeping } from './provider-keeping'
import { UNKNOWN_COVERAGE, type ZdrCoverage } from './zdr-coverage'

const CHECKED: ZdrCoverage = { status: 'checked', blockedGroups: [], unresolvedGroups: [] }

describe('what may be said the AI providers keep', () => {
  it.each([
    ['the office lets them keep', { zdrOnly: false, zdrApplicable: true, zdrCoverage: null }, { kind: 'may-keep' }],
    ['the office’s own key goes to a provider the rule cannot reach', { zdrOnly: true, zdrApplicable: false, zdrCoverage: null }, { kind: 'may-keep' }],
    ['the office forbids it and every model was checked', { zdrOnly: true, zdrApplicable: true, zdrCoverage: CHECKED }, { kind: 'keeps-nothing', refusedFunctions: 0 }],
    ['the list of providers could not be read', { zdrOnly: true, zdrApplicable: true, zdrCoverage: UNKNOWN_COVERAGE }, { kind: 'unchecked' }],
    ['whether the rule reaches the provider is unknown and the list could not be read', { zdrOnly: true, zdrApplicable: null, zdrCoverage: UNKNOWN_COVERAGE }, { kind: 'unchecked' }],
    ['no coverage came at all', { zdrOnly: true, zdrApplicable: true, zdrCoverage: null }, { kind: 'unchecked' }],
  ] as const)('when %s', (_case, standing, said) => {
    expect(providerKeeping(standing)).toEqual(said)
  })

  it('counts each task once that its models leave without a provider that keeps nothing', () => {
    const zdrCoverage: ZdrCoverage = {
      ...CHECKED,
      blockedGroups: [
        { group: 'small', modelId: 'lab/a', source: 'org', reason: 'not_zdr' },
        { group: 'small', modelId: 'lab/b', source: 'platform', reason: 'not_zdr' },
        { group: 'vision', modelId: 'lab/c', source: 'org', reason: 'zdr_endpoint_lacks_capability' },
      ],
    }
    expect(providerKeeping({ zdrOnly: true, zdrApplicable: true, zdrCoverage })).toEqual({ kind: 'keeps-nothing', refusedFunctions: 2 })
  })
})
