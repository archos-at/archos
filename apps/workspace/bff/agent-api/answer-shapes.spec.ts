// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n*, i18n.d.ts, i18n.js, i18n.jsx, i18n.ts, i18n.tsx, i18n/**, package.d.json.ts, package.json, purger/**, shared/**, tests/**, tsconfig.json, ui/**, workers/**
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { AGENT_OPERATIONS } from './catalog'
import { printShape } from './testing/answer-print'
import { answerShapes } from './testing/answer-types'

const WORKSPACE = fileURLToPath(new URL('../../', import.meta.url))
const GENERATED = fileURLToPath(new URL('./answer-shapes.generated.json', import.meta.url))

const described = AGENT_OPERATIONS.filter((op) => !op.binaryResponse && !op.outsideAnswer)

describe('the answer shape of every operation', () => {
  it('is what its route handler returns', { timeout: 180_000 }, () => {
    const shapes = answerShapes(WORKSPACE, described)
    const names = [...shapes.keys()].sort()
    const printouts = names.map((name) => [name, printShape(shapes.get(name)!)] as const)
    const untyped = printouts.flatMap(([name, { answer }]) => (answer === 'unknown' ? [name] : []))
    const printed = Object.fromEntries(
      printouts
        .filter(([name]) => !untyped.includes(name))
        .flatMap(([name, { answer, openable }]) => [
          [name, answer.split('\n')],
          ...Object.entries(openable).map(([type, definition]) => [`${name}#${type}`, definition.split('\n')]),
        ]),
    )
    expectGenerated(GENERATED, `${JSON.stringify(printed, null, 2)}\n`)
    expect(untyped, 'operations whose route answers a type the compiler cannot tell').toEqual([])
  })
})
