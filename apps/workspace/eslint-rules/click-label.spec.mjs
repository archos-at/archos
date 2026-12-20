import { RuleTester } from 'oxlint/plugins-dev'
import rule from './click-label.mjs'

const ruleTester = new RuleTester({
  eslintCompat: true,
  languageOptions: { sourceType: 'module', parserOptions: { lang: 'jsx' } },
})

ruleTester.run('click-label', rule, {
  valid: [
    `const a = <button data-attr="memory-personal-add" onClick={add} />`,
    `const a = <Button data-testid="skill-save">Save</Button>`,
    `const a = <button {...props} />`,
    `const a = <div className="x" />`,
    `const a = <a href="/app/search">Suche</a>`,
    { code: `const a = <button onClick={go} />`, filename: '/x/ui/thing.spec.tsx' },
    { code: `const a = <button onClick={go} />`, filename: '/x/tests/test-utils/sheet.tsx' },
  ],
  invalid: [
    { code: `const a = <button onClick={go} />`, errors: [{ messageId: 'unlabelled' }] },
    { code: `const a = <Button>Save</Button>`, errors: [{ messageId: 'unlabelled' }] },
    { code: `const a = <div role="button" onClick={go} />`, errors: [{ messageId: 'unlabelled' }] },
    { code: `const a = <BusyButton busy={b} />`, errors: [{ messageId: 'unlabelled' }] },
  ],
})
