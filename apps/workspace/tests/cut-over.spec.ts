// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { nodesOf, parseSource, ts, sourcesNaming } from '@/test-utils/source-ast'

const ROOT = process.cwd()

const sourceFiles = (): string[] =>
  sourcesNaming(['lower_austria', 'AT-3'], ROOT).filter((path) => /^(app|bff|ui)\//.test(path) && /\.tsx?$/.test(path))

const isText = (node: ts.Node | undefined, text: string): boolean =>
  node !== undefined && ts.isStringLiteralLike(node) && node.text === text

const keyOf = (name: ts.PropertyName): string | undefined => (ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined)

function writesLandList(file: string): boolean {
  const source = parseSource(file, ROOT)
  const inArray = nodesOf(source, ts.isArrayLiteralExpression).some(({ elements }) =>
    elements.some((element, index) => isText(element, 'lower_austria') && isText(elements[index + 1], 'upper_austria')),
  )
  const inObject = nodesOf(source, ts.isPropertyAssignment).some((property) => {
    const key = keyOf(property.name)
    const value = property.initializer
    return (
      (key === 'lower_austria' && isText(value, 'AT-3')) ||
      (key === 'AT-3' && ts.isStringLiteralLike(value) && value.text.startsWith('Nieder'))
    )
  })
  return inArray || inObject
}

describe('the cut-over (ADR-0175)', () => {
  it('no source writes its own list of Austria’s Länder', () => {
    const found = sourceFiles().filter((file) => writesLandList(file))
    expect(found.filter((file) => !file.startsWith('app/dev/'))).toEqual([])
  })
})
