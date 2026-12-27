// @disk-inputs: package.json, node_modules/@workos-inc/widgets/dist/esm/widgets/users-management/*.js
/**
 * @vitest-environment node
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript-api'
import { describe, expect, it } from 'vitest'
import { organizationCopy } from '@/i18n/namespaces/organization'

const BOX = join(process.cwd(), 'node_modules/@workos-inc/widgets/dist/esm/widgets/users-management')
const MENU = '⋯'

const shownLabels = (file: string): string[] => {
  const source = ts.createSourceFile(file, readFileSync(join(BOX, file), 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const labels: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'defaultMessage' && ts.isStringLiteralLike(node.initializer)) {
      labels.push(node.initializer.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return labels
}

const labelsInTheBox = (): Set<string> => new Set(readdirSync(BOX).filter((file) => file.endsWith('.js')).flatMap(shownLabels))

const quoted = (sentence: string): string[] => [...sentence.matchAll(/[„“]([^“”]+)[“”]/g)].map(([, words]) => words)

describe('the sentence above the box of the sign-in service where people are removed', () => {
  it.each(Object.entries(organizationCopy.messages))('quotes in %s only buttons the box really has, and the one to remove someone', (_locale, dictionary) => {
    const sentence = dictionary.members.description
    const labels = quoted(sentence).filter((label) => label !== MENU)
    expect(quoted(sentence)).toContain(MENU)
    expect(labels).toEqual(expect.arrayContaining(['Remove user', 'Remove', 'Cancel']))
    const box = labelsInTheBox()
    expect(labels.filter((label) => !box.has(label))).toEqual([])
  })

  it.each(Object.entries(organizationCopy.messages))('names no service by its brand in %s', (_locale, dictionary) => {
    expect(dictionary.members.description).not.toMatch(/WorkOS/i)
  })
})
