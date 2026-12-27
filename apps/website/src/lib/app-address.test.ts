import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { MCP_ADDRESS } from './app-address'
import { stackBaseDomain } from './site-url.mjs'

const productionStack = readFileSync(new URL('../../../../deploy/pulumi/Pulumi.prod.yaml', import.meta.url), 'utf8')

test('people are given the address production answers at', () => {
  expect(MCP_ADDRESS).toBe(`https://app.${stackBaseDomain(productionStack)}/api/mcp`)
})
