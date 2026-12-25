import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/assistants'
import { FUNCTIONS_AT_LEAST, KEPT, WORK } from './assistant-work'
import { FOUND, NAMED } from './fan'

interface Exposure {
  office?: false
  platform?: true
  withheld?: object
  needs?: { turn?: 'only' | 'never' }
}

const agentApi = new URL('../../../workspace/bff/agent-api/', import.meta.url).pathname
const { EXPOSURE } = (await import(`${agentApi}exposure.config.ts`)) as { EXPOSURE: Record<string, Exposure> }
const { SENSITIVE } = (await import(`${agentApi}exposure-presets.ts`)) as { SENSITIVE: Exposure }

const isOpen = (operation: Exposure | undefined): boolean =>
  operation !== undefined &&
  operation !== SENSITIVE &&
  !operation.withheld &&
  !operation.platform &&
  operation.office !== false &&
  operation.needs?.turn !== 'only'

describe('the work the site says an assistant does', () => {
  test('needs only what an office’s own assistant can call', () => {
    expect(Object.values(WORK).flat().filter((name) => !isOpen(EXPOSURE[name]))).toEqual([])
  })

  test('says is kept back only what is kept back', () => {
    expect(KEPT.filter((name) => !EXPOSURE[name]?.withheld)).toEqual([])
  })

  test('never promises more functions than there are', () => {
    const open = Object.keys(EXPOSURE).filter((name) => isOpen(EXPOSURE[name]))
    for (const { faq } of Object.values(copy)) expect(faq[0].a).toContain(` ${FUNCTIONS_AT_LEAST} `)
    expect(open.length).toBeGreaterThanOrEqual(FUNCTIONS_AT_LEAST)
  })
})

test('every named line of the fan ends at a source, and the found one at the answer', () => {
  expect(NAMED).toContain(FOUND)
  for (const { fan } of Object.values(copy)) expect(fan.sources.length).toBe(NAMED.length - 1)
})
