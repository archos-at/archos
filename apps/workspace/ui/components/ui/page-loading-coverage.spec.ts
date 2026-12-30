// @disk-inputs: app/**, app/**/loading.tsx
/**
 * @vitest-environment node
 */
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { importsOf, nodesOf, parseSource, productionSources, ts } from '@/test-utils/source-ast'

const loadingStates = productionSources(process.cwd(), ['app']).filter((path) => /(^|\/)app\/.*\/loading\.tsx$/.test(path))

function keepsTheOpenPage(path: string): boolean {
  const source = parseSource(path)
  const beside = importsOf(source).flatMap(({ specifier }) => (specifier.startsWith('./') ? [parseSource(join(dirname(path), `${specifier}.tsx`))] : []))
  const tags = [source, ...beside].flatMap((file) => nodesOf(file, ts.isJsxOpeningElement).map((tag) => tag.tagName.getText(file)))
  const reExports = nodesOf(source, ts.isExportDeclaration).length > 0 && importsOf(source).some(({ specifier }) => specifier.endsWith('/loading'))
  return tags.includes('PageLoadingStatus') || reExports
}

it('gives every loading state the status that keeps the open page without a connection', () => {
  expect(loadingStates.length).toBeGreaterThan(5)
  expect(loadingStates.filter((path) => !keepsTheOpenPage(path))).toEqual([])
})

/** A press on a link shows the loading state at once only where it is prefetched whole, and one that awaits or reads the request never is. */
function waitsForTheRequest(path: string): boolean {
  const source = parseSource(path)
  const waits = nodesOf(source, ts.isFunctionDeclaration).some((fn) => fn.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword))
  return waits || importsOf(source).some(({ specifier }) => specifier === '@/i18n/server' || specifier === 'next/headers')
}

it('lets no loading state wait for the request it stands in for', () => {
  expect(loadingStates.filter(waitsForTheRequest)).toEqual([])
})
