// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { describe, expect, it } from 'vitest'
import { exportedNames, nodesOf, parseSource, productionSources, ts } from '@/test-utils/source-ast'

const CARDS_DIR = 'ui/features/cards/'

const hasIconSectionLabel = (file: string): boolean => {
  const source = parseSource(file)
  const tags = [...nodesOf(source, ts.isJsxOpeningElement), ...nodesOf(source, ts.isJsxSelfClosingElement)]
  return tags.some(
    (tag) =>
      ts.isIdentifier(tag.tagName) &&
      tag.tagName.text === 'SectionLabel' &&
      tag.attributes.properties.some(
        (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'icon'
      )
  )
}

describe('section marks in the answer are text only', () => {
  it('no card hands SectionLabel an icon, except the verdict whose gavel marks a ruling', () => {
    const cards = productionSources().filter((file) => file.startsWith(CARDS_DIR))
    expect(cards.length).toBeGreaterThan(0)
    const offenders = cards
      .filter((file) => !exportedNames(parseSource(file)).includes('VerdictHeaderCard'))
      .filter(hasIconSectionLabel)
    expect(offenders).toEqual([])
  })
})
