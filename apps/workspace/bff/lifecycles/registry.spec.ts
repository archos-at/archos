// @disk-inputs: bff/**, bff/**/*.js, bff/**/*.mjs, bff/**/*.ts, bff/**/*.tsx
/**
 * @vitest-environment node
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMachine, transition } from 'xstate'
import { callsTo, parseSource, sourcesNaming } from '@/test-utils/source-ast'
import { LIFECYCLES } from './registry'

const ROOT = process.cwd()
const DECLARES = 'defineLifecycle'

function declaringFiles(): string[] {
  return sourcesNaming([DECLARES], ROOT, ['bff'])
    .flatMap((file) => {
      const calls = callsTo(parseSource(file, ROOT), DECLARES)
      return calls.map(() => file)
    })
    .sort()
}

describe('the declared lifecycles', () => {
  it.each(LIFECYCLES.map((entry) => [entry.lifecycle.id, entry] as const))('%s means what a statechart says', (_id, entry) => {
    const { lifecycle } = entry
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
    const ids = LIFECYCLES.map((entry) => entry.lifecycle.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(LIFECYCLES.map((entry) => [entry.lifecycle.id, entry] as const))('%s is exported by the module it names', async (_id, entry) => {
    const exported = await import(join(ROOT, entry.where))
    expect(Object.values(exported), entry.where).toContain(entry.lifecycle)
  })

  it('are all in the registry', () => {
    expect(declaringFiles()).toEqual(LIFECYCLES.map((entry) => entry.where).sort())
  })
})
