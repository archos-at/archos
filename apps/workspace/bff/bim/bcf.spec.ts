/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { buildComplianceBcf, type BcfModelRef } from './bcf'
import { readZipEntries } from '@/test-utils/read-zip'
import type { BimConfirmedReadings } from './rule-confirmations'

const MODEL: BcfModelRef = {
  id: 'model-3',
  filename: 'Haus-A_V3.ifc',
  ifcProjectGlobalId: '0Yl3Uz1Kv9wxKQ8bqZ3aB1',
  updatedAt: new Date('2026-05-04T09:30:15.400Z'),
}

function result(overrides: Partial<BimConfirmedReadings> = {}): BimConfirmedReadings {
  return {
    ruleId: 'oib2-fire-resistance-load-bearing',
    titleDe: 'Tragende Bauteile: Feuerwiderstand',
    read: 1,
    unread: 2,
    readings: [
      {
        reading: 'Feuerwiderstand REI 30',
        value: 'REI 30',
        total: 1,
        elements: [{ globalId: '2O2Fr$t4X7Zf8NOew3FLKU', name: 'Aussenwand Nord', storeyName: 'EG' }],
      },
    ],
    unknowns: [
      { globalId: '1kTvXnbbzCWw8lcMd1dR4o', name: 'Innenwand 12', storeyName: 'OG1', reading: 'Kein Feuerwiderstand am Bauteil hinterlegt' },
      { globalId: '0RSwXnbbzCWw8lcMd1dR9z', name: null, storeyName: null, reading: 'Kein Feuerwiderstand am Bauteil hinterlegt' },
    ],
    truncated: false,
    missing: [{ path: 'Pset_WallCommon.FireRating', elements: 2 }],
    confirmation: null,
    confirmationStale: false,
    ...overrides,
  }
}

const build = (results: BimConfirmedReadings[], projectId = 'project-1'): ReturnType<typeof buildComplianceBcf> =>
  buildComplianceBcf({
    projectId,
    projectName: 'Wohnhaus Grüngasse',
    model: MODEL,
    results,
    author: 'planer@example.at',
  })

describe('buildComplianceBcf', () => {
  it('writes a BCF 2.1 archive with one topic folder per subject with missing values', () => {
    const export_ = build([result()])
    const files = readZipEntries(export_.bytes)
    const paths = [...files.keys()]

    expect(export_.topics).toBe(1)
    expect(paths[0]).toBe('bcf.version')
    expect(files.get('bcf.version')).toContain('VersionId="2.1"')
    expect(paths.filter((path) => path.endsWith('/markup.bcf'))).toHaveLength(1)
    const folder = paths[1].replace(/\/$/, '')
    expect(folder).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    const markup = files.get(`${folder}/markup.bcf`)
    expect(markup).toContain(`<Topic Guid="${folder}"`)
    const viewpoint = /<Viewpoint>(.+)<\/Viewpoint>/.exec(markup ?? '')?.[1]
    expect(paths.filter((path) => path.endsWith('.bcfv'))).toEqual([`${folder}/${viewpoint}`])
  })

  it('keeps the topic guid stable across revisions of the same project', () => {
    const rev3 = [...readZipEntries(build([result()]).bytes).keys()][1]
    const rev4 = [
      ...readZipEntries(
        buildComplianceBcf({
          projectId: 'project-1',
          projectName: 'Wohnhaus Grüngasse',
          model: { ...MODEL, id: 'model-4', filename: 'Haus-A_V4.ifc' },
          results: [result({ read: 3 })],
          author: 'planer@example.at',
        }).bytes
      ).keys(),
    ][1]

    expect(rev4).toBe(rev3)
  })

  it('gives two projects different topic guids for the same rule', () => {
    const a = [...readZipEntries(build([result()], 'project-1').bytes).keys()][1]
    const b = [...readZipEntries(build([result()], 'project-2').bytes).keys()][1]

    expect(a).not.toBe(b)
  })

  it('gives two models of one project different guids for the same rule', () => {
    const guidsOf = (filename: string) => {
      const { bytes } = buildComplianceBcf({
        projectId: 'project-1',
        projectName: 'Wohnhaus Grüngasse',
        model: { ...MODEL, filename },
        results: [result()],
        author: 'planer@example.at',
      })
      const markup = [...readZipEntries(bytes).entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''
      return [...markup.matchAll(/Guid="([^"]+)"/g)].map((match) => match[1])
    }

    const houseA = guidsOf('Haus-A_V3.ifc')
    expect(houseA).toHaveLength(2)
    expect(guidsOf('Haus-B_V3.ifc').filter((guid) => houseA.includes(guid))).toEqual([])
    expect(guidsOf('Haus-A_V4.ifc')).toEqual(houseA)
  })

  it('selects the elements without a value, and none that has one', () => {
    const files = readZipEntries(build([result()]).bytes)
    const viewpoint = [...files.entries()].find(([path]) => path.endsWith('.bcfv'))?.[1] ?? ''
    const ids = [...viewpoint.matchAll(/IfcGuid="([^"]+)"/g)].map((match) => match[1])

    expect(ids).toEqual(['1kTvXnbbzCWw8lcMd1dR4o', '0RSwXnbbzCWw8lcMd1dR9z'])
    expect(viewpoint).toContain('<Visibility DefaultVisibility="true" />')
  })

  it('says what is missing, and that this is no verdict', () => {
    const files = readZipEntries(build([result()]).bytes)
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('TopicType="Request"')
    expect(markup).toContain('<Priority>Normal</Priority>')
    expect(markup).toContain('Tragende Bauteile: Feuerwiderstand (Angabe fehlt)')
    expect(markup).toContain('Revision: Haus-A_V3.ifc (2026-05-04)')
    expect(markup).toContain('1 Bauteile mit Wert, 2 ohne Wert im Modell.')
    expect(markup).toContain('- Pset_WallCommon.FireRating (2 Bauteile)')
    expect(markup).toContain('- 0RSwXnbbzCWw8lcMd1dR9z: Kein Feuerwiderstand am Bauteil hinterlegt')
    expect(markup).toContain('Ob eine Anforderung erfüllt ist, steht hier nicht.')
    expect(markup).not.toContain('Aussenwand Nord')
  })

  it('escapes XML rather than emitting a file no reader can parse', () => {
    const files = readZipEntries(
      build([
        result({
          titleDe: 'Wand "A" & <B>',
          unknowns: [
            {
              globalId: '3aB9Kz1Uv7wxKQ8bqZ3aB2',
              name: 'Trennwand <EG> & "Flur"',
              storeyName: null,
              reading: "0,80 m < 0,90 m 'gefordert'",
            },
          ],
        }),
      ]).bytes
    )
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('Wand &quot;A&quot; &amp; &lt;B&gt;')
    expect(markup).toContain('Trennwand &lt;EG&gt; &amp; &quot;Flur&quot;')
    expect(markup).toContain('&apos;gefordert&apos;')
    expect(markup).not.toMatch(/<B>/)
  })

  it('strips control characters XML cannot represent at all', () => {
    const files = readZipEntries(
      build([
        result({
          unknowns: [
            {
              globalId: '3aB9Kz1Uv7wxKQ8bqZ3aB2',
              name: 'Wand\u0000\u000b12',
              storeyName: null,
              reading: 'REI 30',
            },
          ],
        }),
      ]).bytes
    )
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('- Wand12: REI 30')
    expect(markup).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/)
  })

  it('closes a topic a current confirmation covers and carries the note as a comment', () => {
    const files = readZipEntries(
      build([
        result({
          confirmation: {
            ruleId: 'oib2-fire-resistance-load-bearing',
            modelId: 'model-3',
            confirmedBy: 'brandschutz@example.at',
            note: 'Gutachten Kraus vom 12.03. liegt vor',
            confirmedAt: '2026-05-05T08:00:00.000Z',
          },
          confirmationStale: false,
        }),
      ]).bytes
    )
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('TopicStatus="Closed"')
    expect(markup).toContain('<Author>brandschutz@example.at</Author>')
    expect(markup).toContain('<Date>2026-05-05T08:00:00Z</Date>')
    expect(markup).toContain('Gutachten Kraus vom 12.03. liegt vor')
    expect(markup).not.toContain('ANDERE Modellrevision')
  })

  it('leaves a topic open when the confirmation was made about another revision', () => {
    const files = readZipEntries(
      build([
        result({
          confirmation: {
            ruleId: 'oib2-fire-resistance-load-bearing',
            modelId: 'model-2',
            confirmedBy: 'brandschutz@example.at',
            note: null,
            confirmedAt: '2026-01-05T08:00:00.000Z',
          },
          confirmationStale: true,
        }),
      ]).bytes
    )
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('TopicStatus="Open"')
    expect(markup).toContain('ANDERE Modellrevision')
  })

  it('says the remainder is a floor when the rows were capped', () => {
    const files = readZipEntries(build([result({ unread: 41, truncated: true })]).bytes)
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('mindestens 39 weitere')
  })

  it('lists at most twelve elements in a topic, and counts the rest', () => {
    const unknowns = Array.from({ length: 15 }, (_, index) => ({
      globalId: `2O2Fr$t4X7Zf8NOew3FLK${index}`,
      name: `Wand ${index}`,
      storeyName: 'EG',
      reading: 'Kein Feuerwiderstand am Bauteil hinterlegt',
    }))
    const files = readZipEntries(
      build([result({ unread: 15, unknowns })]).bytes
    )
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''
    const description = markup.slice(markup.indexOf('<Description>'), markup.indexOf('</Description>'))

    expect(description.match(/- Wand /g)).toHaveLength(12)
    expect(markup).toContain('… 3 weitere')
  })

  it('skips a subject without gaps and one without elements', () => {
    const export_ = build([
      result({ ruleId: 'complete', unread: 0, unknowns: [], missing: [] }),
      result({ ruleId: 'empty', read: 0, unread: 0, readings: [], unknowns: [], missing: [] }),
    ])

    expect(export_.topics).toBe(0)
    expect([...readZipEntries(export_.bytes).keys()]).toEqual(['bcf.version'])
  })

  it('omits the viewpoint when it can name no element', () => {
    const files = readZipEntries(
      build([result({ unknowns: [] })]).bytes
    )
    const markup = [...files.entries()].find(([path]) => path.endsWith('markup.bcf'))?.[1] ?? ''

    expect([...files.keys()].some((path) => path.endsWith('.bcfv'))).toBe(false)
    expect(markup).not.toContain('<Viewpoints')
  })

  it('omits IfcProject rather than writing an empty Guid', () => {
    const files = readZipEntries(
      buildComplianceBcf({
        projectId: 'project-1',
        projectName: 'Wohnhaus',
        model: { ...MODEL, ifcProjectGlobalId: null },
        results: [result()],
        author: 'planer@example.at',
      }).bytes
    )
    const markup = [...files.entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).not.toContain('IfcProject=')
    expect(markup).toContain('<File isExternal="true">')
  })

  it('selects only ids a CAD can resolve', () => {
    const files = readZipEntries(
      build([
        result({
          unknowns: [
            { globalId: '1kTvXnbbzCWw8lcMd1dR4o', name: 'Innenwand 12', storeyName: null, reading: 'kein FireRating' },
            {
              globalId: 'express:4211',
              name: 'Ohne GlobalId',
              storeyName: null,
              reading: 'kein FireRating',
            },
          ],
        }),
      ]).bytes
    )
    const viewpoint = [...files.entries()].find(([p]) => p.endsWith('.bcfv'))?.[1] ?? ''
    const markup = [...files.entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(viewpoint).not.toContain('express:4211')
    expect([...viewpoint.matchAll(/IfcGuid="([^"]+)"/g)].map((m) => m[1])).toEqual(['1kTvXnbbzCWw8lcMd1dR4o'])
    expect(markup).toContain('Ohne GlobalId')
  })

  it('spells an Austrian project name instead of punching holes in it', () => {
    const named = (projectName: string) =>
      buildComplianceBcf({
        projectId: 'project-1',
        projectName,
        model: MODEL,
        results: [result()],
        author: 'planer@example.at',
      }).filename

    expect(named('Beispielstraße 14')).toBe('compliance-checks-Beispielstrasse-14-2026-05-04.bcfzip')
    expect(named('Grünanger Höfe')).toBe('compliance-checks-Gruenanger-Hoefe-2026-05-04.bcfzip')
    expect(named('ÖBB Ärztezentrum')).toBe('compliance-checks-OeBB-Aerztezentrum-2026-05-04.bcfzip')
    expect(named('Grünanger'.normalize('NFD'))).toBe('compliance-checks-Gruenanger-2026-05-04.bcfzip')
    expect(named('Rezidence Dvořák')).toBe('compliance-checks-Rezidence-Dvorak-2026-05-04.bcfzip')
    expect(named('日本橋')).toBe('compliance-checks-project-2026-05-04.bcfzip')
    expect(named('Øresund Łódź')).toBe('compliance-checks-Oeresund-Lodz-2026-05-04.bcfzip')
  })
})
