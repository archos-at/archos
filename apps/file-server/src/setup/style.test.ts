import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { COLOURS } from './style.ts'

const TOKENS = readFileSync(join(import.meta.dirname, '../../../workspace/shared/brand/tokens.vars.css'), 'utf8')
const THE_SAME = { paper: 'surface', line: 'line', field: 'line-strong', ink: 'ink', 'ink-hover': 'ink-hover', muted: 'ink-muted' } as const

test.each([
  ['light', TOKENS.slice(TOKENS.indexOf(':root'), TOKENS.indexOf('.dark'))],
  ['dark', TOKENS.slice(TOKENS.indexOf('.dark'))],
] as const)('the page has the workspace’s own colours, %s', (theme, tokens) => {
  for (const [own, token] of Object.entries(THE_SAME)) expect([own, COLOURS[theme][own as keyof typeof THE_SAME]]).toEqual([own, new RegExp(`--ds-${token}: (#[0-9a-f]+);`).exec(tokens)?.[1]])
})
