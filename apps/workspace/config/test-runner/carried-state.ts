export type CarriedState = {
  name: string
  resetBy: { preload: string; key: string } | 'the runner'
  leave(): void
  left(): boolean
}

const LEFT_BEHIND = 'leftBehindByAnEarlierSpecFile'

const domClass = (): Record<string, unknown> => (globalThis as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype

export const CARRIED_STATE: CarriedState[] = [
  {
    name: 'a method a spec file replaced on a DOM class',
    resetBy: { preload: 'config/test-runner/dom-baseline.ts', key: 'test-runner.dom-baseline' },
    leave: () => {
      domClass().scrollIntoView = Object.assign(() => undefined, { [LEFT_BEHIND]: true })
    },
    left: () => LEFT_BEHIND in (domClass().scrollIntoView as object),
  },
  {
    name: 'a member a spec file added to a DOM class',
    resetBy: { preload: 'config/test-runner/dom-baseline.ts', key: 'test-runner.dom-baseline' },
    leave: () => {
      domClass()[LEFT_BEHIND] = true
    },
    left: () => Object.hasOwn(domClass(), LEFT_BEHIND),
  },
  {
    name: 'a variable a spec file wrote to process.env',
    resetBy: 'the runner',
    leave: () => {
      process.env.TEST_RUNNER_LEFT_BEHIND = 'set by an earlier spec file'
    },
    left: () => 'TEST_RUNNER_LEFT_BEHIND' in process.env,
  },
  {
    name: 'a process.env object a spec file put in place of the original',
    resetBy: 'the runner',
    leave: () => {
      process.env = { ...process.env, TEST_RUNNER_REPLACED: 'set by an earlier spec file' }
    },
    left: () => 'TEST_RUNNER_REPLACED' in process.env,
  },
]

export const RESULTS_DIR = 'CARRIED_STATE_RESULTS'
