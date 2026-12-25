// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import postcss, { type Rule, type Root } from 'postcss'
import { describe, expect, it } from 'vitest'
import { exportedNames, parseSource, ts, sourcesNaming } from '@/test-utils/source-ast'

const CLASS_SEPARATORS = [' ', '\t', '\n', '\r']
const inTree = (path: string): boolean => path.startsWith('app/') || path.startsWith('ui/')

const parsed = new Map<string, ts.SourceFile>()

function sourceOf(path: string): ts.SourceFile {
  let file = parsed.get(path)
  if (!file) {
    file = parseSource(path)
    parsed.set(path, file)
  }
  return file
}

function declaredExports(file: ts.SourceFile): string[] {
  const values = file.statements.flatMap((statement) => {
    if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : []))
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) return [statement.name.text]
    return []
  })
  return exportedNames(file).filter((name) => values.includes(name))
}

function moduleExporting(name: string): string {
  const paths = sourcesNaming([name]).filter((path) => declaredExports(sourceOf(path)).includes(name))
  expect(paths, `one module exports ${name}`).toHaveLength(1)
  return paths[0] ?? ''
}

const textsOf = (root: ts.Node): string[] => {
  const texts: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) texts.push(node.text)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return texts
}

const splitBy = (text: string, separators: readonly string[]): string[] =>
  separators
    .reduce<string[]>((parts, separator) => parts.flatMap((part) => part.split(separator)), [text])
    .filter((part) => part !== '')

const classRunsOf = (text: string): string[] => splitBy(text, CLASS_SEPARATORS)

const classRuns = (path: string): string[][] => textsOf(sourceOf(path)).map(classRunsOf)

const classesOf = (path: string): string[] => classRuns(path).flat()

const isHoverVariant = (variant: string): boolean => {
  const [name, ...group] = variant.split('/')
  return ['hover', 'group-hover', 'peer-hover'].includes(name ?? '') && (group.length === 0 || (group.length === 1 && group[0] !== ''))
}

function hoverFill(utility: string): string | null {
  const variants = utility.split(':')
  const fill = variants.pop() ?? ''
  if (!fill.startsWith('bg-')) return null
  return variants.some(isHoverVariant) ? fill.slice('bg-'.length) : null
}

const isWordCharacter = (character: string): boolean =>
  character.toLowerCase() !== character.toUpperCase() || (character >= '0' && character <= '9') || character === '_'

const LADDER = new Set(['hover', 'transparent', 'sheet', 'sheet-hover', 'desk', 'selected', 'pressed'])
const OWN_FAMILY = ['primary', 'destructive', 'danger-subtle', 'interaction-primary-hover', 'sidebar']

const ownFamily = (fill: string): boolean =>
  OWN_FAMILY.some((family) => fill.startsWith(family) && (fill.length === family.length || !isWordCharacter(fill.charAt(family.length))))

const ALLOWED: Record<string, string> = {
  ResizableHandle: 'a 1px divider darkening to ink: a line, not a fill',
  AnswerFeedback: 'the chosen verdict is an ink disc and holds its ink under the pointer',
  Switch: 'an off switch is a track of ink at 12%, not a plane: it steps to 20%',
}

const exempt = (): Set<string> => new Set(Object.keys(ALLOWED).map(moduleExporting))

function paperBlock(root: Root, selector: ':root' | '.dark'): Map<string, string> {
  const rule = root.nodes.find(
    (node): node is Rule => node.type === 'rule' && node.selector === selector && node.nodes.some((child) => child.type === 'decl' && child.prop === '--sheet'),
  )
  const values = new Map<string, string>()
  rule?.each((child) => {
    if (child.type === 'decl') values.set(child.prop, child.value)
  })
  return values
}

const tokens = postcss.parse(readFileSync(join(process.cwd(), 'ui/styles/tokens.css'), 'utf8'))

describe('hover is one step down the ladder', () => {
  it('a hover fill is the wash, or a named step of the ladder: never a grey by another name or a fraction of one', () => {
    const exceptions = exempt()
    const offenders = sourcesNaming(['hover:', 'hover/'])
      .filter(inTree)
      .filter((path) => !exceptions.has(path))
      .flatMap((path) =>
        [...new Set(classesOf(path))]
          .filter((utility) => {
            const fill = hoverFill(utility)
            return fill !== null && !LADDER.has(fill) && !ownFamily(fill)
          })
          .map((utility) => `${path}: ${utility}`),
      )
    expect(offenders).toEqual([])
  })

  it('every exception still has its hover', () => {
    for (const name of Object.keys(ALLOWED)) {
      expect(classesOf(moduleExporting(name)).some((utility) => hoverFill(utility) !== null), name).toBe(true)
    }
  })

  it('one wash is one step: on a sheet the desk, on the desk the picked grey, on a picked row the pressed grey', () => {
    const light = paperBlock(tokens, ':root')
    const dark = paperBlock(tokens, '.dark')
    const hexIn = (layer: Map<string, string>, name: string): number[] => {
      const value = layer.get(`--${name}`)?.match(/^#([0-9a-f]{6})$/)?.[1]
      expect(value, name).toBeDefined()
      return [0, 2, 4].map((at) => parseInt((value ?? '').slice(at, at + 2), 16))
    }
    const hex = (name: string): number[] => hexIn(light, name)
    const wash = light.get('--hover')?.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/)
    expect(wash, 'the light --hover is an ink wash').not.toBeNull()
    const [red, green, blue, alpha] = (wash ?? []).slice(1).map(Number)
    const washed = (plane: number[]): number[] => plane.map((channel, at) => channel + ([red, green, blue][at] - channel) * alpha)
    for (const [plane, step] of [['sheet', 'desk'], ['desk', 'selected'], ['selected', 'pressed']]) {
      washed(hex(plane)).forEach((channel, at) => expect(Math.abs(channel - hex(step)[at]), `${plane} under the pointer is ${step}`).toBeLessThanOrEqual(2))
    }
    expect(light.get('--sheet-hover')).toBe(`color-mix(in srgb, var(--sheet) ${100 - alpha * 100}%, rgb(${red} ${green} ${blue}))`)
    // Dark: a paper-white wash, and on the desk it is the picked grey, as light's is.
    const darkWash = dark.get('--hover')?.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/)
    expect(darkWash, 'the dark --hover is a paper-white wash').not.toBeNull()
    const [darkRed, darkGreen, darkBlue, darkAlpha] = (darkWash ?? []).slice(1).map(Number)
    hexIn(dark, 'desk')
      .map((channel, at) => channel + ([darkRed, darkGreen, darkBlue][at] - channel) * darkAlpha)
      .forEach((channel, at) => expect(Math.abs(channel - hexIn(dark, 'selected')[at]), 'the dark desk under the pointer is the picked grey').toBeLessThanOrEqual(2))
    expect(dark.get('--sheet-hover')).toBe(`color-mix(in srgb, var(--sheet) ${100 - darkAlpha * 100}%, rgb(${darkRed} ${darkGreen} ${darkBlue}))`)
  })
})
