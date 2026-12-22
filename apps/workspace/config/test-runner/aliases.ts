import { readFileSync } from 'node:fs'
import { expect, mock } from 'bun:test'

void mock.module('server-only', () => ({}))
void mock.module('external-svg-loader', () => ({}))
void mock.module('external-svg-loader/dist/svg-loader.min.js', () => ({}))

void mock.module('@tailwindcss/postcss', () => {
  throw new Error(
    'A spec compiles CSS with @tailwindcss/postcss, which hooks module resolution for every later spec of this worker. ' +
      'Test the PostCSS step on a CSS string instead: postcss([plugin()]).process(css)',
  )
})

const spec = expect.getState().testPath
const source = spec ? readFileSync(spec, 'utf8') : ''
if (/vi\.mock\(\s*['"]server-only['"]/.test(source)) {
  throw new Error(
    `${spec} mocks 'server-only' itself, which undoes config/test-runner/aliases.ts's mock under bun test: delete that vi.mock line`,
  )
}
if (/\.integration\.spec\./.test(spec ?? '') && /useFakeTimers\((?!\{ toFake: \['Date'\] \}\))/.test(source)) {
  throw new Error(
    `${spec} fakes timers beside a real database, whose client needs them, so its first query never settles. ` +
      `Fake only the clock, vi.useFakeTimers({ toFake: ['Date'] }), or test the wait in the unit spec`,
  )
}
