// oxlint's RuleTester refuses Bun (`rawTransferRuntimeSupported` in oxlint/dist/plugins-dev.js),
// so the rule specs run on `node --test`, whose describe and it return a promise its runner awaits.
import { describe as suite, it as test } from 'node:test'
import { RuleTester } from 'oxlint/plugins-dev'

export const describe = (text, method) => void suite(text, method)
export const it = (text, method) => void test(text, method)
RuleTester.describe = describe
RuleTester.it = it
RuleTester.itOnly = (text, method) => void test.only(text, method)

export { RuleTester }
