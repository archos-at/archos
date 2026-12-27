const variantsAndBase = (token) => {
  const at = token.lastIndexOf(':')
  return { variants: token.slice(0, at + 1), base: token.slice(at + 1) }
}

const reachesIntoChildren = (variants) => variants.includes('[&')

function findingFor(token) {
  const { variants, base } = variantsAndBase(token)
  if (base === 'outline-none' || base === 'outline-hidden') return 'outline'
  if (base === 'animate-none' && variants.includes('data-[state=closed]:')) return 'closedAnimation'
  return null
}

const tokensIn = (text) => text.split(/\s+/).filter(Boolean)

function classTokens(element) {
  const attribute = element.attributes.find((candidate) => candidate.type === 'JSXAttribute' && candidate.name.name === 'className')
  const tokens = []
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'Literal' && typeof node.value === 'string') tokens.push(...tokensIn(node.value))
    else if (node.type === 'TemplateElement') tokens.push(...tokensIn(node.value.cooked ?? node.value.raw ?? ''))
    for (const key of Object.keys(node)) {
      if (key === 'parent' || key === 'loc' || key === 'range') continue
      const child = node[key]
      if (Array.isArray(child)) child.forEach(visit)
      else if (child && typeof child.type === 'string') visit(child)
    }
  }
  visit(attribute?.value)
  return tokens
}

const TABLE_ROWS = new Set(['tr', 'TableRow'])
const TABLE_CELLS = new Set(['td', 'th', 'TableCell', 'TableHead'])

function enclosingCell(node) {
  for (let current = node; current; current = current.parent) {
    if (current.type !== 'JSXElement') continue
    const name = current.openingElement.name.name
    if (TABLE_CELLS.has(name)) return current.openingElement
  }
  return null
}

const capsItsWidth = (tokens) => tokens.some((token) => /^max-w-(?!full|none)/.test(variantsAndBase(token).base))
const hasOwnWidth = (tokens) => capsItsWidth(tokens) || tokens.some((token) => /^w-(?!full|auto)/.test(variantsAndBase(token).base))

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'A Tailwind class that compiles and has no effect, or another one, where it stands' },
    schema: [],
    messages: {
      outline:
        '`{{utility}}` does nothing: the global `:focus-visible` outline (app/globals.css) is unlayered and beats every utility. Delete it. Only where the control shows its focus another way (a border turning ink), write `outline-none!`.',
      closedAnimation:
        '`{{utility}}` loses to the `animate-out` under the same variant, so the exit still plays. Write `{{utility}}!`.',
      rowPseudo:
        '`{{utility}}` on a table row: Chrome lays a `tr`’s ::before/::after out as an extra cell, which takes the columns’ width. Draw the line on the cells with `TABLE_ROW_HAIRLINE` (@/components/ui/row-hairline).',
      inlineButton:
        'A `<button>` set `inline` centres its text once it wraps (the browser’s own `text-align: center`). Add `text-start`.',
      truncateInAutoTable:
        '`truncate` cannot cut inside a `table-layout: auto` table: the column grows to the whole text and the list scrolls sideways. Set `table-fixed` on the table and a width on every column but one, or cap this cell (`max-w-0`).',
    },
  },

  create(context) {
    const truncated = []
    let table = false
    let fixedTable = false
    const checkText = (node, text) => {
      for (const token of tokensIn(text)) {
        if (variantsAndBase(token).base === 'table-fixed') fixedTable = true
        const messageId = findingFor(token)
        if (messageId) context.report({ node, messageId, data: { utility: token } })
      }
    }
    return {
      Literal(node) {
        if (typeof node.value === 'string') checkText(node, node.value)
      },
      TemplateElement(node) {
        checkText(node, node.value.cooked ?? node.value.raw ?? '')
      },
      JSXOpeningElement(node) {
        const name = node.name.type === 'JSXIdentifier' ? node.name.name : null
        const tokens = classTokens(node)
        if (name === 'table' || name === 'Table') table = true
        if (TABLE_ROWS.has(name)) {
          const pseudo = tokens.find((token) => {
            const { variants } = variantsAndBase(token)
            return !reachesIntoChildren(variants) && /(?:^|:)(?:after|before):/.test(variants)
          })
          if (pseudo) context.report({ node, messageId: 'rowPseudo', data: { utility: pseudo } })
        }
        if (name === 'button' && tokens.includes('inline') && !tokens.some((token) => /^text-(?:start|left|center|end|right)$/.test(token))) {
          context.report({ node, messageId: 'inlineButton' })
        }
        if (tokens.includes('truncate')) {
          const cell = enclosingCell(node.parent)
          if (cell && !hasOwnWidth(tokens) && !capsItsWidth(classTokens(cell))) truncated.push(node)
        }
      },
      'Program:exit'() {
        if (!table || fixedTable) return
        for (const node of truncated) context.report({ node, messageId: 'truncateInAutoTable' })
      },
    }
  },
}
