
const ARRAY_CAST = /^\s*::\s*\w+\s*\[\]/
const ANY_OPEN = /\bANY\s*\(\s*$/i
const SUBSTRING_OPEN = /\bsubstring\s*\(/gi
const POSITION = /\b(?:from|for)\s+$/i
const CAST = /^\s*::/

function atSubstringPosition(before) {
  const open = [...before.matchAll(SUBSTRING_OPEN)].at(-1)
  if (!open || !POSITION.test(before)) return false
  let depth = 1
  for (const character of before.slice(open.index + open[0].length)) {
    if (character === '(') depth += 1
    if (character === ')') depth -= 1
    if (depth === 0) return false
  }
  return true
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse sql`` parameters Postgres binds as a row or a pattern' },
    schema: [],
    messages: {
      array:
        'drizzle spreads an array into ($1, $2), which Postgres reads as a row. Pass one parameter: sqlTextArray(values) from ' +
        '@/lib/db/sql-list, or sql.param([...values]) before the ::type[] cast.',
      substring:
        'substring(text from $1) with an untyped parameter is the regular-expression form and answers NULL. ' +
        'Compute the position in SQL (char_length(${prefix}::text) + 1) or cast it: ${n}::int.',
    },
  },

  create(context) {
    return {
      "TaggedTemplateExpression[tag.name='sql']"(node) {
        const { quasis, expressions } = node.quasi
        let before = ''
        expressions.forEach((expression, index) => {
          before += quasis[index].value.raw
          const after = quasis[index + 1].value.raw
          const value = ['Identifier', 'ArrayExpression'].includes(expression.type)
          const bare = value || expression.type === 'MemberExpression'
          if ((bare && ARRAY_CAST.test(after)) || (value && ANY_OPEN.test(before))) context.report({ node: expression, messageId: 'array' })
          if (atSubstringPosition(before) && !CAST.test(after)) context.report({ node: expression, messageId: 'substring' })
          before += '$'
        })
      },
    }
  },
}
