import ts from 'typescript-api'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { SOURCE_DIRS, srcKey, srcPath } from '@/test-utils/source-tree'
import type { DownloadLogKind } from './kinds'

type Disposition =
  | { logged: readonly DownloadLogKind[] }
  | {
      servesPerson?: true
      exempt: string
    }

export const OBJECT_READERS: Record<string, Disposition> = {
  'lib/documents/document-delivery.ts::getDocumentDownload': { logged: ['download'] },
  'lib/documents/document-delivery.ts::getDocumentPreview': { logged: ['preview'] },
  'lib/documents/document-delivery.ts::streamDocumentFile': { logged: ['preview', 'pdf'] },
  'lib/documents/document-delivery.ts::streamOriginalFile': { logged: ['download'] },
  'lib/documents/document-delivery.ts::getDocumentTextPreview': { logged: ['text'] },
  'lib/documents/document-html-view.ts::viewDocumentHtml': { logged: ['preview'] },
  'lib/documents/page-picture.ts::storedPagePicture': { logged: ['preview'] },
  'lib/documents/page-picture.ts::basePagePicture': {
    servesPerson: true,
    exempt:
      'a page of a base-knowledge file, released to every office of a country and no document of the office, on the terms of the base corpus file route, which records nothing.',
  },
  'lib/documents/version-content.ts::readVersionContent': { logged: ['version'] },
  'lib/documents/version-content.ts::streamVersionFile': { logged: ['version'] },
  'lib/plan-drawings/export.ts::exportPlanDrawings': { logged: ['download'] },
  'lib/plan-drawings/export.ts::pagesOf': { exempt: 'a private helper of exportPlanDrawings, which records the download before the PDF leaves.' },
  'lib/pages/service.ts::readWikiPage': { logged: ['version'] },
  'lib/bim/model-service.ts::getModelSource': { logged: ['model'] },
  'lib/bim/model-service.ts::getModelShapePart': { logged: ['model'] },
  'lib/document-design/import/material.ts::storedDocument': { logged: ['download'] },
  'lib/documents/document-delivery.ts::thumbnailOf': {
    servesPerson: true,
    exempt:
      'the file service’s small JPEG of the first page, not the file. streamDocumentImage asks it for the signed URL getDocumentThumbnail handed a member who may read the document, once the document passed screening. It does not hand over the document, and a thumbnail on every card would fill the log with who scrolled past what.',
  },
  'lib/documents/document-delivery.ts::modelPictureOf': {
    servesPerson: true,
    exempt:
      'the small picture of a building model that the server drew, not the model: the thumbnail of an IFC file, served on the terms of thumbnailOf.',
  },
  'lib/pages/shown-opening.ts::shownOpening': {
    servesPerson: true,
    exempt:
      'the first lines of a page, which its card draws small: the thumbnail of a page, handed out by getDocumentThumbnail on the terms of thumbnailOf.',
  },
  'lib/pages/working-copy.ts::storedText': {
    exempt:
      'reads a page’s text for the server: to change it, to check it before it becomes current, to follow its marks. A person receives a page’s text only from readWikiPage, which records it; a save that came too late answers the newer text through readWikiPage too.',
  },
  'lib/annotations/standing-quotes.ts::shownTextOf': {
    exempt: 'reads a text document to tell whether quoted words still stand in it, for a caller who read the document through getAccessibleDocument; answers yes or no, never the text.',
  },
  'lib/documents/document-delivery.ts::originalImageOf': {
    servesPerson: true,
    exempt:
      'an uploaded image for streamDocumentImage: the Next image optimizer fetches it with no session, so there is no person to name. The signed URL it checks is minted by getDocumentPreview, which records the open (a download of the original goes through getDocumentDownload).',
  },
  'lib/documents/document-delivery.ts::streamPagesOf': {
    servesPerson: true,
    exempt:
      'the page stream two callers share (a PDF, a PDF form, or a picture as its own page), each having decided the right to it. streamDocumentFile, a member’s read, hands it the callback that records the hand-over (pdf, or preview for a picture) before the bytes leave. guestFile, a review guest’s read of the one sheet their link opens (ADR-0214), records nothing: the log names a member by their WorkOS id and a guest has none.',
  },
  'lib/documents/version-content.ts::storedBytes': {
    exempt:
      'a private helper; its callers are pinned in PINNED_HELPERS (the person-facing ones record, the agent-facing one serves the agent).',
  },
  'lib/files/blobs.ts::readBlob': {
    exempt:
      'the one read of a file that is kept beside the documents (a held mail, a photo, a snapshot, a model’s source). A caller that reads through it is classified here in its own right.',
  },
  'lib/bim/model-shape-store.ts::modelShape': {
    exempt: 'reads the model’s kept shape, or makes it from the IFC, for getModelShapePart, which records the hand-over.',
  },
  'lib/bim/service.ts::uploadedModel': {
    exempt: 'server-side IFC extraction reads the upload to build the model; nothing is handed to a person.',
  },
  'lib/cad/export-service.ts::consumeExport': {
    exempt: 'the check reads the export its own person asked for and keeps only the findings; the file is deleted afterwards.',
  },
  'lib/file-server/browse.ts::browseServer': { logged: ['text', 'pdf', 'beginning'] },
  'lib/file-server/transfer.ts::readServerFile': { logged: ['download', 'pdf'] },
  'lib/file-server/transfer.ts::stageServerFile': { logged: ['text'] },
  'lib/file-server/keep-service.ts::keepHeld': { logged: ['copy'] },
  'lib/file-server/save-service.ts::saveToServer': { logged: ['download'] },
  'lib/file-server/program-service.ts::handOutFile': {
    exempt:
      'the office’s own server fetches the document a member just saved to it; saveToServer asked getAccessibleDocument and recorded it as a download before the server was told of it.',
  },
  'lib/bim/service.ts::readModelSource': {
    exempt: 'reads the model’s IFC as its extraction read it, to measure the model on the server; nothing is handed to a person.',
  },
  'lib/annotations/bcf-source.ts::bcfBytesOf': {
    exempt:
      'reads a BCF document of the model’s own project, after getAccessibleDocument, to bring its topics onto the model; the server parses it and nobody receives the file.',
  },
  'lib/documents/stored-copy.ts::storedFileOf': {
    exempt:
      'reads a project norm’s own bytes to file them into the office shelf, whose upload screens and stores them again, to read its cover page for the values the offer shows (only those values are kept); nobody receives them. design-system-import reads a stored document through it too, from storedDocument, which asks getAccessibleDocument first and records the download.',
  },
  'lib/documents/upload-links.ts::linkedUploadFile': {
    exempt:
      'reads back the bytes a person’s own agent PUT through their upload link, only from that person’s upload home, to file them through the shelf’s upload, which screens and stores them again; nobody receives them.',
  },
  'lib/inbound-mail/staging.ts::readStagedObject': {
    exempt:
      'reads a held mail’s staged objects (its raw message, `read.json`, an attachment) and a filed message’s original (ADR-0137): never a document. A person receives such bytes only through the held-attachment and the two original routes, each audited in its own trail (`inbound_mail.part_read`, `inbound_mail.original_read`, `mail_thread.original_read`), scanned before they leave; filed, an attachment is a document, logged when a person opens it.',
  },
  'lib/inbound-mail/staging.ts::readStagedObjectIfHeld': {
    exempt:
      'reads a held mail’s attachment or its `read.json` for the filing job, which files the attachment as a document through the shelf’s upload; a file that is gone reads as nothing. Nobody receives the bytes.',
  },
  'lib/agent-api/script-run-link.ts::linkRunFile': {
    exempt:
      'a file a code-mode script just made, staged under the caller’s own upload home and signed back to that caller for an hour. It is no office document and was never filed, so no one’s access to a document is handed over; once filed through document-upload it is a document like any other and its reads are logged.',
  },
  'lib/documents/run-file-rendition.ts::renderRunFile': {
    exempt:
      'the same staged file linkRunFile signs, shown back to the caller who made it (its upload home and live link are checked first) so their agent can look at it. It is no office document and was never filed, so no one’s access to a document is handed over.',
  },
  'lib/annotation-photos/service.ts::photoBytesResponse': {
    exempt:
      'a photo someone attached to a review item, handed to a member who may read the document (annotationPhotoResponse) or to the review guest who may see the item (guestAnnotationPhotoResponse); it is no document, so the document access log has no row to record it against.',
  },
  'lib/annotations/viewpoint-service.ts::snapshotBytes': {
    exempt:
      'the snapshot of a view someone set on a model, read for a member who may read the document (viewpointSnapshotResponse) or written into the BCF file they export; a picture of the screen, not the model file, so the document access log has no row to record it against.',
  },
  'lib/product-feedback/image-service.ts::feedbackImageResponse': {
    exempt:
      'a screenshot the member put into their own feedback, handed to them, their office admin or platform staff; it is no project document, so the document access log has no row to record it against.',
  },
  'lib/documents/zip-archive/service.ts::zipEntryOf': { logged: ['download'] },
  'lib/documents/zip-archive/service.ts::streamZipDownload': {
    servesPerson: true,
    exempt:
      'streams the ZIP the person asked for, which the file service packs; each document in it was released by zipEntryOf, which asked getAccessibleDocument and recorded it as a download before the file service was asked.',
  },
}

function sourceFiles(dir?: string, found: string[] = []): string[] {
  if (!dir) return SOURCE_DIRS.flatMap((root) => sourceFiles(join(process.cwd(), root)))
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (path === join(process.cwd(), 'app', 'dev')) continue
      sourceFiles(path, found)
    } else if (/\.tsx?$/.test(entry.name) && !/\.(spec|test|fixtures)\.tsx?$/.test(entry.name)) {
      found.push(path)
    }
  }
  return found
}

export interface TopLevelFunction {
  key: string
  name: string
  file: string
  identifiers: Set<string>
  callsRecord: boolean
  recordedKinds: string[]
  buildsObjectRead: boolean
  calls: ResolvedCall[]
}

interface ResolvedCall {
  target: string
  conditional: boolean
  discarded: () => boolean
}

function topLevelFunctions(file: string): TopLevelFunction[] {
  const source = parsed(srcKey(file))
  return source ? functionsInSource(source) : []
}

const moduleFiles = new Map<string, string>()
function moduleFile(fromRel: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith('@/')) base = specifier.slice(2)
  else if (specifier.startsWith('.')) base = join(fromRel, '..', specifier).replace(/\\/g, '/')
  else return null
  const known = moduleFiles.get(base)
  if (known !== undefined) return known
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
  const file = candidates.find((candidate) => /\.tsx?$/.test(candidate) && existsSync(srcPath(candidate))) ?? `${base}.ts`
  moduleFiles.set(base, file)
  return file
}

const parsedSources = new Map<string, ts.SourceFile | null>()
function parsed(rel: string): ts.SourceFile | null {
  if (!parsedSources.has(rel)) {
    const path = srcPath(rel)
    const text = existsSync(path) ? readFileSync(path, 'utf8') : null
    parsedSources.set(rel, text === null ? null : ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true))
  }
  return parsedSources.get(rel) ?? null
}

function isDefaultExport(statement: ts.Statement): boolean {
  if (ts.isExportAssignment(statement)) return !statement.isExportEquals
  if (!ts.isFunctionDeclaration(statement) && !ts.isClassDeclaration(statement)) return false
  return (ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Default) !== 0
}

const namesDeclared = new WeakMap<ts.SourceFile, ReadonlySet<string>>()
function declaredNames(source: ts.SourceFile): ReadonlySet<string> {
  const known = namesDeclared.get(source)
  if (known) return known
  const names = new Set<string>()
  namesDeclared.set(source, names)
  for (const statement of source.statements) {
    if (isDefaultExport(statement)) names.add('default')
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) names.add(statement.name.text)
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) names.add(declaration.name.getText())
  }
  return names
}

function declarationOf(rel: string, name: string, seen = new Set<string>()): string {
  const source = parsed(rel)
  if (!source || seen.has(rel) || declaredNames(source).has(name)) return `${rel}::${name}`
  seen.add(rel)
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier) continue
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue
    const target = moduleFile(rel, statement.moduleSpecifier.text)
    const clause = statement.exportClause
    if (!target) continue
    if (!clause) {
      const found = declarationOf(target, name, seen)
      const declaring = parsed(found.split('::')[0])
      if (declaring && declaredNames(declaring).has(name)) return found
    } else if (ts.isNamedExports(clause)) {
      const spec = clause.elements.find((element) => element.name.text === name)
      if (spec) return declarationOf(target, (spec.propertyName ?? spec.name).text, seen)
    }
  }
  return `${rel}::${name}`
}

function importBindings(rel: string, source: ts.SourceFile): Map<string, string> {
  const bindings = new Map<string, string>()
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const target = moduleFile(rel, statement.moduleSpecifier.text)
    const clause = statement.importClause
    if (target && clause?.name) bindings.set(clause.name.text, declarationOf(target, 'default'))
    const named = clause?.namedBindings
    if (!target || !named) continue
    if (ts.isNamespaceImport(named)) {
      bindings.set(named.name.text, `ns:${target}`)
      continue
    }
    for (const element of named.elements) {
      bindings.set(element.name.text, declarationOf(target, (element.propertyName ?? element.name).text))
    }
  }
  return bindings
}

const SHORT_CIRCUIT = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
])

function branches(parent: ts.Node, child: ts.Node): boolean {
  if (ts.isIfStatement(parent)) return child !== parent.expression
  if (ts.isConditionalExpression(parent)) return child !== parent.condition
  if (ts.isBinaryExpression(parent)) return SHORT_CIRCUIT.has(parent.operatorToken.kind) && child === parent.right
  if (ts.isTryStatement(parent)) return parent.catchClause !== undefined && child === parent.tryBlock
  return ts.isCaseClause(parent) || ts.isDefaultClause(parent) || ts.isCatchClause(parent) || ts.isIterationStatement(parent, false)
}

function transparent(node: ts.Node): boolean {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAwaitExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
}

const UNREAD_METHOD = '[computed]'

function accessedMethod(access: ts.Node, on: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(access) && access.expression === on) return access.name.text
  if (!ts.isElementAccessExpression(access) || access.expression !== on) return null
  return ts.isStringLiteralLike(access.argumentExpression) ? access.argumentExpression.text : UNREAD_METHOD
}

interface ChainEnd {
  end: ts.Node
  swallowed: boolean
  settled: boolean
}

function promiseChain(start: ts.Node): ChainEnd {
  let node = start
  let settled = false
  for (;;) {
    while (transparent(node.parent)) {
      settled ||= ts.isAwaitExpression(node.parent)
      node = node.parent
    }
    if (settled) return { end: node, swallowed: false, settled }
    const parent = node.parent
    if (ts.isArrayLiteralExpression(parent)) {
      const combinator = parent.parent
      const all =
        ts.isCallExpression(combinator) && combinator.arguments[0] === parent && combinator.expression.getText() === 'Promise.all'
      if (!all) return { end: node, swallowed: true, settled }
      node = combinator
      continue
    }
    const method = accessedMethod(parent, node)
    if (method === 'catch' || method === UNREAD_METHOD) return { end: node, swallowed: true, settled }
    const chained = parent.parent
    if ((method !== 'then' && method !== 'finally') || !ts.isCallExpression(chained) || chained.expression !== parent) {
      return { end: node, swallowed: false, settled }
    }
    if (method === 'then' && chained.arguments.length > 1) return { end: node, swallowed: true, settled }
    node = chained
  }
}

function resultDiscarded(call: ts.CallExpression, root: ts.Node): boolean {
  const { end, swallowed, settled } = promiseChain(call)
  if (swallowed) return true
  const parent = end.parent
  if (ts.isExpressionStatement(parent) || ts.isVoidExpression(parent)) return true
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.CommaToken) return parent.left === end
  if (!ts.isVariableDeclaration(parent) || parent.initializer !== end) return false
  if (!bindingNames(parent.name).some((name) => readsOf(root, name).length > 0)) return true
  return !settled && ts.isIdentifier(parent.name) && swallowedThrough(root, parent.name, new Set())
}

function swallowedThrough(root: ts.Node, declared: ts.Identifier, seen: Set<string>): boolean {
  seen.add(declared.text)
  return readsOf(root, declared).some((read) => {
    const { end, swallowed, settled } = promiseChain(read)
    if (swallowed) return true
    const parent = end.parent
    if (settled || !ts.isVariableDeclaration(parent) || parent.initializer !== end || !ts.isIdentifier(parent.name)) return false
    return !seen.has(parent.name.text) && swallowedThrough(root, parent.name, seen)
  })
}

function bindingNames(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name]
  return name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : bindingNames(element.name)))
}

function readsOf(root: ts.Node, declared: ts.Identifier): ts.Identifier[] {
  const found: ts.Identifier[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node !== declared && node.text === declared.text) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return found
}

function propertyKey(name: ts.PropertyName): string {
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteralLike(name)) return name.text
  return name.getText()
}

function accessorPrefix(member: ts.Node): string {
  if (ts.isGetAccessorDeclaration(member)) return 'get '
  if (ts.isSetAccessorDeclaration(member)) return 'set '
  return ''
}

function bodiless(member: ts.ClassElement): boolean {
  const bodied =
    ts.isMethodDeclaration(member) ||
    ts.isConstructorDeclaration(member) ||
    ts.isGetAccessorDeclaration(member) ||
    ts.isSetAccessorDeclaration(member)
  return bodied && member.body === undefined
}

function onClass(member: ts.ClassElement): boolean {
  if (ts.isClassStaticBlockDeclaration(member)) return true
  return ts.canHaveModifiers(member) && (ts.getModifiers(member) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)
}

interface Unit {
  name: string
  node: ts.Node
  thisPrefix?: string
  root?: ts.Node
}

function unwrapped(expression: ts.Expression): ts.Expression {
  let node = expression
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    node = node.expression
  }
  return node
}

function unitsOfValue(
  name: string,
  node: ts.Node,
  value: ts.Expression | undefined,
  around?: string,
  receiver?: string
): Unit[] {
  const inner = value === undefined ? undefined : unwrapped(value)
  if (inner && ts.isClassExpression(inner)) return classUnits(name, inner)
  if (inner && ts.isObjectLiteralExpression(inner)) return objectUnits(name, inner, around)
  const fn = inner && ts.isFunctionLike(inner) ? inner : undefined
  const thisPrefix = fn && !ts.isArrowFunction(fn) ? receiver : around
  return [{ name, node, ...(thisPrefix === undefined ? {} : { thisPrefix }), ...(fn ? { root: fn } : {}) }]
}

function classUnits(className: string, declaration: ts.ClassLikeDeclaration): Unit[] {
  return declaration.members.flatMap((member): Unit[] => {
    if (ts.isIndexSignatureDeclaration(member) || bodiless(member)) return []
    const thisPrefix = onClass(member) ? `${className}.static ` : `${className}.`
    if (ts.isClassStaticBlockDeclaration(member)) {
      const line = member.getSourceFile().getLineAndCharacterOfPosition(member.getStart()).line + 1
      return [{ name: `${className}.(static block, line ${line})`, node: member, thisPrefix }]
    }
    const name = ts.isConstructorDeclaration(member) ? 'constructor' : member.name && propertyKey(member.name)
    if (!name) return []
    const key = `${thisPrefix}${accessorPrefix(member)}${name}`
    if (ts.isPropertyDeclaration(member)) return unitsOfValue(key, member, member.initializer, thisPrefix, thisPrefix)
    return [{ name: key, node: member, thisPrefix, ...(ts.isFunctionLike(member) ? { root: member } : {}) }]
  })
}

function objectUnits(owner: string, literal: ts.ObjectLiteralExpression, around?: string): Unit[] {
  const thisAround = around === undefined ? {} : { thisPrefix: around }
  return literal.properties.flatMap((property): Unit[] => {
    if (ts.isSpreadAssignment(property)) {
      const { line, character } = property.getSourceFile().getLineAndCharacterOfPosition(property.getStart())
      return [{ name: `${owner}.(spread, line ${line + 1}, column ${character + 1})`, node: property, ...thisAround }]
    }
    if (ts.isShorthandPropertyAssignment(property)) return []
    const key = `${owner}.${accessorPrefix(property)}${propertyKey(property.name)}`
    if (ts.isPropertyAssignment(property)) return unitsOfValue(key, property, property.initializer, around, `${owner}.`)
    return [{ name: key, node: property, thisPrefix: `${owner}.`, root: property }]
  })
}

function unitsOf(source: ts.SourceFile, statement: ts.Statement): Unit[] {
  if (ts.isFunctionDeclaration(statement)) {
    if (!statement.body) return []
    return [{ name: statement.name?.text ?? 'default', node: statement, root: statement }]
  }
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      unitsOfValue(declaration.name.getText(), declaration, declaration.initializer)
    )
  }
  if (ts.isClassDeclaration(statement)) return classUnits(statement.name?.text ?? 'default', statement)
  if (ts.isExportAssignment(statement)) return unitsOfValue('default', statement, statement.expression)
  if (
    ts.isImportDeclaration(statement) ||
    ts.isImportEqualsDeclaration(statement) ||
    ts.isExportDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEmptyStatement(statement)
  ) {
    return []
  }
  const line = source.getLineAndCharacterOfPosition(statement.getStart()).line + 1
  return [{ name: `(top level, line ${line})`, node: statement }]
}

const RECORDERS = new Set(['recordDocumentAccess', 'recordServerFileAccess'])

const FILE_SERVICE_READS = new Set([
  ...['bytes', 'link', 'thumbnail', 'picture', 'zip'].map((call) => `lib/files/client.ts::files.${call}`),
  'lib/files/blobs.ts::readBlob',
])

export function functionsInSource(source: ts.SourceFile): TopLevelFunction[] {
  const rel = source.fileName
  const locals = declaredNames(source)
  const imports = importBindings(rel, source)
  const resolve = (expression: ts.Expression, thisPrefix: string | undefined): string | null => {
    if (ts.isIdentifier(expression)) {
      if (locals.has(expression.text)) return `${rel}::${expression.text}`
      return imports.get(expression.text) ?? expression.text
    }
    if (!ts.isPropertyAccessExpression(expression)) return null
    if (thisPrefix && expression.expression.kind === ts.SyntaxKind.ThisKeyword) return `${rel}::${thisPrefix}${expression.name.text}`
    const owner = ts.isIdentifier(expression.expression) ? imports.get(expression.expression.text) : undefined
    if (owner?.startsWith('ns:')) return declarationOf(owner.slice(3), expression.name.text)
    if (owner && !locals.has(expression.expression.getText())) return `${owner}.${expression.name.text}`
    return `?.${expression.name.text}`
  }
  const found: TopLevelFunction[] = []
  for (const unit of source.statements.flatMap((statement) => unitsOf(source, statement))) {
    const { name, thisPrefix } = unit
    const fn: TopLevelFunction = {
      key: `${rel}::${name}`,
      name,
      file: rel,
      identifiers: new Set(),
      callsRecord: false,
      recordedKinds: [],
      buildsObjectRead: false,
      calls: [],
    }
    const ordered: Array<ResolvedCall & { end: number }> = []
    const visit = (node: ts.Node, conditional: boolean): void => {
      if (ts.isIdentifier(node)) fn.identifiers.add(node.text)
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const target = resolve(node.expression, thisPrefix)
        const optional = ts.isCallExpression(node) && node.questionDotToken !== undefined
        const discarded = () => ts.isCallExpression(node) && resultDiscarded(node, unit.node)
        if (target) ordered.push({ end: node.getEnd(), target, conditional: conditional || optional, discarded })
        if (target && FILE_SERVICE_READS.has(target)) fn.buildsObjectRead = true
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText()
        if (RECORDERS.has(callee)) {
          fn.callsRecord = true
          const kind = node.arguments[2]
          if (kind && ts.isStringLiteralLike(kind)) fn.recordedKinds.push(kind.text)
        }
      }
      const callback = ts.isFunctionLike(node) && node !== unit.root
      ts.forEachChild(node, (child) => visit(child, conditional || callback || branches(node, child)))
    }
    visit(unit.node, false)
    fn.calls = ordered
      .sort((a, b) => a.end - b.end)
      .map(({ target, conditional, discarded }) => ({ target, conditional, discarded }))
    found.push(fn)
  }
  return found
}

/** A document is asked for itself, a file on the office’s server through the folders linked to the project. */
const ACCESS_CHECKS = new Set(['lib/documents/access.ts::getAccessibleDocument', 'lib/file-server/reach.ts::requireMounted'])
const BYTE_STEPS = new Set([...[...RECORDERS].map((recorder) => `lib/download-log/service.ts::${recorder}`), ...FILE_SERVICE_READS])

export function accessCheckedFirst(functions: readonly TopLevelFunction[]): Set<string> {
  const keys = new Set<string>()
  const shared = new Set<string>()
  for (const { key } of functions) (keys.has(key) ? shared : keys).add(key)
  if (shared.size > 0) throw new Error(`Two units share a key, so a check in one would cover the other: ${[...shared].join(', ')}`)
  const reads = new Set(functions.filter((fn) => fn.buildsObjectRead || fn.callsRecord).map((fn) => fn.key))
  for (let grew = true; grew; ) {
    grew = false
    for (const fn of functions) {
      if (reads.has(fn.key) || !fn.calls.some(({ target }) => target !== fn.key && reads.has(target))) continue
      reads.add(fn.key)
      grew = true
    }
  }
  const checked = new Set<string>()
  const asks = (call: ResolvedCall): boolean =>
    !call.conditional && (ACCESS_CHECKS.has(call.target) || checked.has(call.target)) && !call.discarded()
  for (let grew = true; grew; ) {
    grew = false
    for (const fn of functions) {
      if (checked.has(fn.key)) continue
      const first = fn.calls.find(
        (call) => call.target !== fn.key && (asks(call) || BYTE_STEPS.has(call.target) || reads.has(call.target))
      )
      if (!first || !asks(first)) continue
      checked.add(fn.key)
      grew = true
    }
  }
  return checked
}

const LOG_MODULE = 'lib/download-log/'

export const FILES = sourceFiles()
const ALL_FUNCTIONS = FILES.flatMap(topLevelFunctions)
export const CALLERS = ALL_FUNCTIONS.filter((fn) => !fn.file.startsWith(LOG_MODULE))
export const ROUTE_FILES = FILES.filter((file) => /[\\/]app[\\/]api[\\/].*route\.ts$/.test(file))
