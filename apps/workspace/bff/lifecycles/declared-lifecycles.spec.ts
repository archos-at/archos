// @disk-inputs: bff/**, bff/**/*.js, bff/**/*.mjs, bff/**/*.ts, bff/**/*.tsx
/**
 * @vitest-environment node
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMachine, transition } from 'xstate'
import type { Lifecycle } from '@/shared/lifecycle/define-lifecycle'
import { callsTo, parseSource, sourcesNaming } from '@/test-utils/source-ast'

const ROOT = process.cwd()
const DECLARES = 'defineLifecycle'

const declarations = sourcesNaming([DECLARES], ROOT, ['bff']).flatMap((file) =>
  callsTo(parseSource(file, ROOT), DECLARES).map(() => file),
)

function isLifecycle(value: unknown): value is Lifecycle<string, string> {
  return typeof value === 'object' && value !== null && 'statechart' in value && typeof value.statechart === 'function'
}

const modules: object[] = await Promise.all([...new Set(declarations)].map((file) => import(join(ROOT, file))))
const lifecycles = [...new Set(modules.flatMap((exported) => Object.values(exported)).filter(isLifecycle))]

describe('the declared lifecycles', () => {
  it('are all exported by the module that declares them', () => {
    expect(declarations).not.toEqual([])
    expect(lifecycles).toHaveLength(declarations.length)
  })

  it.each(lifecycles.map((lifecycle) => [lifecycle.id, lifecycle] as const))('%s means what a statechart says', (_id, lifecycle) => {
    const machine = createMachine(lifecycle.statechart())
    for (const from of lifecycle.states) {
      const at = machine.resolveState({ value: from })
      expect(at.status === 'done', `${from} is final`).toBe(lifecycle.isFinal(from))
      for (const event of lifecycle.events) {
        const [after] = transition(machine, at, { type: event })
        expect(after.value, `${from} on ${event}`).toBe(lifecycle.next(from, event) ?? from)
      }
    }
  })

  it('have unique names', () => {
    const ids = lifecycles.map((lifecycle) => lifecycle.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
