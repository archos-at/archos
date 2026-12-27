/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { diagramsCopy } from '@/i18n/namespaces/diagrams'
import { PRODUCT_NAME } from '@/lib/brand'

describe('every refusal can be read, in both locales', () => {
  it('marks the PDF in both locales, and says it claims no dimensions', () => {
    expect(diagramsCopy.messages.de.marking).toContain(`Von ${PRODUCT_NAME} erstellt`)
    expect(diagramsCopy.messages.de.marking).toContain('Schematisch')
    expect(diagramsCopy.messages.en.marking).toContain(`Created by ${PRODUCT_NAME}`)
    expect(diagramsCopy.messages.en.marking).toContain('Schematic')
    expect(diagramsCopy.messages.de.schematicOnly).toBe('Schematisch — ohne Maßangabe.')
  })
})
