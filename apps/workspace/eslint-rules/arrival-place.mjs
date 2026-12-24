const PLACES = new Set(['Arrival', 'HeightArrival', 'AnimatePresence', 'PresentRows', 'PresentChips'])

const ANNOUNCED = new Set(['Alert', 'FieldError'])

const WINDOW = /(?:Dialog|Sheet|Drawer)$/

const WINDOW_ROOTS = new Set(['Dialog', 'Sheet'])

const TRIGGERS = new Set(['DialogTrigger', 'SheetTrigger'])

const nameOf = (element) => (element.openingElement?.name.type === 'JSXIdentifier' ? element.openingElement.name.name : null)

const attribute = (element, name) =>
  element.openingElement.attributes.find((candidate) => candidate.type === 'JSXAttribute' && candidate.name.name === name)

const literal = (attr) => (attr?.value?.type === 'Literal' ? attr.value.value : null)

const isNothing = (node) =>
  (node.type === 'Literal' && (node.value === null || node.value === false)) || (node.type === 'Identifier' && node.name === 'undefined')

/** What a `{…}` child shows only under a condition, and the condition. */
function shownWhen(expression) {
  if (expression.type === 'LogicalExpression' && expression.operator === '&&') return { condition: expression.left, shown: expression.right }
  if (expression.type !== 'ConditionalExpression') return null
  if (isNothing(expression.alternate)) return { condition: expression.test, shown: expression.consequent }
  if (isNothing(expression.consequent)) return { condition: expression.test, shown: expression.alternate }
  return null
}

/** The nearest element decides: what stands deeper in a place that plays its own child in is not played in. */
const standsIn = (node, places) => {
  let at = node.parent
  while (at && at.type !== 'JSXElement') at = at.parent
  return at !== undefined && at !== null && places.has(nameOf(at))
}

const elementsOf = (shown) => {
  if (shown?.type === 'JSXElement') return [shown]
  return shown?.type === 'JSXFragment' ? shown.children.flatMap(elementsOf) : []
}

const parts = (condition) =>
  condition.type === 'LogicalExpression' ? [...parts(condition.left), ...parts(condition.right)] : [condition]

const isAnnounced = (element) => {
  const name = nameOf(element) ?? ''
  if (ANNOUNCED.has(name)) return true
  const native = /^[a-z]/.test(name) && name !== 'span'
  return native && literal(attribute(element, 'role')) === 'alert' && !/(?:^|\s)arrives(?:\s|$)/.test(literal(attribute(element, 'className')) ?? '')
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'What comes and goes under a condition has a place that plays it in and out' },
    schema: [],
    messages: {
      announced:
        'This pushes what stands below it down in one frame, and pulls it up in one when it goes. Put the condition in an `<Arrival>` from `@/components/motion/height-arrival`; in a row or on a sheet, where nothing moves, give it the class `arrives`.',
      window:
        'This window is taken away in the frame it closes, so its exit never plays. Mount it with `<WhileOpen value={…}>{(value, open) => …}</WhileOpen>` from `@/components/ui/while-open`.',
      panel:
        'The panel is taken out of its window in the frame the window closes, so its exit never plays. Mount the window with `<WhileOpen value={…}>{(value, open) => …}</WhileOpen>` from `@/components/ui/while-open`, or put the condition inside its `DialogContent` or `SheetContent`, which keeps what it showed.',
    },
  },

  create(context) {
    const source = context.sourceCode ?? context.getSourceCode()
    return {
      JSXExpressionContainer(node) {
        if (node.parent?.type !== 'JSXElement' && node.parent?.type !== 'JSXFragment') return
        const { condition, shown } = shownWhen(node.expression) ?? {}
        if (!standsIn(node, PLACES)) {
          for (const element of elementsOf(shown).filter(isAnnounced)) context.report({ node: element.openingElement, messageId: 'announced' })
        }
        if (shown?.type !== 'JSXElement') return
        if (WINDOW_ROOTS.has(nameOf(node.parent)) && attribute(node.parent, 'open') && !TRIGGERS.has(nameOf(shown))) context.report({ node: shown.openingElement, messageId: 'panel' })
        const open = WINDOW.test(nameOf(shown) ?? '') ? attribute(shown, 'open') : null
        if (!open) return
        const value = open.value?.type === 'JSXExpressionContainer' ? source.getText(open.value.expression) : 'true'
        if (value === 'true' || parts(condition).some((part) => source.getText(part) === value)) {
          context.report({ node: shown.openingElement, messageId: 'window' })
        }
      },
    }
  },
}
