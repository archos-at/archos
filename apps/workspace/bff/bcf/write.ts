import { createZip, type ZipEntry } from '@/lib/bim/zip'
import { IFC_GLOBAL_ID, type ClippingPlane, type ParsedViewpoint, type SnapshotType, type Vec3, type ViewpointCamera } from '@/lib/annotations/viewpoint-wire'
import type { BcfComment, BcfDocument, BcfExtensions, BcfTopic, BcfViewpoint, BcfWriteVersion } from './model'
import { instant } from './read'
import { escapeXml as text } from './xml'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** 2.1's `visinfo.xsd` restricts FieldOfView to 45–60 degrees; 3.0 takes anything in (0, 180). */
export const BCF21_FIELD_OF_VIEW = [45, 60] as const

const SNAPSHOT_EXTENSION: Record<SnapshotType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' }

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>'
const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"'

export const isoDate = (value: Date): string => `${value.toISOString().slice(0, 19)}Z`

const XS_INT = /^-?\d{1,9}$/

export function xsDateTime(value: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const date = instant(/^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00Z` : trimmed)
  return date ? isoDate(date) : null
}

const num = (value: number): string => (Object.is(value, -0) ? '0' : String(value))

const lines = (...parts: (string | false | null | undefined | string[])[]): string[] =>
  parts.flatMap((part) => (Array.isArray(part) ? part : part ? [part] : []))

const element = (indent: string, tag: string, value: string | null | undefined): string | null =>
  value !== null && value !== undefined && value.trim() !== '' ? `${indent}<${tag}>${text(value)}</${tag}>` : null

const point = (indent: string, tag: string, v: Vec3): string[] => [
  `${indent}<${tag}>`,
  `${indent}  <X>${num(v.x)}</X>`,
  `${indent}  <Y>${num(v.y)}</Y>`,
  `${indent}  <Z>${num(v.z)}</Z>`,
  `${indent}</${tag}>`,
]

const component = (indent: string, globalId: string): string => `${indent}<Component IfcGuid="${text(globalId)}" />`

const snapshotFile = (viewpoint: BcfViewpoint): string | null =>
  viewpoint.snapshot ? `${viewpoint.guid}.${SNAPSHOT_EXTENSION[viewpoint.snapshot.contentType]}` : null

function cameraLines(camera: ViewpointCamera | null | undefined, version: BcfWriteVersion): string[] {
  if (!camera) return []
  const shared = [
    ...point('    ', 'CameraViewPoint', camera.position),
    ...point('    ', 'CameraDirection', camera.direction),
    ...point('    ', 'CameraUpVector', camera.up),
  ]
  const aspect = version === '3.0' ? `    <AspectRatio>${num(camera.aspectRatio)}</AspectRatio>` : null
  if (camera.type === 'orthographic') {
    return lines('  <OrthogonalCamera>', shared, `    <ViewToWorldScale>${num(camera.viewToWorldScale)}</ViewToWorldScale>`, aspect, '  </OrthogonalCamera>')
  }
  const field = version === '2.1' ? Math.min(BCF21_FIELD_OF_VIEW[1], Math.max(BCF21_FIELD_OF_VIEW[0], camera.fieldOfView)) : camera.fieldOfView
  return lines('  <PerspectiveCamera>', shared, `    <FieldOfView>${num(field)}</FieldOfView>`, aspect, '  </PerspectiveCamera>')
}

function componentLines({ selection, defaultVisibility, exceptions, coloring }: ParsedViewpoint['components'], version: BcfWriteVersion): string[] {
  const open = `    <Visibility DefaultVisibility="${defaultVisibility ? 'true' : 'false'}"`
  const visibility =
    exceptions.length > 0
      ? [`${open}>`, '      <Exceptions>', ...exceptions.map((id) => component('        ', id)), '      </Exceptions>', '    </Visibility>']
      : [`${open} />`]
  const colors = coloring.filter((entry) => entry.globalIds.length > 0)
  const colorLines = colors.flatMap((entry) => {
    const ids = version === '3.0'
      ? ['        <Components>', ...entry.globalIds.map((id) => component('          ', id)), '        </Components>']
      : entry.globalIds.map((id) => component('        ', id))
    return [`      <Color Color="${text(entry.color.toUpperCase())}">`, ...ids, '      </Color>']
  })
  return lines(
    '  <Components>',
    selection.length > 0 && ['    <Selection>', ...selection.map((id) => component('      ', id)), '    </Selection>'],
    visibility,
    colors.length > 0 && ['    <Coloring>', ...colorLines, '    </Coloring>'],
    '  </Components>'
  )
}

function clippingLines(planes: readonly ClippingPlane[]): string[] {
  if (planes.length === 0) return []
  return [
    '  <ClippingPlanes>',
    ...planes.flatMap((plane) => ['    <ClippingPlane>', ...point('      ', 'Location', plane.location), ...point('      ', 'Direction', plane.direction), '    </ClippingPlane>']),
    '  </ClippingPlanes>',
  ]
}

export function visinfoXml(viewpoint: BcfViewpoint, version: BcfWriteVersion): string {
  return lines(
    XML_HEAD,
    `<VisualizationInfo Guid="${viewpoint.guid}" ${XSI}>`,
    componentLines(viewpoint.view.components, version),
    cameraLines(viewpoint.view.camera, version),
    clippingLines(viewpoint.view.clippingPlanes),
    '</VisualizationInfo>',
    ''
  ).join('\n')
}

function commentLines(comment: BcfComment, indent: string, version: BcfWriteVersion): string[] {
  return lines(
    `${indent}<Comment Guid="${comment.guid}">`,
    `${indent}  <Date>${isoDate(required(comment.date, 'a comment date'))}</Date>`,
    `${indent}  <Author>${text(required(comment.author, 'a comment author'))}</Author>`,
    version === '3.0' ? element(`${indent}  `, 'Comment', comment.text) : `${indent}  <Comment>${text(comment.text)}</Comment>`,
    comment.viewpointGuid && `${indent}  <Viewpoint Guid="${comment.viewpointGuid}" />`,
    comment.modifiedDate && `${indent}  <ModifiedDate>${isoDate(comment.modifiedDate)}</ModifiedDate>`,
    comment.modifiedDate && element(`${indent}  `, 'ModifiedAuthor', comment.modifiedAuthor ?? comment.author),
    `${indent}</Comment>`
  )
}

function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    throw new Error(`A BCF topic needs ${what}.`)
  }
  return value
}

function headerLines(topic: BcfTopic, version: BcfWriteVersion): string[] {
  if (topic.files.length === 0) return []
  const files = topic.files.flatMap((file) => {
    const project = file.ifcProject && IFC_GLOBAL_ID.test(file.ifcProject) ? ` IfcProject="${file.ifcProject}"` : ''
    const indent = version === '3.0' ? '      ' : '    '
    return lines(
      `${indent}<File${project} ${version === '3.0' ? 'IsExternal' : 'isExternal'}="true">`,
      element(`${indent}  `, 'Filename', file.filename),
      file.date && `${indent}  <Date>${isoDate(file.date)}</Date>`,
      `${indent}</File>`
    )
  })
  return version === '3.0' ? ['  <Header>', '    <Files>', ...files, '    </Files>', '  </Header>'] : ['  <Header>', ...files, '  </Header>']
}

/** The elements of `Topic` in the order of its `xs:sequence`, which 2.1 and 3.0 share up to the related topics. */
function topicBody(topic: BcfTopic, version: BcfWriteVersion): string[] {
  const labels =
    version === '3.0'
      ? topic.labels.length > 0 && ['    <Labels>', ...topic.labels.map((label) => `      <Label>${text(label)}</Label>`), '    </Labels>']
      : topic.labels.map((label) => `    <Labels>${text(label)}</Labels>`)
  const related =
    version === '3.0'
      ? topic.relatedTopics.length > 0 && ['    <RelatedTopics>', ...topic.relatedTopics.map((guid) => `      <RelatedTopic Guid="${guid}" />`), '    </RelatedTopics>']
      : topic.relatedTopics.map((guid) => `    <RelatedTopic Guid="${guid}" />`)
  return lines(
    `    <Title>${text(required(topic.title, 'a title'))}</Title>`,
    element('    ', 'Priority', topic.priority),
    version === '2.1' && topic.serverAssignedId && XS_INT.test(topic.serverAssignedId.trim()) && `    <Index>${topic.serverAssignedId.trim()}</Index>`,
    labels,
    `    <CreationDate>${isoDate(required(topic.creationDate, 'a creation date'))}</CreationDate>`,
    `    <CreationAuthor>${text(required(topic.creationAuthor, 'a creation author'))}</CreationAuthor>`,
    topic.modifiedDate && `    <ModifiedDate>${isoDate(topic.modifiedDate)}</ModifiedDate>`,
    topic.modifiedDate && element('    ', 'ModifiedAuthor', topic.modifiedAuthor),
    element('    ', 'DueDate', xsDateTime(topic.dueDate)),
    element('    ', 'AssignedTo', topic.assignedTo),
    element('    ', 'Stage', topic.stage),
    element('    ', 'Description', topic.description),
    related
  )
}

function viewpointRef(viewpoint: BcfViewpoint, indent: string, tag: string): string[] {
  const snapshot = snapshotFile(viewpoint)
  return lines(
    `${indent}<${tag} Guid="${viewpoint.guid}">`,
    `${indent}  <Viewpoint>${viewpoint.guid}.bcfv</Viewpoint>`,
    snapshot && `${indent}  <Snapshot>${snapshot}</Snapshot>`,
    `${indent}</${tag}>`
  )
}

function topicAttributes(topic: BcfTopic, version: BcfWriteVersion): string {
  if (version === '3.0') {
    const id = topic.serverAssignedId?.trim() ? ` ServerAssignedId="${text(topic.serverAssignedId.trim())}"` : ''
    return `Guid="${topic.guid}"${id} TopicType="${text(required(topic.topicType, 'a topic type in 3.0'))}" TopicStatus="${text(required(topic.topicStatus, 'a topic status in 3.0'))}"`
  }
  const type = topic.topicType ? ` TopicType="${text(topic.topicType)}"` : ''
  const status = topic.topicStatus ? ` TopicStatus="${text(topic.topicStatus)}"` : ''
  return `Guid="${topic.guid}"${type}${status}`
}

export function markupXml(topic: BcfTopic, version: BcfWriteVersion): string {
  const open = `  <Topic ${topicAttributes(topic, version)}>`
  if (version === '3.0') {
    return lines(
      XML_HEAD,
      `<Markup ${XSI}>`,
      headerLines(topic, version),
      open,
      topicBody(topic, version),
      topic.comments.length > 0 && ['    <Comments>', ...topic.comments.flatMap((comment) => commentLines(comment, '      ', version)), '    </Comments>'],
      topic.viewpoints.length > 0 && ['    <Viewpoints>', ...topic.viewpoints.flatMap((viewpoint) => viewpointRef(viewpoint, '      ', 'ViewPoint')), '    </Viewpoints>'],
      '  </Topic>',
      '</Markup>',
      ''
    ).join('\n')
  }
  return lines(
    XML_HEAD,
    `<Markup ${XSI}>`,
    headerLines(topic, version),
    open,
    topicBody(topic, version),
    '  </Topic>',
    topic.comments.flatMap((comment) => commentLines(comment, '  ', version)),
    topic.viewpoints.flatMap((viewpoint) => viewpointRef(viewpoint, '  ', 'Viewpoints')),
    '</Markup>',
    ''
  ).join('\n')
}

const uniqueSorted = (values: readonly (string | null | undefined)[]): string[] =>
  [...new Set(values.filter((value): value is string => typeof value === 'string' && value.trim() !== '').map((value) => value.trim()))].sort()

export function extensionsOf(doc: BcfDocument): BcfExtensions {
  const { topics, extensions } = doc
  return {
    topicTypes: uniqueSorted([...extensions.topicTypes, ...topics.map((topic) => topic.topicType)]),
    topicStatuses: uniqueSorted([...extensions.topicStatuses, ...topics.map((topic) => topic.topicStatus)]),
    priorities: uniqueSorted([...extensions.priorities, ...topics.map((topic) => topic.priority)]),
    topicLabels: uniqueSorted([...extensions.topicLabels, ...topics.flatMap((topic) => topic.labels)]),
    stages: uniqueSorted([...extensions.stages, ...topics.map((topic) => topic.stage)]),
    users: uniqueSorted([
      ...extensions.users,
      ...topics.flatMap((topic) => [topic.creationAuthor, topic.modifiedAuthor, topic.assignedTo, ...topic.comments.flatMap((comment) => [comment.author, comment.modifiedAuthor])]),
    ]),
  }
}

function extensionsXml(doc: BcfDocument): string {
  const declared = extensionsOf(doc)
  const section = (plural: string, singular: string, values: readonly string[]) =>
    values.length > 0 && [`  <${plural}>`, ...values.map((value) => `    <${singular}>${text(value)}</${singular}>`), `  </${plural}>`]
  return lines(
    XML_HEAD,
    `<Extensions ${XSI}>`,
    section('TopicTypes', 'TopicType', declared.topicTypes),
    section('TopicStatuses', 'TopicStatus', declared.topicStatuses),
    section('Priorities', 'Priority', declared.priorities),
    section('TopicLabels', 'TopicLabel', declared.topicLabels),
    section('Users', 'User', declared.users),
    section('Stages', 'Stage', declared.stages),
    '</Extensions>',
    ''
  ).join('\n')
}

function versionXml(version: BcfWriteVersion): string {
  return version === '3.0'
    ? lines(XML_HEAD, `<Version VersionId="3.0" ${XSI} />`, '').join('\n')
    : lines(XML_HEAD, `<Version VersionId="2.1" ${XSI}>`, '  <DetailedVersion>2.1</DetailedVersion>', '</Version>', '').join('\n')
}

function projectXml(doc: BcfDocument, version: BcfWriteVersion): string | null {
  const id = doc.projectId?.trim()
  if (!id) return null
  const project = lines(`  <Project ProjectId="${text(id)}">`, element('    ', 'Name', doc.projectName), '  </Project>')
  return version === '3.0'
    ? lines(XML_HEAD, `<ProjectInfo ${XSI}>`, project, '</ProjectInfo>', '').join('\n')
    : lines(XML_HEAD, `<ProjectExtension ${XSI}>`, project, '  <ExtensionSchema></ExtensionSchema>', '</ProjectExtension>', '').join('\n')
}

function assertGuids(doc: BcfDocument): void {
  const ids = doc.topics.flatMap((topic) => [
    topic.guid,
    ...topic.relatedTopics,
    ...topic.comments.flatMap((comment) => [comment.guid, ...(comment.viewpointGuid ? [comment.viewpointGuid] : [])]),
    ...topic.viewpoints.map((viewpoint) => viewpoint.guid),
  ])
  const bad = ids.find((id) => !GUID.test(id))
  if (bad !== undefined) throw new Error(`Not a lowercase UUID, so not a BCF Guid: ${JSON.stringify(bad)}`)
}

function topicEntries(topic: BcfTopic, version: BcfWriteVersion): ZipEntry[] {
  return [
    { path: `${topic.guid}/`, content: '' },
    { path: `${topic.guid}/markup.bcf`, content: markupXml(topic, version) },
    ...topic.viewpoints.flatMap((viewpoint): ZipEntry[] => {
      const snapshot = snapshotFile(viewpoint)
      return [
        { path: `${topic.guid}/${viewpoint.guid}.bcfv`, content: visinfoXml(viewpoint, version) },
        ...(snapshot && viewpoint.snapshot ? [{ path: `${topic.guid}/${snapshot}`, content: viewpoint.snapshot.bytes }] : []),
      ]
    }),
  ]
}

/** The same document is the same bytes: nothing here reads a clock. */
export function writeBcf(doc: BcfDocument, version: BcfWriteVersion): Uint8Array {
  assertGuids(doc)
  if (version === '3.0' && doc.topics.some((topic) => topic.viewpoints.some((viewpoint) => !viewpoint.view.camera))) {
    throw new Error('BCF 3.0 has no viewpoint without a camera; leave such views out of a 3.0 file.')
  }
  const project = projectXml(doc, version)
  const entries: ZipEntry[] = [
    { path: 'bcf.version', content: versionXml(version) },
    ...(project ? [{ path: 'project.bcfp', content: project }] : []),
    ...(version === '3.0' ? [{ path: 'extensions.xml', content: extensionsXml(doc) }] : []),
    ...doc.topics.flatMap((topic) => topicEntries(topic, version)),
  ]
  return createZip(entries)
}
