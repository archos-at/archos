// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import backendTools from '../../../../tests/fixtures/backend-tools.schema.json'
import { locusLabel } from './derivation-basis'
import { READING_OPERATIONS } from './reading-operations'

const READING_TOOLS = ['drawing_measure', 'dxf_measure', 'ifc_measure'] as const

const operationsOf = (name: string): string[] => {
  const tool = (backendTools.tools as unknown as { name: string; inputSchema: { properties?: Record<string, { enum?: string[] }> } }[])
    .find((candidate) => candidate.name === name)
  return tool?.inputSchema.properties?.operation?.enum ?? []
}

describe('every operation a reading tool writes into the Herleitung has words', () => {
  test.each(READING_TOOLS)('%s: each operation of the tool contract is listed', (tool) => {
    const operations = operationsOf(tool)
    expect(operations.length, `${tool} is no longer in backend-tools.schema.json`).toBeGreaterThan(0)
    for (const operation of operations) expect(READING_OPERATIONS).toContain(operation)
  })

  test.each(['de', 'en'] as const)('%s: each listed operation reads as a word of its own, never as its name or key', (locale) => {
    const t = translatorFor(chatCopy, locale)
    for (const operation of READING_OPERATIONS) {
      const what = locusLabel(t, operation)
      expect(what, operation).not.toBe('')
      expect(what, operation).not.toBe(operation)
      expect(what, operation).not.toContain('thinking.node')
      expect(what, operation).not.toMatch(/_/)
    }
  })
})
