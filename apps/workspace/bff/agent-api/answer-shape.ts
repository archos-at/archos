import generated from './answer-shapes.generated.json'
import { type AgentOperation, type VariantRoutes, isShelfRoutes, shelvesOf } from './operation'

const SHAPES: Readonly<Record<string, readonly string[]>> = generated

const LINKED = 'A row with an id may also carry url?: string, its page in the app.'

function shapeOfRoute(route: AgentOperation): string | undefined {
  const lines = SHAPES[route.name]
  if (!lines) return undefined
  return [...lines, ...(route.links ? [LINKED] : [])].join('\n')
}

/** What a script-run call of this operation resolves to, as `answer-shapes.spec.ts` reads it from the route. */
export function answerShapeOf(routes: VariantRoutes): string | undefined {
  if (!isShelfRoutes(routes)) return shapeOfRoute(routes)
  const shelves = shelvesOf(routes).flatMap(([shelf, route]) => {
    const shape = shapeOfRoute(route)
    return shape ? [{ shelf, shape }] : []
  })
  if (new Set(shelves.map(({ shape }) => shape)).size <= 1) return shelves[0]?.shape
  return shelves.map(({ shelf, shape }) => `shelf ${shelf}:\n${shape}`).join('\n')
}
