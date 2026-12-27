/**
 * `grid/no-restricted-syntax` stands in for ESLint's core rule, so the test is
 * that it reports what the core rule reported for the selectors this repo
 * configures, and nothing near them.
 */

import { readFileSync } from 'node:fs'
import { RuleTester } from './rule-tester.mjs'
import rule from './no-restricted-syntax.mjs'

const ruleTester = new RuleTester({
  eslintCompat: true,
  languageOptions: { sourceType: 'module', parserOptions: { lang: 'ts' } },
})

const configured = readFileSync(new URL('../.oxlintrc.json', import.meta.url), 'utf8')
const HOOK_RETURNS_A_MOCK = { selector: /"selector": "(CallExpression\[callee\.name=\/\^before.*)",/.exec(configured)[1], message: 'hook' }

const options = [
  { selector: "CallExpression[callee.property.name='rollback'][arguments.length=0]", message: 'rollback' },
  { selector: "Literal[value='23505']", message: 'sqlstate' },
  { selector: "CallExpression[callee.property.name='getTextContent']", message: 'getTextContent' },
]

ruleTester.run('no-restricted-syntax', rule, {
  valid: [
    { code: 'git.rollback(savepoint)', options },
    { code: "const code = '23506'", options },
    { code: 'readPageTextItems(page)', options },
    { code: 'tx.rollback()', options: [] },
  ],
  invalid: [
    { code: 'tx.rollback()', options, errors: [{ message: 'rollback' }] },
    { code: "if (error.code === '23505') {}", options, errors: [{ message: 'sqlstate' }] },
    { code: 'if (error.code === 23505) {}', options, errors: [{ message: 'sqlstate' }] },
    { code: 'await page.getTextContent({})', options, errors: [{ message: 'getTextContent' }] },
  ],
})

ruleTester.run('no-restricted-syntax: a hook that returns a mock', rule, {
  valid: [
    { code: 'beforeEach(() => { load.mockReset() })', options: [HOOK_RETURNS_A_MOCK] },
    { code: 'beforeEach(() => vi.clearAllMocks())', options: [HOOK_RETURNS_A_MOCK] },
  ],
  invalid: [
    { code: 'beforeEach(() => vi.mocked(load).mockReset())', options: [HOOK_RETURNS_A_MOCK], errors: 1 },
    { code: "beforeAll(() => vi.spyOn(console, 'warn').mockImplementation(quiet))", options: [HOOK_RETURNS_A_MOCK], errors: 1 },
  ],
})
