import { expect, test } from 'vitest'
import tokens from '../../../../packages/brand/tokens.json' with { type: 'json' }
import { COLOURS } from './style.ts'

const THE_SAME = { paper: 'surface', line: 'line', field: 'line-strong', ink: 'ink', 'ink-hover': 'ink-hover', muted: 'ink-muted' } as const
const colours = new Map(tokens.color.tokens.map(({ name, value }) => [name, value as Record<string, string>]))

test.each(['light', 'dark'] as const)('the page has the workspace’s own colours, %s', (theme) => {
  for (const [own, token] of Object.entries(THE_SAME)) expect([own, COLOURS[theme][own as keyof typeof THE_SAME]]).toEqual([own, colours.get(token)?.[theme]])
})
