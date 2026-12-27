// @disk-inputs: app/**, app/**/loading.tsx
/**
 * @vitest-environment node
 */
import { expect, it } from 'vitest'
import { importsOf, nodesOf, parseSource, productionSources, ts } from '@/test-utils/source-ast'

const loadingStates = productionSources(process.cwd(), ['app']).filter((path) => /(^|\/)app\/.*\/loading\.tsx$/.test(path))

function keepsTheOpenPage(path: string): boolean {
  const source = parseSource(path)
  const tags = nodesOf(source, ts.isJsxOpeningElement).map((tag) => tag.tagName.getText(source))
  const reExports = nodesOf(source, ts.isExportDeclaration).length > 0 && importsOf(source).some(({ specifier }) => specifier.endsWith('/loading'))
  return tags.includes('PageLoadingStatus') || reExports
}

it('gives every loading state the status that keeps the open page without a connection', () => {
  expect(loadingStates.length).toBeGreaterThan(5)
  expect(loadingStates.filter((path) => !keepsTheOpenPage(path))).toEqual([])
})
