import { RuleTester } from './rule-tester.mjs'
import rule from './dead-class.mjs'

const ruleTester = new RuleTester({
  eslintCompat: true,
  languageOptions: { sourceType: 'module', parserOptions: { lang: 'jsx' } },
})

ruleTester.run('dead-class', rule, {
  valid: [
    `const a = <input className="focus-visible:border-ring outline-none!" />`,
    `const a = '[&_:is(input,textarea):focus-visible]:outline-hidden!'`,
    `const a = cn('data-[state=closed]:animate-out', skip && 'data-[state=closed]:animate-none!')`,
    `const a = <span className="motion-reduce:animate-none" />`,
    `const a = <TableRow className="group hover:bg-hover" />`,
    `const a = <tr className="[&>td]:after:bg-hairline" />`,
    `const a = <li className="relative after:h-px" />`,
    `const a = <button type="button" className="inline text-start underline">{name}</button>`,
    `const a = <button type="button" className="inline-flex">{name}</button>`,
    `const a = <table className="table-fixed"><tr><td><span className="truncate">{name}</span></td></tr></table>`,
    `const a = <TableCell className="max-w-0"><span className="block truncate">{name}</span></TableCell>`,
    `const a = <TableCell><span className="block max-w-64 truncate">{name}</span></TableCell>`,
    `const a = <p className="truncate">{name}</p>`,
    `const Row = () => <TableRow><TableCell><span className="truncate">{name}</span></TableCell></TableRow>`,
  ],
  invalid: [
    {
      code: `const a = <input type="range" className="focus-visible:outline-none focus-visible:ring-2" />`,
      errors: [{ messageId: 'outline' }],
    },
    { code: `const a = cn('rounded-md outline-hidden', open && 'x')`, errors: [{ messageId: 'outline' }] },
    { code: 'const a = `outline-none ${b}`', errors: [{ messageId: 'outline' }] },
    {
      code: `const a = cn('data-[state=closed]:animate-out', skip && 'data-[state=closed]:animate-none')`,
      errors: [{ messageId: 'closedAnimation' }],
    },
    {
      code: `const a = <TableRow className={cn('relative', 'after:absolute after:h-px')} />`,
      errors: [{ messageId: 'rowPseudo' }],
    },
    { code: `const a = <button type="button" className="inline underline">{name}</button>`, errors: [{ messageId: 'inlineButton' }] },
    {
      code: `const a = <Table><TableRow><TableCell><button className="block truncate">{name}</button></TableCell></TableRow></Table>`,
      errors: [{ messageId: 'truncateInAutoTable' }],
    },
    { code: `const a = <table><tr><td className="w-48"><span className="w-full truncate">{name}</span></td></tr></table>`, errors: [{ messageId: 'truncateInAutoTable' }] },
    { code: `const a = <table><tr><td className="truncate px-3">{name}</td></tr></table>`, errors: [{ messageId: 'truncateInAutoTable' }] },
  ],
})
