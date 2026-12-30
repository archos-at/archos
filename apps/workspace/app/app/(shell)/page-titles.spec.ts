// @disk-inputs: app/app/(shell)/**
/**
 * @vitest-environment node
 */
import { dirname } from 'node:path'
import { expect, it } from 'vitest'
import { importsOf, nodesOf, parseSource, productionSources, ts } from '@/test-utils/source-ast'

const SHELL = 'app/app/(shell)'
const files = productionSources(process.cwd(), [SHELL])
const pages = files.filter((path) => path.endsWith('/page.tsx') && !path.includes('/@overlay/'))

function namesItsTab(path: string): boolean {
  const source = parseSource(path)
  const declared = nodesOf(source, ts.isFunctionDeclaration).some((node) => node.name?.text === 'generateMetadata')
  return declared || nodesOf(source, ts.isExportSpecifier).some((node) => node.name.getText(source) === 'generateMetadata')
}

const leadsElsewhere = (path: string): boolean =>
  importsOf(parseSource(path)).some(({ specifier }) => specifier === 'next/navigation') &&
  nodesOf(parseSource(path), ts.isJsxOpeningLikeElement).length === 0

function layoutsAbove(path: string): string[] {
  const above: string[] = []
  for (let at = dirname(path); at.length > SHELL.length; at = dirname(at)) above.push(`${at}/layout.tsx`)
  return above.filter((layout) => files.includes(layout))
}

it('names every page in the browser tab, itself or through a layout above it', () => {
  expect(pages.length).toBeGreaterThan(40)
  const nameless = pages.filter((path) => !leadsElsewhere(path) && ![path, ...layoutsAbove(path)].some(namesItsTab))
  expect(nameless).toEqual([])
})
