// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { describe, expect, it } from 'vitest'
import { importsOf, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'

const EDITOR = '@excalidraw/excalidraw'
const CANVAS = 'sketch-canvas'
const RENDERER = 'sketch-render'
const PLAN_CANVAS = 'plan-canvas'
const PLAN_RENDERER = 'plan-render'

const modules = sourcesNaming([EDITOR, CANVAS, RENDERER, PLAN_CANVAS, PLAN_RENDERER]).map((file) => ({ file, edges: importsOf(parseSource(file)) }))

const isStatic = (edge: { node: ts.Node }): boolean =>
  !ts.isCallExpression(edge.node) || edge.node.expression.kind !== ts.SyntaxKind.ImportKeyword

describe('the sketch editor stays out of the chat bundle', () => {
  it('imports @excalidraw/excalidraw from the canvases and the renderers only', () => {
    const importers = modules
      .filter(({ edges }) =>
        edges.some(
          (edge) =>
            isStatic(edge) &&
            (edge.specifier === EDITOR || edge.specifier.startsWith(`${EDITOR}/`))
        )
      )
      .map(({ file }) => file)
    expect(importers.sort()).toEqual([
      'ui/features/diagrams/sketch/plan-canvas.tsx',
      'ui/features/diagrams/sketch/plan-render.ts',
      'ui/features/diagrams/sketch/sketch-canvas.tsx',
      'ui/features/diagrams/sketch/sketch-render.ts',
    ])
  })

  it.each([
    [PLAN_CANVAS, [], ['shared/components/PlanDrawing/plan-drawing.tsx']],
    [PLAN_RENDERER, ['ui/features/diagrams/sketch/plan-canvas.tsx'], ['shared/components/PlanDrawing/plan-drawing.tsx']],
    [CANVAS, [], ['shared/components/SketchDrawing/sketch-drawing.tsx', 'ui/features/diagrams/sketch/sketch-dialog.tsx']],
    [RENDERER, [], ['ui/features/diagrams/components/sketch-figure.tsx']],
  ])('reaches %s statically only from %j, and through a dynamic import only from %j', (module, beside, importers) => {
    const statics = modules
      .filter(({ edges }) => edges.some((edge) => isStatic(edge) && !edge.typeOnly && edge.specifier.endsWith(module)))
      .map(({ file }) => file)
    expect(statics).toEqual(beside)
    const dynamics = modules
      .filter(({ edges }) => edges.some((edge) => !isStatic(edge) && edge.specifier.endsWith(module)))
      .map(({ file }) => file)
    expect(dynamics.sort()).toEqual(importers)
  })
})
