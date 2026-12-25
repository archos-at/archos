// @disk-inputs: app/api/**, ui/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { exportedNames, lineOf, nodesOf, parseSource, parseSourceText, productionSources, sourcesNaming, ts } from '@/test-utils/source-ast'

const ANY = '\u0000'
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

type Route = { pattern: RegExp; methods: ReadonlySet<string> }
type Request = { path: string; method: string; line: number }

function routeOf(file: string, methods: Iterable<string>): Route {
  const segments = file.replace(/^app/, '').replace(/\/route\.ts$/, '').split('/')
  const pattern = segments.map((segment) => {
    if (segment.startsWith('[...') || segment.startsWith('[[...')) return '.+'
    if (segment.startsWith('[')) return '[^/]+'
    return `(?:${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${ANY})${ANY}?`
  })
  return { pattern: new RegExp(`^${pattern.join('/')}$`), methods: new Set([...methods].filter((name) => METHODS.has(name))) }
}

function declarationIn(scope: ts.Node, name: string): ts.Expression | undefined {
  for (let node: ts.Node | undefined = scope; node; node = node.parent) {
    if (!ts.isBlock(node) && !ts.isSourceFile(node)) continue
    for (const statement of node.statements) {
      if (!ts.isVariableStatement(statement)) continue
      for (const declared of statement.declarationList.declarations) {
        if (ts.isIdentifier(declared.name) && declared.name.text === name) return declared.initializer
      }
    }
  }
  return undefined
}

function textOf(node: ts.Expression, depth = 0): string {
  if (depth > 5) return ANY
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => textOf(span.expression, depth + 1) + span.literal.text).join('')
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return textOf(node.left, depth + 1) + textOf(node.right, depth + 1)
  }
  if (ts.isIdentifier(node)) {
    const declared = declarationIn(node, node.text)
    return declared ? textOf(declared, depth + 1) : ANY
  }
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const declared = declarationIn(node, node.expression.text)
    if (declared && ts.isArrowFunction(declared) && !ts.isBlock(declared.body)) return textOf(declared.body, depth + 1)
  }
  return ANY
}

function methodOf(options: ts.Expression | undefined): string | null {
  if (!options) return 'GET'
  if (!ts.isObjectLiteralExpression(options) || options.properties.some(ts.isSpreadAssignment)) return null
  const method = options.properties.find((property) => property.name && ts.isIdentifier(property.name) && property.name.text === 'method')
  if (!method) return 'GET'
  return ts.isPropertyAssignment(method) && ts.isStringLiteralLike(method.initializer) ? method.initializer.text : null
}

function requestsIn(source: ts.SourceFile): Request[] {
  return nodesOf(source, ts.isCallExpression).flatMap((call): Request[] => {
    if (!ts.isIdentifier(call.expression) || !call.arguments[0]) return []
    const path = textOf(call.arguments[0]).split(/[?#]/)[0]!
    if (!path.startsWith('/api/')) return []
    const method = methodOf(call.arguments[1])
    const stated = call.expression.text === 'fetch' || (method !== null && method !== 'GET')
    return [{ path, method: stated ? (method ?? ANY) : ANY, line: lineOf(call) }]
  })
}

function unanswered(request: Request, routes: readonly Route[]): string | null {
  const reached = routes.filter((route) => route.pattern.test(request.path))
  if (reached.length === 0) return 'no route has this path'
  if (request.method === ANY || reached.some((route) => route.methods.has(request.method))) return null
  return `no ${request.method} on this path`
}

const ROUTES = productionSources(process.cwd(), ['app/api'])
  .filter((file) => /^app\/api\/.*\/route\.ts$/.test(file))
  .map((file) => routeOf(file, exportedNames(parseSource(file))))
const CLIENTS = sourcesNaming(['api'], process.cwd(), ['ui'])
const REQUESTS = CLIENTS.flatMap((file) => requestsIn(parseSource(file)).map((request) => ({ ...request, file })))

describe('every request the UI sends has a route that answers it', () => {
  it('finds the requests and the routes', () => {
    expect(ROUTES.length).toBeGreaterThan(200)
    expect(REQUESTS.length).toBeGreaterThan(250)
  })

  it('names a path that exists, with a method that path exports', () => {
    const broken = REQUESTS.flatMap((request) => {
      const reason = unanswered(request, ROUTES)
      return reason ? [`${request.file}:${request.line} ${request.method} ${request.path.replaceAll(ANY, '…')}: ${reason}`] : []
    })
    expect(broken).toEqual([])
  })

  it('refuses a misspelt path and a method the route lacks', () => {
    const routes = [routeOf('app/api/projects/[id]/people/[personId]/route.ts', ['PATCH', 'DELETE'])]
    const source = (path: string, method: string) =>
      requestsIn(parseSourceText(`const base = (id) => \`/api/projects/\${id}\`\nfetch(\`\${base(p)}/${path}/\${q}\`, { method: '${method}' })`))[0]!

    expect(unanswered(source('people', 'DELETE'), routes)).toBeNull()
    expect(unanswered(source('persons', 'DELETE'), routes)).toBe('no route has this path')
    expect(unanswered(source('people', 'PUT'), routes)).toBe('no PUT on this path')
  })
})
