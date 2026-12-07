/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { diagramsCopy } from '@/i18n/namespaces/diagrams'
import { DIAGRAM_SVG_REJECTIONS } from './svg'
import { PRODUCT_NAME } from '@/lib/brand'

describe('every refusal can be read, in both locales', () => {
  it('has English copy for every rejection', () => {
    const missing = DIAGRAM_SVG_REJECTIONS.filter((reason) => !diagramsCopy.messages.en.rejected[reason])
    expect(missing).toEqual([])
  })

  it('has German copy for every rejection', () => {
    const missing = DIAGRAM_SVG_REJECTIONS.filter((reason) => !diagramsCopy.messages.de.rejected[reason])
    expect(missing).toEqual([])
  })

  it('says something different in each locale, so neither is a copy of the other', () => {
    for (const reason of DIAGRAM_SVG_REJECTIONS) {
      expect(diagramsCopy.messages.de.rejected[reason]).not.toBe(diagramsCopy.messages.en.rejected[reason])
    }
  })

  it('marks the PDF in both locales, and says it claims no dimensions', () => {
    expect(diagramsCopy.messages.de.marking).toContain(`Von ${PRODUCT_NAME} erstellt`)
    expect(diagramsCopy.messages.de.marking).toContain('Schematisch')
    expect(diagramsCopy.messages.en.marking).toContain(`Created by ${PRODUCT_NAME}`)
    expect(diagramsCopy.messages.en.marking).toContain('Schematic')
    expect(diagramsCopy.messages.de.schematicOnly).toBe('Schematisch — ohne Maßangabe.')
  })
})
