// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { describe, expect, it } from 'vitest'
import { exportedNames, lineOf, nodesOf, parseSource, productionSources, ts, walk } from '@/test-utils/source-ast'

const CARDS_DIR = 'ui/features/cards/'

const cardSources = (): string[] => productionSources().filter((file) => file.startsWith(CARDS_DIR))

const classTokens = (node: ts.Node): string[] => {
  const words: string[] = []
  walk(node, (child) => {
    if (
      ts.isStringLiteralLike(child) ||
      ts.isTemplateHead(child) ||
      ts.isTemplateMiddle(child) ||
      ts.isTemplateTail(child)
    ) {
      words.push(...child.text.split(/\s+/))
    }
  })
  return words.filter(Boolean)
}

describe('a cut text always has a way to read it on touch', () => {
  it('no element truncates while holding its text in a `title`', () => {
    const offenders: string[] = []
    expect(cardSources().length).toBeGreaterThan(0)
    for (const file of cardSources()) {
      const source = parseSource(file)
      const tags = [...nodesOf(source, ts.isJsxOpeningElement), ...nodesOf(source, ts.isJsxSelfClosingElement)]
      for (const tag of tags) {
        const hasTitle = tag.attributes.properties.some(
          (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'title'
        )
        if (hasTitle && classTokens(tag.attributes).includes('truncate')) offenders.push(`${file}:${lineOf(tag)}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('`line-clamp` lives in ClampedText only, which opens on a tap', () => {
    expect(cardSources().length).toBeGreaterThan(0)
    const offenders = cardSources().filter((file) => {
      const source = parseSource(file)
      if (exportedNames(source).includes('ClampedText')) return false
      return classTokens(source).some((token) => /\bline-clamp-\d/.test(token))
    })
    expect(offenders).toEqual([])
  })
})
