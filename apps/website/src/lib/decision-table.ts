export type Scalar = number | string | boolean
export type Value = Scalar | readonly Scalar[]
export type Facts = Readonly<Record<string, Value | undefined>>
export type Expression = Scalar | readonly Scalar[] | { readonly [operator: string]: unknown }

export interface DecisionTable {
  rows: readonly { id: string; when: Expression; then: string }[]
  otherwise: { then: string }
}

type Outcome = Value | undefined

const isExpression = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function lookUp(name: string, facts: Facts, element: Scalar | undefined): Outcome {
  return name === '' ? element : facts[name]
}

function every(outcomes: readonly Outcome[]): boolean | undefined {
  if (outcomes.includes(false)) return false
  return outcomes.includes(undefined) ? undefined : true
}

function not(outcome: Outcome): boolean | undefined {
  return outcome === undefined ? undefined : !outcome
}

const COMPARISONS: Record<string, (left: Value, right: Value) => boolean> = {
  '===': (left, right) => left === right,
  '!==': (left, right) => left !== right,
  '<=': (left, right) => left <= right,
  '>': (left, right) => left > right,
  in: (left, right) => Array.isArray(right) && right.includes(left as Scalar),
}

export function evaluate(expression: unknown, facts: Facts, element?: Scalar): Outcome {
  if (!isExpression(expression)) return expression as Value
  const [operator, raw] = Object.entries(expression)[0]
  const args: readonly unknown[] = Array.isArray(raw) ? raw : [raw]
  if (operator === 'var') return lookUp(String(args[0]), facts, element)
  if (operator === 'all') {
    const list = evaluate(args[0], facts, element)
    if (list === undefined) return undefined
    return every((list as readonly Scalar[]).map((item) => evaluate(args[1], facts, item)))
  }
  const outcomes = args.map((arg) => evaluate(arg, facts, element))
  if (operator === 'and') return every(outcomes)
  if (operator === 'or') return not(every(outcomes.map(not)))
  if (operator === '!') return not(outcomes[0])
  const compare = COMPARISONS[operator]
  if (!compare) throw new Error(`the decision table uses ${operator}, which this page cannot evaluate`)
  const [left, right] = outcomes
  return left === undefined || right === undefined ? undefined : compare(left, right)
}

export function decide(table: DecisionTable, facts: Facts): string | undefined {
  for (const row of table.rows) {
    const outcome = evaluate(row.when, facts)
    if (outcome === undefined) return undefined
    if (outcome) return row.then
  }
  return table.otherwise.then
}

function variablesOf(expression: unknown): string[] {
  if (Array.isArray(expression)) return expression.flatMap(variablesOf)
  if (!isExpression(expression)) return []
  const [operator, raw] = Object.entries(expression)[0]
  if (operator === 'var') return raw === '' ? [] : [String(raw)]
  return variablesOf(raw)
}

export interface Criterion {
  key: string
  limit: number | undefined
  met: boolean | undefined
}

export function criteria(when: Expression, facts: Facts): Criterion[] {
  const parts = isExpression(when) && Array.isArray(when.and) ? when.and : [when]
  return parts.map((part: unknown) => {
    const operands = isExpression(part) ? Object.values(part)[0] : undefined
    const limit = Array.isArray(operands) ? operands.find((operand): operand is number => typeof operand === 'number') : undefined
    return {
      key: [...new Set(variablesOf(part))].sort().join('+'),
      limit,
      met: evaluate(part, facts) as boolean | undefined,
    }
  })
}
