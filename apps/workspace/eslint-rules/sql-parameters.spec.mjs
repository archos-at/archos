import { RuleTester } from './rule-tester.mjs'
import rule from './sql-parameters.mjs'

const ruleTester = new RuleTester({
  eslintCompat: true,
  languageOptions: { sourceType: 'module', parserOptions: { lang: 'ts' } },
})

ruleTester.run('sql-parameters', rule, {
  valid: [
    'sql`x = ANY(${sqlTextArray(ids)})`',
    'sql`x = ANY(${sql.param([...ids])}::uuid[])`',
    "sql`${`{${ids.join(',')}}`}::uuid[]`",
    'sql`${newPath} || substring(${folders.path} from char_length(${oldPath}::text) + 1)`',
    'sql`substring(f.path from ${n}::int)`',
    'sql`SELECT substring(f.path from 3) FROM t WHERE id = ${id}`',
    'sql`SELECT substring(name, 1, 3) FROM ${table}`',
    'sql`${id}::uuid = ANY(${meetings.documentIds})`',
    'tx`x = ANY(${ids}::uuid[])`',
  ],
  invalid: [
    { code: 'sql`x = ANY(${ids}::uuid[])`', errors: [{ messageId: 'array' }] },
    { code: 'sql`x = ANY(${ids})`', errors: [{ messageId: 'array' }] },
    { code: 'sql`SELECT ${[a, b]}::text[]`', errors: [{ messageId: 'array' }] },
    { code: 'sql`SET path = ${home.newPath} || substring(f.path from ${root.path.length + 1}), x = 1`', errors: [{ messageId: 'substring' }] },
  ],
})
