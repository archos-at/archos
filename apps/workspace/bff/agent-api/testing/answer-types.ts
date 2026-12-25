import { join, relative } from 'node:path'
import ts from 'typescript-api'
import type { AgentOperation } from '../operation'

export type Shape =
  | { readonly kind: 'word'; readonly word: 'string' | 'number' | 'boolean' | 'null' | 'unknown' | 'nothing' }
  | { readonly kind: 'literal'; readonly value: string }
  | { readonly kind: 'array'; readonly of: Shape }
  | { readonly kind: 'tuple'; readonly items: readonly Shape[] }
  | { readonly kind: 'dictionary'; readonly of: Shape }
  | { readonly kind: 'record'; readonly name: string | null; readonly fields: readonly Field[] }
  | { readonly kind: 'union'; readonly members: readonly Shape[] }
  | { readonly kind: 'again'; readonly name: string }

export interface Field {
  readonly name: string
  readonly optional: boolean
  readonly shape: Shape
}

const DEEPEST = 6

const UNNAMED = new Set(['__type', '__object', 'Object', 'Array', 'ReadonlyArray', 'Pick', 'Omit', 'Partial', 'Required', 'Readonly', 'Record', 'Exclude', 'Extract', 'NonNullable', 'Awaited', 'ReturnType'])

const word = (of: Extract<Shape, { kind: 'word' }>['word']): Shape => ({ kind: 'word', word: of })

const UNKNOWN = word('unknown')
const NOTHING = word('nothing')

function keyOf(shape: Shape): string {
  return JSON.stringify(shape)
}

/** Code point order, so nothing depends on the machine's locale or on the order the compiler met two types in. */
const inOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const fieldOrder = (a: Field, b: Field): number => Number(b.name === 'id') - Number(a.name === 'id') || inOrder(a.name, b.name)

export function unionOf(members: readonly Shape[]): Shape {
  const flat = members.flatMap((member) => (member.kind === 'union' ? member.members : [member]))
  const unique = [...new Map(flat.map((member) => [keyOf(member), member])).values()]
  if (unique.some((member) => member.kind === 'word' && member.word === 'unknown')) return UNKNOWN
  const ordered = [...unique].sort((a, b) => inOrder(keyOf(a), keyOf(b)))
  const literals = ordered.filter((member) => member.kind === 'literal')
  const rest = ordered.filter((member) => member.kind !== 'literal')
  const nulls = rest.filter((member) => member.kind === 'word' && member.word === 'null')
  const others = rest.filter((member) => !nulls.includes(member))
  const sorted = [...literals, ...others.filter((member) => !(member.kind === 'word' && member.word === 'nothing')), ...nulls]
  if (sorted.length === 0) return NOTHING
  return sorted.length === 1 ? (sorted[0] as Shape) : { kind: 'union', members: sorted }
}

class Reader {
  private readonly open = new Set<ts.Type>()

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly at: ts.Node,
  ) {}

  /** The shape of a value of this type after `JSON.stringify` and `JSON.parse`. */
  read(type: ts.Type, depth = 0): Shape {
    const { checker } = this
    const flags = type.flags
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) return UNKNOWN
    if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Never | ts.TypeFlags.ESSymbolLike)) return NOTHING
    if (flags & ts.TypeFlags.Null) return word('null')
    if (flags & ts.TypeFlags.StringLiteral) return { kind: 'literal', value: JSON.stringify((type as ts.StringLiteralType).value) }
    if (flags & ts.TypeFlags.NumberLiteral) return { kind: 'literal', value: String((type as ts.NumberLiteralType).value) }
    if (flags & ts.TypeFlags.StringLike) return word('string')
    if (flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike)) return word('number')
    if (flags & ts.TypeFlags.BooleanLike) return word('boolean')
    if (type.isUnion()) {
      const members = type.types.map((member) => this.read(member, depth))
      const booleans = new Set(members.flatMap((m) => (m.kind === 'word' && m.word === 'boolean' ? [m] : [])))
      return unionOf(booleans.size > 0 ? [...members.filter((m) => !booleans.has(m as never)), word('boolean')] : members)
    }
    if (type.isIntersection() && type.types.some((member) => member.flags & ts.TypeFlags.StringLike)) return word('string')
    if (type.isIntersection() && type.types.some((member) => member.flags & ts.TypeFlags.NumberLike)) return word('number')
    return this.object(type, depth, checker)
  }

  private object(type: ts.Type, depth: number, checker: ts.TypeChecker): Shape {
    const name = this.nameOf(type)
    if (name === 'Date') return word('string')
    const toJson = type.getProperty('toJSON')
    if (toJson) {
      const [signature] = checker.getTypeOfSymbolAtLocation(toJson, this.at).getCallSignatures()
      if (signature) return this.read(checker.getReturnTypeOfSignature(signature), depth)
    }
    if (name === 'Map' || name === 'Set') return { kind: 'record', name: null, fields: [] }
    if (checker.isTupleType(type)) {
      return { kind: 'tuple', items: checker.getTypeArguments(type as ts.TypeReference).map((item) => this.read(item, depth + 1)) }
    }
    if (checker.isArrayType(type)) {
      const [item] = checker.getTypeArguments(type as ts.TypeReference)
      return { kind: 'array', of: item ? this.read(item, depth) : UNKNOWN }
    }
    if (type.getCallSignatures().length > 0) return NOTHING
    if (this.open.has(type) || depth >= DEEPEST) return name ? { kind: 'again', name } : UNKNOWN
    this.open.add(type)
    try {
      const properties = checker.getPropertiesOfType(type)
      const index = checker.getIndexTypeOfType(type, ts.IndexKind.String)
      if (properties.length === 0 && index) return { kind: 'dictionary', of: this.read(index, depth + 1) }
      const fields = properties.flatMap((property): Field[] => {
        if (property.name.startsWith('__@')) return []
        const declared = checker.getTypeOfSymbolAtLocation(property, this.at)
        const shape = this.read(declared, depth + 1)
        if (shape.kind === 'word' && shape.word === 'nothing') return []
        const optional =
          (property.flags & ts.SymbolFlags.Optional) !== 0 ||
          (declared.isUnion() && declared.types.some((member) => member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)))
        return [{ name: property.name, optional, shape }]
      })
      return { kind: 'record', name, fields: fields.sort(fieldOrder) }
    } finally {
      this.open.delete(type)
    }
  }

  private nameOf(type: ts.Type): string | null {
    const name = type.aliasSymbol?.name ?? type.getSymbol()?.name
    return name && !UNNAMED.has(name) && /^[A-Z]\w*$/.test(name) ? name : null
  }
}

const JSON_RESPONSE = /^(?:Next)?Response\.json$/
const REDIRECT_RESPONSE = /^(?:Next)?Response\.redirect$/
const RESPONSE = /^(?:Next)?Response$/

function isRefusalStatus(init: ts.Expression | undefined): boolean {
  if (!init || !ts.isObjectLiteralExpression(init)) return false
  return init.properties.some(
    (property) =>
      ts.isPropertyAssignment(property) &&
      property.name.getText() === 'status' &&
      ts.isNumericLiteral(property.initializer) &&
      Number(property.initializer.text) >= 300,
  )
}

type Sent = { readonly json: ts.Expression } | { readonly as: Shape }

const REDIRECTED: Shape = {
  kind: 'record',
  name: null,
  fields: [
    { name: 'location', optional: false, shape: word('string') },
    { name: 'redirect', optional: false, shape: { kind: 'literal', value: 'true' } },
  ],
}

function sentBy(body: ts.Node): Sent[] {
  const sent: Sent[] = []
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && JSON_RESPONSE.test(node.expression.getText())) {
      const [value, init] = node.arguments
      if (value && !isRefusalStatus(init)) sent.push({ json: value })
    }
    if (ts.isCallExpression(node) && REDIRECT_RESPONSE.test(node.expression.getText())) sent.push({ as: REDIRECTED })
    if (ts.isNewExpression(node) && RESPONSE.test(node.expression.getText())) {
      const [value, init] = node.arguments ?? []
      if (value && !isRefusalStatus(init)) {
        if (value.kind === ts.SyntaxKind.NullKeyword) sent.push({ as: word('null') })
        else if (ts.isCallExpression(value) && value.expression.getText() === 'JSON.stringify' && value.arguments[0]) sent.push({ json: value.arguments[0] })
        else if (/['"]text\//.test(init?.getText() ?? '')) sent.push({ as: word('string') })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(body)
  return sent
}

function isResponse(type: ts.Type): boolean {
  const name = type.getSymbol()?.name
  return name === 'Response' || name === 'NextResponse'
}

function answeredBy(checker: ts.TypeChecker, handler: ts.Expression): Shape {
  const [signature] = checker.getTypeAtLocation(handler).getCallSignatures()
  if (!signature) return UNKNOWN
  const answered = checker.getReturnTypeOfSignature(signature)
  const resolved = checker.getAwaitedType(answered) ?? answered
  const members = resolved.isUnion() ? resolved.types : [resolved]
  const reader = new Reader(checker, handler)
  const values = members.filter((member) => !isResponse(member))
  const sent = (values.length < members.length ? sentBy(handler) : []).map((each) => {
    if ('as' in each) return each.as
    const type = checker.getTypeAtLocation(each.json)
    return reader.read(checker.getAwaitedType(type) ?? type)
  })
  // A handler that returns nothing answers 204, which the door reads as null.
  const returned = values.map((member) => {
    const shape = reader.read(member)
    return shape.kind === 'word' && shape.word === 'nothing' ? word('null') : shape
  })
  if (returned.length + sent.length === 0) return UNKNOWN
  return unionOf([...returned, ...sent])
}

function handlerOf(source: ts.SourceFile, method: string): ts.Expression | null {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      const initializer = declaration.initializer
      if (declaration.name.getText() !== method || !initializer) continue
      return ts.isCallExpression(initializer) ? (initializer.arguments[0] ?? null) : initializer
    }
  }
  return null
}

export function routeFileOf(root: string, path: string): string {
  return join(root, 'app', path, 'route.ts')
}

export function programFor(root: string, files: readonly string[], host?: (options: ts.CompilerOptions) => ts.CompilerHost): ts.Program {
  const config = ts.getParsedCommandLineOfConfigFile(join(root, 'tsconfig.json'), {}, { ...ts.sys, readDirectory: () => [], onUnRecoverableConfigFileDiagnostic: () => undefined })
  if (!config) throw new Error(`no tsconfig.json under ${root}`)
  const options = { ...config.options, noEmit: true, incremental: false }
  return ts.createProgram({ rootNames: [...files], options, host: host?.(options) })
}

export type RouteOfOperation = Pick<AgentOperation, 'name' | 'method' | 'path'>

export function answerShapes(root: string, routes: readonly RouteOfOperation[], program?: ts.Program): ReadonlyMap<string, Shape> {
  const files = [...new Set(routes.map((route) => routeFileOf(root, route.path)))].sort()
  const compiled = program ?? programFor(root, files)
  const checker = compiled.getTypeChecker()
  const byRoute = [...routes].sort((a, b) => `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`))
  return new Map(
    byRoute.map((route) => {
      const file = routeFileOf(root, route.path)
      const source = compiled.getSourceFile(file)
      if (!source) throw new Error(`${relative(root, file)} of ${route.name} is not part of the program`)
      const handler = handlerOf(source, route.method)
      if (!handler) throw new Error(`${relative(root, file)} exports no ${route.method} for ${route.name}`)
      return [route.name, answeredBy(checker, handler)]
    }),
  )
}
