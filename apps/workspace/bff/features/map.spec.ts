// @disk-inputs: app/**, bff/**, shared/**, ui/**
/**
 * @vitest-environment node
 */
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AGENT_OPERATIONS } from '@/lib/agent-api/catalog'
import { nodesOf, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'
import { FEATURE_IDS, featureOf, lineageOf, parentOf } from './map'

const LABEL_NAMES = ['data-attr', 'data-testid', 'attr', 'testId', 'confirmTestId']

const isLabel = (node: ts.Node): node is ts.JsxAttribute | ts.PropertyAssignment =>
  (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && LABEL_NAMES.includes(node.name.getText().replaceAll("'", ''))

const labelNodes = sourcesNaming(LABEL_NAMES, process.cwd(), ['app', 'shared', 'ui']).flatMap((file) => nodesOf(parseSource(file), isLabel))
const labels = new Set(labelNodes.flatMap((node) => nodesOf(node, ts.isStringLiteralLike)).map(({ text }) => text))
const prefixes = labelNodes
  .flatMap((node) => nodesOf(node, ts.isTemplateExpression))
  .map(({ head }) => head.text)
  .filter((text) => text.endsWith('-'))

describe('the feature map', () => {
  it('names only click labels that a control in the UI carries', () => {
    const missing = FEATURE_IDS.flatMap((id) =>
      (featureOf(id).clicks ?? [])
        .filter((label) => !labels.has(label) && !prefixes.some((prefix) => label.startsWith(prefix)))
        .map((label) => `${id}: ${label}`),
    )
    expect(missing).toEqual([])
  })

  it('has an action that shows the use of each feature, or says why there is none', () => {
    const unmeasured = FEATURE_IDS.filter((id) => {
      const { uses, clicks, agentTools, gap } = featureOf(id)
      return !(uses ?? clicks ?? agentTools ?? gap)
    })
    expect(unmeasured, 'a page visit alone does not show use: add an event, a click label or a tool, or a `gap`').toEqual([])
  })

  it('lists a feature before its parts, so none is a part of itself', () => {
    const late = FEATURE_IDS.filter((id) => {
      const parent = parentOf(id)
      return parent && FEATURE_IDS.indexOf(parent) >= FEATURE_IDS.indexOf(id)
    })
    expect(late).toEqual([])
  })

  it('has a test behind each feature, none of them skipped', () => {
    const unproven = FEATURE_IDS.filter((id) => {
      const { proof } = featureOf(id)
      if (!existsSync(proof)) return true
      const calls = nodesOf(parseSource(proof), ts.isCallExpression).map(({ expression }) => expression.getText())
      return !calls.some((call) => /^(it|test)(\.each\(|$)/.test(call))
    })
    expect(unproven, 'name the spec in `proof` that fails when the feature breaks').toEqual([])
  })

  it('places each operation under one feature', () => {
    const placed = FEATURE_IDS.flatMap((id) => featureOf(id).operations ?? [])
    expect(placed.filter((name, at) => placed.indexOf(name) !== at)).toEqual([])
  })

  it('names the flag that holds each of its operations', () => {
    const flagOf = new Map<string, string | undefined>(AGENT_OPERATIONS.map(({ name, feature }) => [name, feature]))
    const differ = FEATURE_IDS.flatMap((id) => {
      const held: readonly string[] = lineageOf(id).flatMap((each) => featureOf(each).flags ?? [])
      return (featureOf(id).operations ?? []).flatMap((name) => {
        const flag = flagOf.get(name)
        return flag && !held.includes(flag) ? [`${name} needs ${flag}, ${id} does not name it`] : []
      })
    })
    expect(differ).toEqual([])
  })
})
