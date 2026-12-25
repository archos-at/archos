import generated from './answer-shapes.generated.json'
import { type AgentOperation, type VariantRoutes, isShelfRoutes, shelvesOf } from './operation'

const SHAPES: Readonly<Record<string, readonly string[]>> = generated

const LINKED = 'A row with an id may also carry url?: string, its page in the app.'

const OPENED = 'A type shown as {…} opens with describe-operation and field set to its name.'

function shapeOfRoute(route: AgentOperation): string | undefined {
  const lines = SHAPES[route.name]
  if (!lines) return undefined
  const closed = lines.some((line) => line.includes(' {…}'))
  return [...lines, ...(closed ? [OPENED] : []), ...(route.links ? [LINKED] : [])].join('\n')
}

function typeOfRoute(route: AgentOperation, type: string): string | undefined {
  return SHAPES[`${route.name}#${type}`]?.join('\n')
}

function acrossShelves(routes: VariantRoutes, textOf: (route: AgentOperation) => string | undefined): string | undefined {
  if (!isShelfRoutes(routes)) return textOf(routes)
  const shelves = shelvesOf(routes).flatMap(([shelf, route]) => {
    const text = textOf(route)
    return text ? [{ shelf, text }] : []
  })
  if (new Set(shelves.map(({ text }) => text)).size <= 1) return shelves[0]?.text
  return shelves.map(({ shelf, text }) => `shelf ${shelf}:\n${text}`).join('\n')
}

/** What a script-run call of this operation resolves to, as `answer-shapes.spec.ts` reads it from the route. */
export function answerShapeOf(routes: VariantRoutes): string | undefined {
  return acrossShelves(routes, shapeOfRoute)
}

/** The definition of a type the answer shape shows as `{…}`. */
export function answerTypeOf(routes: VariantRoutes, type: string): string | undefined {
  return acrossShelves(routes, (route) => typeOfRoute(route, type))
}
