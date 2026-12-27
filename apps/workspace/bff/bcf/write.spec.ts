// @disk-inputs: tests/fixtures/bcf-2.1/markup.xsd, tests/fixtures/bcf-2.1/project.xsd, tests/fixtures/bcf-2.1/version.xsd, tests/fixtures/bcf-2.1/visinfo.xsd, tests/fixtures/bcf-3.0/**
/**
 * @vitest-environment node
 */

import { readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateXML } from 'xmllint-wasm'
import { readZipEntries } from '@/test-utils/read-zip'
import { BCF_WRITE_VERSIONS, type BcfDocument, type BcfTopic, type BcfViewpoint, type BcfWriteVersion } from './model'
import { readBcf } from './read'
import { markupXml, visinfoXml, writeBcf, xsDateTime } from './write'

const TOPIC = '5b1a2c3d-0000-4000-8000-000000000001'
const ORTHO_TOPIC = '5b1a2c3d-0000-4000-8000-000000000002'
const VIEWPOINT = '5b1a2c3d-0000-4000-8000-0000000000a1'
const SECOND_VIEWPOINT = '5b1a2c3d-0000-4000-8000-0000000000a2'
const ORTHO_VIEWPOINT = '5b1a2c3d-0000-4000-8000-0000000000a3'
const REPLY = '5b1a2c3d-0000-4000-8000-0000000000b1'
const VIEW_ONLY_REPLY = '5b1a2c3d-0000-4000-8000-0000000000b2'
const RELATED = '5b1a2c3d-0000-4000-8000-0000000000c1'
const WALL = '2O2Fr$t4X7Zf8NOew3FLKU'
const BEAM = '1kTvXnbbzCWw8lcMd1dR4o'
const SLAB = '0RSwXnbbzCWw8lcMd1dR9z'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8])
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const XSD = resolve(__dirname, '../../tests/fixtures')

function topic(overrides: Partial<BcfTopic> = {}): BcfTopic {
  return {
    guid: TOPIC,
    title: 'Auflager fehlt & "EG" <Unterzug>',
    description: 'Unterzug & Stützen "EG": Auflager nicht ausgebildet.\nGrundlage: OIB 4, Punkt 2.1',
    topicType: 'Defect',
    topicStatus: 'Open',
    priority: 'High',
    labels: ['Tragwerk', 'EG'],
    assignedTo: 'max@example.at',
    dueDate: '2026-11-06',
    stage: 'Einreichplanung',
    serverAssignedId: '4',
    creationDate: new Date('2026-10-29T08:15:30.000Z'),
    creationAuthor: 'anna@example.at',
    modifiedDate: new Date('2026-10-30T07:00:00.000Z'),
    modifiedAuthor: 'max@example.at',
    files: [{ ifcProject: '0Yl3Uz1Kv9wxKQ8bqZ3aB1', filename: 'Haus-A_V3.ifc', date: new Date('2026-10-28T10:00:00.000Z') }],
    relatedTopics: [RELATED],
    comments: [
      {
        guid: REPLY,
        date: new Date('2026-10-29T09:00:00.000Z'),
        author: 'max@example.at',
        text: 'Wird im Werkplan ergänzt <ok>',
        modifiedDate: new Date('2026-10-29T09:05:00.000Z'),
        modifiedAuthor: 'max@example.at',
        viewpointGuid: VIEWPOINT,
      },
    ],
    viewpoints: [
      {
        guid: VIEWPOINT,
        view: {
          camera: {
            type: 'perspective',
            position: { x: 12.5, y: -8, z: 4.2 },
            direction: { x: 0, y: 1, z: 0 },
            up: { x: 0, y: 0, z: 1 },
            aspectRatio: 1.6,
            fieldOfView: 60,
          },
          clippingPlanes: [{ location: { x: 0, y: 0, z: 1 }, direction: { x: 0, y: 0, z: 1 } }],
          components: {
            selection: [WALL, BEAM],
            defaultVisibility: true,
            exceptions: [SLAB],
            coloring: [{ color: 'ff0000', globalIds: [WALL] }],
          },
          pin: null,
        },
        snapshot: { contentType: 'image/png', bytes: PNG },
      },
      {
        guid: SECOND_VIEWPOINT,
        view: {
          camera: {
            type: 'perspective',
            position: { x: 1, y: 2, z: 3 },
            direction: { x: 1, y: 0, z: 0 },
            up: { x: 0, y: 0, z: 1 },
            aspectRatio: 1.6,
            fieldOfView: 50,
          },
          clippingPlanes: [],
          components: { selection: [], defaultVisibility: false, exceptions: [WALL], coloring: [] },
          pin: null,
        },
        snapshot: { contentType: 'image/jpeg', bytes: JPEG },
      },
    ],
    ...overrides,
  }
}

const orthographic = (): BcfTopic =>
  topic({
    guid: ORTHO_TOPIC,
    title: 'Hinweis',
    description: null,
    topicType: 'Hint',
    topicStatus: 'Closed',
    priority: null,
    labels: [],
    assignedTo: null,
    dueDate: null,
    stage: null,
    serverAssignedId: null,
    modifiedDate: null,
    modifiedAuthor: null,
    files: [],
    relatedTopics: [],
    comments: [
      { guid: VIEW_ONLY_REPLY, date: new Date('2026-10-29T10:00:00.000Z'), author: 'anna@example.at', text: '', modifiedDate: null, modifiedAuthor: null, viewpointGuid: ORTHO_VIEWPOINT },
    ],
    viewpoints: [
      {
        guid: ORTHO_VIEWPOINT,
        view: {
          camera: { type: 'orthographic', position: { x: 0, y: 0, z: 30 }, direction: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 }, aspectRatio: 1.5, viewToWorldScale: 24 },
          clippingPlanes: [],
          components: { selection: [], defaultVisibility: true, exceptions: [], coloring: [] },
          pin: null,
        },
        snapshot: null,
      },
    ],
  })

const DOCUMENT = (topics: BcfTopic[] = [topic(), orthographic()]): BcfDocument => ({
  projectId: '7c1e0b2a-0000-4000-8000-000000000099',
  projectName: 'Haus A',
  topics,
  extensions: { topicTypes: ['Defect', 'Hint', 'Question'], topicStatuses: ['Open', 'Closed'], priorities: [], topicLabels: [], stages: [], users: [] },
})

const entriesOf = (version: BcfWriteVersion, doc = DOCUMENT()) => readZipEntries(writeBcf(doc, version))

function childOrder(xml: string, indent: string): string[] {
  return [...xml.matchAll(new RegExp(`^${indent}<([A-Za-z]+)`, 'gm'))].map((match) => match[1])
}

describe('the archive', () => {
  it.each(BCF_WRITE_VERSIONS)('lays out %s as a reader expects it', (version) => {
    const paths = [...entriesOf(version).keys()]
    expect(paths).toEqual([
      'bcf.version',
      'project.bcfp',
      ...(version === '3.0' ? ['extensions.xml'] : []),
      `${TOPIC}/`,
      `${TOPIC}/markup.bcf`,
      `${TOPIC}/${VIEWPOINT}.bcfv`,
      `${TOPIC}/${VIEWPOINT}.png`,
      `${TOPIC}/${SECOND_VIEWPOINT}.bcfv`,
      `${TOPIC}/${SECOND_VIEWPOINT}.jpg`,
      `${ORTHO_TOPIC}/`,
      `${ORTHO_TOPIC}/markup.bcf`,
      `${ORTHO_TOPIC}/${ORTHO_VIEWPOINT}.bcfv`,
    ])
  })

  it('leaves project.bcfp out without a project id, which both schemas require', () => {
    const doc = { ...DOCUMENT(), projectId: null }
    expect(entriesOf('2.1', doc).has('project.bcfp')).toBe(false)
    expect(entriesOf('3.0', doc).has('project.bcfp')).toBe(false)
  })

  it('refuses a Guid that is no lowercase UUID, instead of writing a file a 3.0 reader rejects', () => {
    expect(() => writeBcf(DOCUMENT([topic({ guid: TOPIC.toUpperCase() })]), '3.0')).toThrow(/lowercase UUID/)
    expect(() => writeBcf(DOCUMENT([topic({ relatedTopics: ['comment-1'] })]), '2.1')).toThrow(/lowercase UUID/)
  })

  it('refuses a topic without a title, and in 3.0 one without a type or status', () => {
    expect(() => writeBcf(DOCUMENT([topic({ title: '  ' })]), '2.1')).toThrow(/title/)
    expect(() => writeBcf(DOCUMENT([topic({ topicType: null })]), '3.0')).toThrow(/topic type/)
    expect(() => writeBcf(DOCUMENT([topic({ topicType: null, topicStatus: null })]), '2.1')).not.toThrow()
  })
})

describe('markup.bcf', () => {
  it('writes 3.0 with comments and viewpoints inside the topic, in the order of the sequence', () => {
    const xml = markupXml(topic(), '3.0')
    expect(childOrder(xml, '  ')).toEqual(['Header', 'Topic'])
    expect(childOrder(xml, '    ')).toEqual([
      'Files',
      'Title',
      'Priority',
      'Labels',
      'CreationDate',
      'CreationAuthor',
      'ModifiedDate',
      'ModifiedAuthor',
      'DueDate',
      'AssignedTo',
      'Stage',
      'Description',
      'RelatedTopics',
      'Comments',
      'Viewpoints',
    ])
    expect(xml).toContain(`<Topic Guid="${TOPIC}" ServerAssignedId="4" TopicType="Defect" TopicStatus="Open">`)
    expect(xml).toContain('<Labels>\n      <Label>Tragwerk</Label>\n      <Label>EG</Label>\n    </Labels>')
    expect(xml).toContain('<File IfcProject="0Yl3Uz1Kv9wxKQ8bqZ3aB1" IsExternal="true">')
    expect(xml).toContain(`<ViewPoint Guid="${VIEWPOINT}">`)
  })

  it('writes 2.1 with comments and viewpoints beside the topic, and the order as an Index', () => {
    const xml = markupXml(topic(), '2.1')
    expect(childOrder(xml, '  ')).toEqual(['Header', 'Topic', 'Comment', 'Viewpoints', 'Viewpoints'])
    expect(childOrder(xml, '    ')).toEqual([
      'File',
      'Title',
      'Priority',
      'Index',
      'Labels',
      'Labels',
      'CreationDate',
      'CreationAuthor',
      'ModifiedDate',
      'ModifiedAuthor',
      'DueDate',
      'AssignedTo',
      'Stage',
      'Description',
      'RelatedTopic',
      'Date',
      'Author',
      'Comment',
      'Viewpoint',
      'ModifiedDate',
      'ModifiedAuthor',
      'Viewpoint',
      'Snapshot',
      'Viewpoint',
      'Snapshot',
    ])
    expect(xml).toContain(`<Topic Guid="${TOPIC}" TopicType="Defect" TopicStatus="Open">`)
    expect(xml).toContain('<Index>4</Index>')
    expect(xml).toContain('<File IfcProject="0Yl3Uz1Kv9wxKQ8bqZ3aB1" isExternal="true">')
  })

  it('escapes text and writes dates as UTC, a bare due date as its midnight', () => {
    const xml = markupXml(topic(), '3.0')
    expect(xml).toContain('<Title>Auflager fehlt &amp; &quot;EG&quot; &lt;Unterzug&gt;</Title>')
    expect(xml).toContain('<CreationDate>2026-10-29T08:15:30Z</CreationDate>')
    expect(xml).toContain('<DueDate>2026-11-06T00:00:00Z</DueDate>')
  })

  it('leaves a 3.0 comment without text as a bare reference to its viewpoint', () => {
    const xml = markupXml(orthographic(), '3.0')
    expect(xml).toContain(`<Comment Guid="${VIEW_ONLY_REPLY}">\n        <Date>2026-10-29T10:00:00Z</Date>\n        <Author>anna@example.at</Author>\n        <Viewpoint Guid="${ORTHO_VIEWPOINT}" />`)
  })
})

describe('viewpoint.bcfv', () => {
  const [perspective, hidden] = topic().viewpoints

  it('writes components, camera and planes in the order of the sequence, DefaultVisibility always', () => {
    for (const version of BCF_WRITE_VERSIONS) {
      const xml = visinfoXml(perspective, version)
      expect(childOrder(xml, '  ')).toEqual(['Components', 'PerspectiveCamera', 'ClippingPlanes'])
      expect(childOrder(xml, '    ')).toEqual([
        'Selection',
        'Visibility',
        'Coloring',
        'CameraViewPoint',
        'CameraDirection',
        'CameraUpVector',
        'FieldOfView',
        ...(version === '3.0' ? ['AspectRatio'] : []),
        'ClippingPlane',
      ])
      expect(xml).toContain('<Visibility DefaultVisibility="true">')
    }
    expect(visinfoXml(hidden, '2.1')).toContain('<Visibility DefaultVisibility="false">')
  })

  it('nests coloured components as each version does, the colour in upper case', () => {
    expect(visinfoXml(perspective, '3.0')).toContain(`<Color Color="FF0000">\n        <Components>\n          <Component IfcGuid="${WALL}" />`)
    expect(visinfoXml(perspective, '2.1')).toContain(`<Color Color="FF0000">\n        <Component IfcGuid="${WALL}" />`)
  })

  it('keeps a 2.1 field of view inside the 45–60 degrees its schema allows', () => {
    const camera = perspective.view.camera
    if (camera?.type !== 'perspective') throw new Error('the fixture is a perspective view')
    const view = (fieldOfView: number) => ({ ...perspective, view: { ...perspective.view, camera: { ...camera, fieldOfView } } })
    expect(visinfoXml(view(90), '2.1')).toContain('<FieldOfView>60</FieldOfView>')
    expect(visinfoXml(view(30), '2.1')).toContain('<FieldOfView>45</FieldOfView>')
    expect(visinfoXml(view(90), '3.0')).toContain('<FieldOfView>90</FieldOfView>')
  })
})

describe('extensions.xml', () => {
  it('declares every value the topics use beside the ones declared, sorted', () => {
    const xml = entriesOf('3.0').get('extensions.xml') ?? ''
    expect(childOrder(xml, '  ')).toEqual(['TopicTypes', 'TopicStatuses', 'Priorities', 'TopicLabels', 'Users', 'Stages'])
    expect(xml).toContain('<TopicTypes>\n    <TopicType>Defect</TopicType>\n    <TopicType>Hint</TopicType>\n    <TopicType>Question</TopicType>\n  </TopicTypes>')
    expect(xml).toContain('<User>anna@example.at</User>\n    <User>max@example.at</User>')
  })
})

describe('xsDateTime', () => {
  it('takes a dateTime or a bare date, and nothing else', () => {
    expect(xsDateTime('2026-11-06')).toBe('2026-11-06T00:00:00Z')
    expect(xsDateTime('2026-11-06T10:00:00+01:00')).toBe('2026-11-06T09:00:00Z')
    expect(xsDateTime('2026-11-06T10:00:00')).toBe('2026-11-06T10:00:00Z')
    expect(xsDateTime('next week')).toBeNull()
    expect(xsDateTime(null)).toBeNull()
  })
})

/** What a round trip changes on purpose: colours come back in upper case, and 2.1 has no aspect ratio, so a reader takes 16:9. */
function asReadBack(viewpoint: BcfViewpoint, version: BcfWriteVersion): BcfViewpoint {
  const { camera, components } = viewpoint.view
  return {
    ...viewpoint,
    view: {
      ...viewpoint.view,
      camera: version === '2.1' && camera ? { ...camera, aspectRatio: 16 / 9 } : camera,
      components: { ...components, coloring: components.coloring.map((entry) => ({ ...entry, color: entry.color.toUpperCase() })) },
    },
  }
}

describe.each(BCF_WRITE_VERSIONS)('round trip through %s', (version) => {
  const read = readBcf(writeBcf(DOCUMENT(), version))

  it('reads back the version, every topic, and nothing it could not read', () => {
    expect(read.version).toBe(version)
    expect(read.unread).toEqual([])
    expect(read.topics.map((entry) => entry.guid)).toEqual([TOPIC, ORTHO_TOPIC])
  })

  it('reads back each topic as it was written', () => {
    for (const [written, back] of [topic(), orthographic()].map((entry, index) => [entry, read.topics[index]] as const)) {
      const { viewpoints, dueDate, ...rest } = written
      expect(back).toMatchObject({ ...rest, folder: written.guid, viewpointsWithoutCamera: 0 })
      expect(back.dueDate).toBe(dueDate ? '2026-11-06T00:00:00Z' : null)
      expect(back.viewpoints.map(({ guid, view, snapshot }) => ({ guid, view, snapshot }))).toEqual(viewpoints.map((viewpoint) => asReadBack(viewpoint, version)))
      expect(back.viewpoints.every((viewpoint) => Object.values(viewpoint.cuts).every((cut) => !cut))).toBe(true)
    }
  })
})

const SCHEMAS: Record<BcfWriteVersion, [RegExp, string][]> = {
  '2.1': [
    [/markup\.bcf$/, 'bcf-2.1/markup.xsd'],
    [/\.bcfv$/, 'bcf-2.1/visinfo.xsd'],
    [/^project\.bcfp$/, 'bcf-2.1/project.xsd'],
    [/^bcf\.version$/, 'bcf-2.1/version.xsd'],
  ],
  '3.0': [
    [/markup\.bcf$/, 'bcf-3.0/markup.xsd'],
    [/\.bcfv$/, 'bcf-3.0/visinfo.xsd'],
    [/^project\.bcfp$/, 'bcf-3.0/project.xsd'],
    [/^extensions\.xml$/, 'bcf-3.0/extensions.xsd'],
    [/^bcf\.version$/, 'bcf-3.0/version.xsd'],
  ],
}

const schemaFile = (path: string) => ({ fileName: basename(path), contents: readFileSync(join(XSD, path), 'utf8') })
const sharedSchemas = (version: BcfWriteVersion) =>
  version === '3.0' ? readdirSync(join(XSD, 'bcf-3.0')).filter((name) => name.endsWith('.xsd')).map((name) => schemaFile(`bcf-3.0/${name}`)) : []

describe('against the buildingSMART schemas', () => {
  it.each(BCF_WRITE_VERSIONS)('validates every XML file of a rich %s archive', async (version) => {
    let checked = 0
    for (const [path, content] of entriesOf(version)) {
      if (path.endsWith('/') || /\.(png|jpg)$/.test(path)) continue
      const schema = SCHEMAS[version].find(([pattern]) => pattern.test(path))
      expect(schema, `no schema for ${path}`).toBeDefined()
      const result = await validateXML({
        xml: { fileName: `${checked}.xml`, contents: content },
        schema: schemaFile(schema?.[1] ?? ''),
        preload: sharedSchemas(version),
      })
      expect(result.valid, `${path} is not valid BCF ${version}:\n${result.rawOutput}\n${content}`).toBe(true)
      checked += 1
    }
    expect(checked).toBe(version === '3.0' ? 8 : 7)
  })

  it('writes a 2.1 view that frames its elements without a camera, as the 2.1 schema allows', async () => {
    const [viewpoint] = topic().viewpoints
    const framed = { ...viewpoint, view: { ...viewpoint.view, camera: null } }
    const xml = visinfoXml(framed, '2.1')
    expect(xml).not.toContain('Camera>')
    const result = await validateXML({ xml: { fileName: 'framed.xml', contents: xml }, schema: schemaFile('bcf-2.1/visinfo.xsd') })
    expect(result.valid, result.rawOutput).toBe(true)
  })

  it('refuses to write a 3.0 file with a view without a camera, which 3.0 has no place for', () => {
    const [viewpoint] = topic().viewpoints
    const framed = { ...viewpoint, view: { ...viewpoint.view, camera: null } }
    expect(() => writeBcf(DOCUMENT([{ ...topic(), viewpoints: [framed] }]), '3.0')).toThrow(/camera/)
    expect(() => writeBcf(DOCUMENT([{ ...topic(), viewpoints: [framed] }]), '2.1')).not.toThrow()
  })
})
