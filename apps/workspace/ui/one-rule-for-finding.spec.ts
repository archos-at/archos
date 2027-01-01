// @disk-inputs: ui/**
/**
 * @vitest-environment node
 */
import { expect, test } from 'vitest'
import { calleeName, callsTo, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'

const LOOKS_UP_WHAT_A_MODEL_NAMES = new Set(['ui/features/bim/lib/model-selection.ts', 'ui/features/bim/lib/stage-model.ts'])

const lowersItsText = (call: ts.CallExpression): boolean =>
  ts.isPropertyAccessExpression(call.expression) &&
  ts.isCallExpression(call.expression.expression) &&
  ['toLowerCase', 'toLocaleLowerCase'].includes(calleeName(call.expression.expression) ?? '')

const matchesByItself = (source: ts.SourceFile): boolean => callsTo(source, 'includes').some(lowersItsText)

test('what a person types is matched by matchesEveryWord, so every search takes the same words', () => {
  const own = sourcesNaming(['toLowerCase', 'toLocaleLowerCase'], process.cwd(), ['ui']).filter((file) => matchesByItself(parseSource(file)))
  expect(own.filter((file) => !LOOKS_UP_WHAT_A_MODEL_NAMES.has(file))).toEqual([])
  expect(own).toHaveLength(LOOKS_UP_WHAT_A_MODEL_NAMES.size)
})
