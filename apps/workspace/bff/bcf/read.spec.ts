/**
 * @vitest-environment node
 */

import { strToU8, zipSync, type Zippable } from 'fflate'
import { describe, expect, it } from 'vitest'
import { MAX_SNAPSHOT_BYTES, MAX_VIEWPOINT_COLORINGS, MAX_VIEWPOINT_SELECTION, MAX_VISIBILITY_EXCEPTIONS } from '@/lib/annotations/viewpoint-wire'
import { BcfArchiveError } from './archive'
import type { BcfTopicRead, BcfViewpointRead } from './model'
import { instant, normalGuid, readBcf, xsBoolean } from './read'

const WALL = '2O2Fr$t4X7Zf8NOew3FLOH'
const BEAM = '3pGKgn9xH4$PdVA0l_Bk8z'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])
const FOLDER = '5b1a2c3d-0000-4000-8000-000000000001'

const markup = (viewpoints = '<Viewpoints Guid="v"><Viewpoint>v.bcfv</Viewpoint><Snapshot>v.png</Snapshot></Viewpoints>', extra = '') =>
  `<Markup><Topic Guid="${FOLDER}" TopicType="Issue" TopicStatus="Open"><Title>Sturz</Title>${extra}</Topic>${viewpoints}</Markup>`

const perspective = (inner = '<FieldOfView>60</FieldOfView>') => `<PerspectiveCamera>
  <CameraViewPoint><X>1</X><Y>2</Y><Z>3</Z></CameraViewPoint>
  <CameraDirection><X>0</X><Y>1</Y><Z>0</Z></CameraDirection>
  <CameraUpVector><X>0</X><Y>0</Y><Z>1</Z></CameraUpVector>${inner}</PerspectiveCamera>`

const view = (components: string, camera = perspective(), rest = '') =>
  `<VisualizationInfo Guid="v"><Components>${components}</Components>${camera}${rest}</VisualizationInfo>`

const zip = (files: Zippable) => zipSync(files, { mtime: new Date('2026-10-31T00:00:00Z') })

function topicOf(files: Zippable): BcfTopicRead {
  const read = readBcf(zip(files))
  expect(read.unread).toEqual([])
  expect(read.topics).toHaveLength(1)
  return read.topics[0]
}

const onlyView = (topic: BcfTopicRead): BcfViewpointRead | null => {
  expect(topic.viewpoints.length).toBeLessThanOrEqual(1)
  return topic.viewpoints[0] ?? null
}

const withView = (bcfv: string, extra: Zippable = {}) =>
  onlyView(topicOf({ [`${FOLDER}/markup.bcf`]: strToU8(markup()), [`${FOLDER}/v.bcfv`]: strToU8(bcfv), ...extra }))

const ids = (count: number, from = 0) => Array.from({ length: count }, (_, index) => `${String(from + index).padStart(5, '0')}${WALL.slice(5)}`)
const components = (list: readonly string[]) => list.map((id) => `<Component IfcGuid="${id}"/>`).join('')

describe('cameras', () => {
  it('reads an orthographic camera with its view height', () => {
    const camera = `<OrthogonalCamera>
      <CameraViewPoint><X>10</X><Y>-5</Y><Z>20</Z></CameraViewPoint>
      <CameraDirection><X>0</X><Y>0</Y><Z>-1</Z></CameraDirection>
      <CameraUpVector><X>0</X><Y>1</Y><Z>0</Z></CameraUpVector>
      <ViewToWorldScale>12.5</ViewToWorldScale><AspectRatio>1.25</AspectRatio></OrthogonalCamera>`
    const read = withView(view('', camera))
    expect(read?.view.camera).toEqual({
      type: 'orthographic',
      position: { x: 10, y: -5, z: 20 },
      direction: { x: 0, y: 0, z: -1 },
      up: { x: 0, y: 1, z: 0 },
      viewToWorldScale: 12.5,
      aspectRatio: 1.25,
    })
    expect(read?.view.pin).toBeNull()
    expect(read?.cuts.camera).toBe(false)
  })

  it('takes 16:9 for a 2.x camera without an aspect ratio, which is no clamp', () => {
    const read = withView(view(''))
    expect(read?.view.camera?.aspectRatio).toBeCloseTo(16 / 9)
    expect(read?.cuts.camera).toBe(false)
  })

  it('clamps an aspect ratio or field of view past what a view stores, and says so, instead of dropping the view', () => {
    const wide = withView(view('', perspective('<FieldOfView>0.5</FieldOfView><AspectRatio>20</AspectRatio>')))
    expect(wide?.view.camera).toMatchObject({ fieldOfView: 1, aspectRatio: 10 })
    expect(wide?.cuts.camera).toBe(true)
    const flat = withView(view('', perspective('<FieldOfView>180</FieldOfView><AspectRatio>0.01</AspectRatio>')))
    expect(flat?.view.camera).toMatchObject({ fieldOfView: 179, aspectRatio: 0.1 })
  })

  it('has no view for a camera that looks nowhere, and counts the viewpoint it could not read', () => {
    const blind = perspective().replace('<CameraDirection><X>0</X><Y>1</Y>', '<CameraDirection><X>0</X><Y>0</Y>')
    const topic = topicOf({ [`${FOLDER}/markup.bcf`]: strToU8(markup()), [`${FOLDER}/v.bcfv`]: strToU8(view('', blind)) })
    expect(topic.viewpoints).toEqual([])
    expect(topic.viewpointsWithoutCamera).toBe(1)
  })

  it('reads a viewpoint with selected elements and no camera as a view framed on them', () => {
    const read = withView(view(`<Selection>${components([WALL])}</Selection>`, ''))
    expect(read?.view.camera).toBeNull()
    expect(read?.view.components.selection).toEqual([WALL])
    expect(read?.cuts.camera).toBe(false)
  })

  it('drops a viewpoint whose camera it cannot read even when it selects elements', () => {
    const blind = perspective().replace('<CameraDirection><X>0</X><Y>1</Y>', '<CameraDirection><X>0</X><Y>0</Y>')
    expect(withView(view(`<Selection>${components([WALL])}</Selection>`, blind))).toBeNull()
  })

  it('counts a viewpoint with no camera at all, such as one that only shows a picture', () => {
    const topic = topicOf({ [`${FOLDER}/markup.bcf`]: strToU8(markup()), [`${FOLDER}/v.bcfv`]: strToU8('<VisualizationInfo Guid="v"/>') })
    expect(topic.viewpointsWithoutCamera).toBe(1)
  })
})

describe('clipping planes', () => {
  it('keeps the planes a view holds and counts the rest and the unusable ones', () => {
    const plane = (z: number, dz = 1) =>
      `<ClippingPlane><Location><X>0</X><Y>0</Y><Z>${z}</Z></Location><Direction><X>0</X><Y>0</Y><Z>${dz}</Z></Direction></ClippingPlane>`
    const planes = `<ClippingPlanes>${[1, 2, 3, 4, 5, 6, 7].map((z) => plane(z)).join('')}${plane(8, 0)}</ClippingPlanes>`
    const read = withView(view('', perspective(), planes))
    expect(read?.view.clippingPlanes).toHaveLength(6)
    expect(read?.view.clippingPlanes[0]).toEqual({ location: { x: 0, y: 0, z: 1 }, direction: { x: 0, y: 0, z: 1 } })
    expect(read?.cuts.planes).toBe(2)
  })
})

describe('components', () => {
  it.each([
    ['<Visibility DefaultVisibility="true" />', true],
    ['<Visibility DefaultVisibility="1" />', true],
    ['<Visibility DefaultVisibility="false" />', false],
    ['<Visibility DefaultVisibility="0" />', false],
    ['<Visibility />', false],
    ['', true],
  ])('reads %j as default visibility %s', (element, expected) => {
    expect(withView(view(element))?.view.components.defaultVisibility).toBe(expected)
  })

  it('reads the selection and exceptions, and drops a component that carries no IfcGuid', () => {
    const read = withView(
      view(
        `<Selection>${components([WALL])}<Component><AuthoringToolId>4711</AuthoringToolId></Component></Selection>` +
          `<Visibility DefaultVisibility="false"><Exceptions>${components([BEAM])}</Exceptions></Visibility>`
      )
    )
    expect(read?.view.components).toMatchObject({ selection: [WALL], defaultVisibility: false, exceptions: [BEAM] })
    expect(read?.cuts.selection).toBe(1)
  })

  it('cuts a selection to what a view holds and counts the rest', () => {
    const read = withView(view(`<Selection>${components(ids(MAX_VIEWPOINT_SELECTION + 3))}</Selection>`))
    expect(read?.view.components.selection).toHaveLength(MAX_VIEWPOINT_SELECTION)
    expect(read?.cuts.selection).toBe(3)
  })

  it('shows the whole model when the exceptions are more than a view holds, and says so', () => {
    const element = `<Visibility DefaultVisibility="false"><Exceptions>${components(ids(MAX_VISIBILITY_EXCEPTIONS + 1))}</Exceptions></Visibility>`
    const read = withView(view(element))
    expect(read?.view.components).toMatchObject({ defaultVisibility: true, exceptions: [] })
    expect(read?.cuts.visibility).toBe(true)
  })

  it('reads 2.1 (Color/Component) and 3.0 (Color/Components/Component) alike, and drops an invalid colour', () => {
    const coloring = `<Coloring>
      <Color Color="FF0000"><Component IfcGuid="${WALL}"/></Color>
      <Color Color="80FF0000"><Components><Component IfcGuid="${BEAM}"/></Components></Color>
      <Color Color="red"><Component IfcGuid="${BEAM}"/></Color>
    </Coloring>`
    const read = withView(view(coloring))
    expect(read?.view.components.coloring).toEqual([
      { color: 'FF0000', globalIds: [WALL] },
      { color: '80FF0000', globalIds: [BEAM] },
    ])
    expect(read?.cuts.coloring).toBe(1)
  })

  it('keeps as many colours as a view holds and counts the rest', () => {
    const colors = ids(MAX_VIEWPOINT_COLORINGS + 2).map((id, index) => `<Color Color="${index.toString(16).padStart(6, '0')}">${components([id])}</Color>`)
    const read = withView(view(`<Coloring>${colors.join('')}</Coloring>`))
    expect(read?.view.components.coloring).toHaveLength(MAX_VIEWPOINT_COLORINGS)
    expect(read?.cuts.coloring).toBe(2)
  })
})

describe('snapshots', () => {
  it('takes a real PNG or JPEG, whatever the file is called', () => {
    expect(withView(view(''), { [`${FOLDER}/v.png`]: PNG })?.snapshot).toEqual({ contentType: 'image/png', bytes: PNG })
    expect(withView(view(''), { [`${FOLDER}/v.png`]: JPEG })?.snapshot?.contentType).toBe('image/jpeg')
  })

  it('says why a picture did not come along: not an image, missing, or declaring more than a snapshot holds', () => {
    expect(withView(view(''), { [`${FOLDER}/v.png`]: strToU8('GIF89a') })?.cuts.snapshot).toBe('not_an_image')
    expect(withView(view(''))?.cuts.snapshot).toBe('missing')
    const big = new Uint8Array(MAX_SNAPSHOT_BYTES + 1)
    big.set(PNG)
    const read = withView(view(''), { [`${FOLDER}/v.png`]: big })
    expect(read?.cuts.snapshot).toBe('too_large')
    expect(read?.snapshot).toBeNull()
  })

  it('never reads a snapshot that names a path outside its topic folder', () => {
    const files = {
      [`${FOLDER}/markup.bcf`]: strToU8(markup('<Viewpoints Guid="v"><Viewpoint>v.bcfv</Viewpoint><Snapshot>../other/v.png</Snapshot></Viewpoints>')),
      [`${FOLDER}/v.bcfv`]: strToU8(view('')),
      'other/v.png': PNG,
    }
    const read = onlyView(topicOf(files))
    expect(read?.snapshot).toBeNull()
  })
})

describe('viewpoints of a topic', () => {
  it('keeps every viewpoint with a camera, in the file’s order, by the Guid the markup gives it', () => {
    const second = '5b1a2c3d-0000-4000-8000-0000000000a2'
    const list = `<Viewpoints Guid="5B1A2C3D-0000-4000-8000-0000000000A1"><Viewpoint>a.bcfv</Viewpoint></Viewpoints><Viewpoints Guid="${second}"><Viewpoint>b.bcfv</Viewpoint></Viewpoints>`
    const topic = topicOf({ [`${FOLDER}/markup.bcf`]: strToU8(markup(list)), [`${FOLDER}/a.bcfv`]: strToU8(view('')), [`${FOLDER}/b.bcfv`]: strToU8(view('')) })
    expect(topic.viewpoints.map((viewpoint) => viewpoint.guid)).toEqual(['5b1a2c3d-0000-4000-8000-0000000000a1', second])
  })

  it('falls back to 2.0’s fixed names when the markup lists no view, with or without its picture', () => {
    const files = { [`${FOLDER}/markup.bcf`]: strToU8(markup('')), [`${FOLDER}/viewpoint.bcfv`]: strToU8(view('')) }
    const bare = onlyView(topicOf(files))
    expect(bare?.snapshot).toBeNull()
    expect(bare?.cuts.snapshot).toBeNull()
    expect(onlyView(topicOf({ ...files, [`${FOLDER}/snapshot.png`]: PNG }))?.snapshot?.contentType).toBe('image/png')
  })
})

describe('topics', () => {
  it('drops a Guid’s braces and case, and reads dates without an offset as UTC', () => {
    const topic = topicOf({
      [`${FOLDER}/markup.bcf`]: strToU8(
        markup('', '<CreationDate>2026-10-27T14:03:00</CreationDate>').replace(`Guid="${FOLDER}"`, `Guid="{${FOLDER.toUpperCase()}}"`)
      ),
    })
    expect(topic.guid).toBe(FOLDER)
    expect(topic.creationDate?.toISOString()).toBe('2026-10-27T14:03:00.000Z')
  })

  it('reports a topic whose markup is no XML, or holds no topic, beside the ones it read', () => {
    const read = readBcf(
      zip({
        [`${FOLDER}/markup.bcf`]: strToU8(markup('')),
        'broken/markup.bcf': strToU8('<Markup><Topic>'),
        'empty/markup.bcf': strToU8('<Markup/>'),
        'doctype/markup.bcf': strToU8('<!DOCTYPE Markup><Markup><Topic Guid="x"/></Markup>'),
      })
    )
    expect(read.topics.map((topic) => topic.guid)).toEqual([FOLDER])
    expect(read.unread).toEqual([
      { folder: 'broken', reason: 'bad_xml' },
      { folder: 'empty', reason: 'no_topic' },
      { folder: 'doctype', reason: 'bad_xml' },
    ])
  })

  it('reads the version, and none it does not know', () => {
    const version = (id: string) => readBcf(zip({ 'bcf.version': strToU8(`<Version VersionId="${id}"/>`) })).version
    expect([version('2.0'), version('2.1'), version('3.0'), version('3.1'), version('1.0')]).toEqual(['2.0', '2.1', '3.0', '3.0', null])
    expect(readBcf(zip({ 'x.txt': strToU8('') })).version).toBeNull()
  })

  it('refuses an archive it will not open, with the reason', () => {
    expect(() => readBcf(strToU8('<Markup/>'))).toThrow(BcfArchiveError)
  })
})

describe('a vendor-style 2.1 file', () => {
  const TOPIC = 'A7C1E0B2-3D4F-4A5B-8C6D-7E8F9A0B1C2D'
  const VIEW = 'F1E2D3C4-B5A6-4978-8A9B-0C1D2E3F4A5B'
  const COMMENT = '0A1B2C3D-4E5F-4A6B-9C8D-7E6F5A4B3C2D'
  const markup21 = `<?xml version="1.0" encoding="utf-8"?>
<Markup xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Header>
    <File IfcProject="0Yl3Uz1Kv9wxKQ8bqZ3aB1" isExternal="true">
      <Filename>ARC_Haus-A.ifc</Filename>
      <Date>2026-10-20T08:00:00+02:00</Date>
    </File>
  </Header>
  <Topic Guid="${TOPIC}" TopicType="Clash" TopicStatus="Active">
    <ReferenceLink>https://example.invalid/issue/17</ReferenceLink>
    <Title>Wand / Träger Kollision</Title>
    <Priority>Critical</Priority>
    <Index>17</Index>
    <Labels>Architecture</Labels>
    <Labels>Structural</Labels>
    <Labels>Architecture</Labels>
    <CreationDate>2026-10-21T09:30:00</CreationDate>
    <CreationAuthor>checker@example.at</CreationAuthor>
    <ModifiedDate>2026-10-22T10:00:00Z</ModifiedDate>
    <ModifiedAuthor>lead@example.at</ModifiedAuthor>
    <DueDate>2026-11-01T00:00:00Z</DueDate>
    <AssignedTo>structure@example.at</AssignedTo>
    <Stage>Design</Stage>
    <Description>Träger durchdringt die Wand im EG.</Description>
    <RelatedTopic Guid="{B7C1E0B2-3D4F-4A5B-8C6D-7E8F9A0B1C2D}" />
  </Topic>
  <Comment Guid="${COMMENT}">
    <Date>2026-10-21T09:31:00</Date>
    <Author>checker@example.at</Author>
    <Comment>Siehe Ansicht.</Comment>
    <Viewpoint Guid="${VIEW}" />
  </Comment>
  <Comment>
    <Date>2026-10-22T10:00:00Z</Date>
    <Author>lead@example.at</Author>
    <Comment>Bitte bis Freitag lösen.</Comment>
  </Comment>
  <Viewpoints Guid="${VIEW}">
    <Viewpoint>Viewpoint_${VIEW}.bcfv</Viewpoint>
    <Snapshot>Snapshot_${VIEW}.png</Snapshot>
  </Viewpoints>
</Markup>`
  const visinfo21 = `<?xml version="1.0" encoding="utf-8"?>
<VisualizationInfo Guid="${VIEW}">
  <Components>
    <ViewSetupHints SpacesVisible="false" SpaceBoundariesVisible="false" OpeningsVisible="false" />
    <Selection>
      <Component IfcGuid="${WALL}"><OriginatingSystem>Revit</OriginatingSystem><AuthoringToolId>311204</AuthoringToolId></Component>
      <Component><OriginatingSystem>Revit</OriginatingSystem><AuthoringToolId>311205</AuthoringToolId></Component>
    </Selection>
    <Visibility DefaultVisibility="true">
      <Exceptions><Component IfcGuid="${BEAM}" /></Exceptions>
    </Visibility>
    <Coloring>
      <Color Color="FFFF0000"><Component IfcGuid="${WALL}" /><Component IfcGuid="${BEAM}" /></Color>
    </Coloring>
  </Components>
  <PerspectiveCamera>
    <CameraViewPoint><X>12.5</X><Y>-8</Y><Z>4.2</Z></CameraViewPoint>
    <CameraDirection><X>0</X><Y>1</Y><Z>0</Z></CameraDirection>
    <CameraUpVector><X>0</X><Y>0</Y><Z>1</Z></CameraUpVector>
    <FieldOfView>60</FieldOfView>
  </PerspectiveCamera>
  <Lines />
  <Bitmap />
</VisualizationInfo>`
  const folder = TOPIC
  const read = () =>
    readBcf(
      zip({
        'bcf.version': strToU8('<?xml version="1.0"?><Version VersionId="2.1"><DetailedVersion>2.1</DetailedVersion></Version>'),
        'project.bcfp': strToU8('<ProjectExtension><Project ProjectId="p"><Name>Haus A</Name></Project><ExtensionSchema/></ProjectExtension>'),
        [`${folder}/markup.bcf`]: strToU8(markup21),
        [`${folder}/Viewpoint_${VIEW}.bcfv`]: strToU8(visinfo21),
        [`${folder}/Snapshot_${VIEW}.png`]: PNG,
      })
    )

  it('reads the topic with every field the checker wrote, Guids lowercased', () => {
    const file = read()
    expect(file.version).toBe('2.1')
    expect(file.unread).toEqual([])
    const [topic] = file.topics
    expect(topic).toMatchObject({
      folder,
      guid: TOPIC.toLowerCase(),
      title: 'Wand / Träger Kollision',
      description: 'Träger durchdringt die Wand im EG.',
      topicType: 'Clash',
      topicStatus: 'Active',
      priority: 'Critical',
      labels: ['Architecture', 'Structural'],
      assignedTo: 'structure@example.at',
      dueDate: '2026-11-01T00:00:00Z',
      stage: 'Design',
      serverAssignedId: '17',
      creationAuthor: 'checker@example.at',
      modifiedAuthor: 'lead@example.at',
      relatedTopics: ['b7c1e0b2-3d4f-4a5b-8c6d-7e8f9a0b1c2d'],
      files: [{ ifcProject: '0Yl3Uz1Kv9wxKQ8bqZ3aB1', filename: 'ARC_Haus-A.ifc', date: new Date('2026-10-20T06:00:00Z') }],
      viewpointsWithoutCamera: 0,
    })
    expect(topic.creationDate?.toISOString()).toBe('2026-10-21T09:30:00.000Z')
    expect(topic.modifiedDate?.toISOString()).toBe('2026-10-22T10:00:00.000Z')
  })

  it('reads both comments, the first pointing at the viewpoint, the second without a Guid of its own', () => {
    const [topic] = read().topics
    expect(topic.comments).toEqual([
      {
        guid: COMMENT.toLowerCase(),
        date: new Date('2026-10-21T09:31:00Z'),
        author: 'checker@example.at',
        text: 'Siehe Ansicht.',
        modifiedDate: null,
        modifiedAuthor: null,
        viewpointGuid: VIEW.toLowerCase(),
      },
      expect.objectContaining({ guid: 'comment-2', text: 'Bitte bis Freitag lösen.', viewpointGuid: null }),
    ])
  })

  it('reads the viewpoint, counting the component that names only the authoring tool’s id', () => {
    const [topic] = read().topics
    expect(topic.viewpoints).toHaveLength(1)
    const [viewpoint] = topic.viewpoints
    expect(viewpoint.guid).toBe(VIEW.toLowerCase())
    expect(viewpoint.view.components).toEqual({
      selection: [WALL],
      defaultVisibility: true,
      exceptions: [BEAM],
      coloring: [{ color: 'FFFF0000', globalIds: [WALL, BEAM] }],
    })
    expect(viewpoint.view.camera).toMatchObject({ type: 'perspective', fieldOfView: 60, position: { x: 12.5, y: -8, z: 4.2 } })
    expect(viewpoint.snapshot?.contentType).toBe('image/png')
    expect(viewpoint.cuts).toEqual({ planes: 0, selection: 1, coloring: 0, visibility: false, snapshot: null, camera: false })
  })
})

describe('instant, xsBoolean and normalGuid', () => {
  it('reads an offset as written and no offset as UTC, and nothing that is no dateTime', () => {
    expect(instant('2026-10-27T14:03:00+01:00')?.toISOString()).toBe('2026-10-27T13:03:00.000Z')
    expect(instant('2026-10-27T14:03:00')?.toISOString()).toBe('2026-10-27T14:03:00.000Z')
    expect(instant('yesterday')).toBeNull()
    expect(instant('2026-10-27')).toBeNull()
  })

  it('reads the four lexical forms and falls back on anything else', () => {
    expect([xsBoolean('true', false), xsBoolean('1', false), xsBoolean('false', true), xsBoolean('0', true)]).toEqual([true, true, false, false])
    expect([xsBoolean(undefined, true), xsBoolean('yes', false)]).toEqual([true, false])
  })

  it('lowercases a Guid and strips the braces some writers wrap it in', () => {
    expect(normalGuid(' {A7C1E0B2-3D4F-4A5B-8C6D-7E8F9A0B1C2D} ')).toBe('a7c1e0b2-3d4f-4a5b-8c6d-7e8f9a0b1c2d')
    expect(normalGuid(undefined)).toBe('')
  })
})
