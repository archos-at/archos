// @disk-inputs: ui/**, app/**
/**
 * @vitest-environment node
 */
import { expect, test } from 'vitest'
import { callsTo, nodesOf, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'

const ASKS_IN_ITS_OWN_WORDS = ['ui/features/organization/components/custom-role-dialog.tsx']
const LAYER_ONLY_SUGGESTS = ['ui/features/documents/components/review/composer.tsx', 'ui/features/skills/components/SkillPromptField.tsx']
const WRITES_ON_WHILE_CLOSING = ['ui/features/documents/components/new-page-sheet.tsx']

const LAYERS = new Set(['Dialog', 'Sheet', 'Popover'])

const elementNames = (source: ts.SourceFile): string[] =>
  nodesOf(source, (node): node is ts.JsxOpeningLikeElement => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)).map(({ tagName }) => tagName.getText(source))

const takesTextInALayer = (source: ts.SourceFile): boolean => {
  const names = elementNames(source)
  return names.some((name) => /textarea$/i.test(name)) && names.some((name) => LAYERS.has(name))
}

const asks = (source: ts.SourceFile): boolean => ['useUnsavedEditGuard', 'useTypedTextGuard'].some((guard) => callsTo(source, guard).length > 0)

test('a window that takes a longer text asks before it closes over it', () => {
  const silent = sourcesNaming(['Textarea', 'textarea'], process.cwd(), ['ui', 'app'])
    .filter((file) => !file.startsWith('app/dev/'))
    .filter((file) => {
      const source = parseSource(file)
      return takesTextInALayer(source) && !asks(source)
    })
  expect(silent.sort()).toEqual([...LAYER_ONLY_SUGGESTS, ...ASKS_IN_ITS_OWN_WORDS, ...WRITES_ON_WHILE_CLOSING].sort())
})
