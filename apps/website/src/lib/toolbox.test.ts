import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/assistants'
import { FUNCTIONS_PER_TOOL, NAMED } from './fan'
import { FUNCTIONS_AT_LEAST, KEPT, OPENS } from './toolbox'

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

describe('the toolbox the site shows', () => {
  test('holds only what an office’s own assistant can call', () => {
    expect(Object.values(OPENS).filter((name) => !isOpen(EXPOSURE[name]))).toEqual([])
  })

  test('names every tool at the end of a line of its own', () => {
    expect(new Set(NAMED.map(({ bundle }) => bundle)).size).toBe(Object.keys(OPENS).length)
  })

  test('says is kept back only what is kept back', () => {
    expect(KEPT.filter((name) => !EXPOSURE[name]?.withheld)).toEqual([])
  })

  test('never promises more functions than there are', () => {
    for (const { toolbox } of Object.values(copy)) expect(toolbox.text).toContain(` ${FUNCTIONS_AT_LEAST} `)
    const drawn = FUNCTIONS_PER_TOOL.reduce<number>((sum, count) => sum + count, 0)
    expect(drawn).toBeGreaterThanOrEqual(FUNCTIONS_AT_LEAST)
    expect(Object.values(EXPOSURE).filter(isOpen).length).toBeGreaterThanOrEqual(drawn)
  })
})
