import {
  cameraSchema,
  IFC_GLOBAL_ID,
  MAX_CLIPPING_PLANES,
  MAX_SNAPSHOT_BYTES,
  MAX_VIEWPOINT_COLORINGS,
  MAX_VIEWPOINT_SELECTION,
  MAX_VISIBILITY_EXCEPTIONS,
  type ClippingPlane,
  type ParsedViewpoint,
  type SnapshotType,
  type Vec3,
  type ViewpointCamera,
} from '@/lib/annotations/viewpoint-wire'
import { openBcfArchive, type BcfArchive } from './archive'
import type { BcfComment, BcfFileRef, BcfRead, BcfSnapshot, BcfTopicRead, BcfTopicUnread, BcfViewCuts, BcfViewpointRead } from './model'
import { BcfXmlError, childNamed, childrenNamed, childText, descendantsNamed, parseBcfXml, type XmlElement } from './xml'

export const DEFAULT_ASPECT_RATIO = 16 / 9

const ASPECT_RANGE = [0.1, 10] as const
const FIELD_OF_VIEW_RANGE = [1, 179] as const

const decoder = new TextDecoder('utf-8', { fatal: false })
const textOf = (bytes: Uint8Array): string => decoder.decode(bytes).replace(/^\uFEFF/, '')

function parsed(bytes: Uint8Array | null): XmlElement | null {
  if (!bytes) return null
  try {
    return parseBcfXml(textOf(bytes))
  } catch (error) {
    if (error instanceof BcfXmlError) return null
    throw error
  }
}

function versionOf(files: BcfArchive): BcfRead['version'] {
  const id = parsed(files.read('bcf.version'))?.attributes.VersionId?.trim()
  if (!id) return null
  if (id.startsWith('3.')) return '3.0'
  if (id.startsWith('2.1')) return '2.1'
  if (id.startsWith('2.0')) return '2.0'
  return null
}

const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i

/** An `xs:dateTime`, one without an offset read as UTC. */
export const instant = (value: string | null): Date | null => {
  const trimmed = value?.trim()
  if (!trimmed || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) return null
  const date = new Date(HAS_OFFSET.test(trimmed) ? trimmed : `${trimmed}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

export function xsBoolean(value: string | undefined, fallback: boolean): boolean {
  const trimmed = value?.trim()
  if (trimmed === 'true' || trimmed === '1') return true
  if (trimmed === 'false' || trimmed === '0') return false
  return fallback
}

/** Lowercase, braces stripped, as some Windows writers wrap it. */
export const normalGuid = (value: string | undefined | null): string => (value ?? '').trim().replace(/^\{(.*)\}$/, '$1').trim().toLowerCase()

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

const finite = (value: string | null): number | null => {
  if (value === null) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function vec(element: XmlElement | null): Vec3 | null {
  const [x, y, z] = ['X', 'Y', 'Z'].map((axis) => finite(childText(element, axis)))
  return x === null || y === null || z === null ? null : { x, y, z }
}

function cameraOf(info: XmlElement): { camera: ViewpointCamera; clamped: boolean } | null {
  const perspective = childNamed(info, 'PerspectiveCamera')
  const element = perspective ?? childNamed(info, 'OrthogonalCamera')
  if (!element) return null
  const aspect = finite(childText(element, 'AspectRatio'))
  const fieldOfView = finite(childText(element, 'FieldOfView'))
  const aspectRatio = aspect === null || aspect <= 0 ? DEFAULT_ASPECT_RATIO : clamp(aspect, ...ASPECT_RANGE)
  const field = fieldOfView === null || fieldOfView <= 0 ? null : clamp(fieldOfView, ...FIELD_OF_VIEW_RANGE)
  const shared = {
    position: vec(childNamed(element, 'CameraViewPoint')),
    direction: vec(childNamed(element, 'CameraDirection')),
    up: vec(childNamed(element, 'CameraUpVector')),
    aspectRatio,
  }
  const candidate = perspective
    ? { type: 'perspective', ...shared, fieldOfView: field }
    : { type: 'orthographic', ...shared, viewToWorldScale: finite(childText(element, 'ViewToWorldScale')) }
  const result = cameraSchema.safeParse(candidate)
  if (!result.success) return null
  const clamped = (aspect !== null && aspect > 0 && aspect !== aspectRatio) || (perspective !== null && fieldOfView !== null && field !== fieldOfView)
  return { camera: result.data, clamped }
}

function globalIdsOf(components: readonly XmlElement[]): { ids: string[]; dropped: number } {
  const ids = new Set<string>()
  let dropped = 0
  for (const component of components) {
    const id = component.attributes.IfcGuid?.trim() ?? ''
    if (IFC_GLOBAL_ID.test(id)) ids.add(id)
    else dropped += 1
  }
  return { ids: [...ids], dropped }
}

function planesOf(info: XmlElement): { planes: ClippingPlane[]; dropped: number } {
  const planes: ClippingPlane[] = []
  let dropped = 0
  for (const plane of childrenNamed(childNamed(info, 'ClippingPlanes'), 'ClippingPlane')) {
    const location = vec(childNamed(plane, 'Location'))
    const direction = vec(childNamed(plane, 'Direction'))
    const usable = location && direction && Math.hypot(direction.x, direction.y, direction.z) > 0
    if (usable && planes.length < MAX_CLIPPING_PLANES) planes.push({ location, direction })
    else dropped += 1
  }
  return { planes, dropped }
}

const COLOR = /^[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/

function componentsOf(info: XmlElement) {
  const components = childNamed(info, 'Components')
  const selected = globalIdsOf(childrenNamed(childNamed(components, 'Selection'), 'Component'))
  const visibility = childNamed(components, 'Visibility')
  const exceptions = globalIdsOf(descendantsNamed(childNamed(visibility, 'Exceptions'), 'Component')).ids
  const defaultVisibility = visibility ? xsBoolean(visibility.attributes.DefaultVisibility, false) : true
  const visibilityCut = exceptions.length > MAX_VISIBILITY_EXCEPTIONS
  const colors = childrenNamed(childNamed(components, 'Coloring'), 'Color').map((color) => {
    const ids = globalIdsOf(descendantsNamed(color, 'Component')).ids
    return { color: color.attributes.Color?.trim() ?? '', globalIds: ids.slice(0, MAX_VIEWPOINT_SELECTION) }
  })
  const usable = colors.filter((entry) => COLOR.test(entry.color) && entry.globalIds.length > 0)
  return {
    components: {
      selection: selected.ids.slice(0, MAX_VIEWPOINT_SELECTION),
      ...(visibilityCut ? { defaultVisibility: true, exceptions: [] } : { defaultVisibility, exceptions }),
      coloring: usable.slice(0, MAX_VIEWPOINT_COLORINGS),
    },
    selectionCut: selected.dropped + Math.max(0, selected.ids.length - MAX_VIEWPOINT_SELECTION),
    coloringCut: colors.length - Math.min(usable.length, MAX_VIEWPOINT_COLORINGS),
    visibilityCut,
  }
}

const PNG = [0x89, 0x50, 0x4e, 0x47]
const JPEG = [0xff, 0xd8, 0xff]
const startsWith = (bytes: Uint8Array, magic: readonly number[]) => magic.every((byte, index) => bytes[index] === byte)

function snapshotOf(files: BcfArchive, path: string | null): { snapshot: BcfSnapshot | null; cut: BcfViewCuts['snapshot'] } {
  if (!path) return { snapshot: null, cut: null }
  const declared = files.declaredSize(path)
  if (declared === null || declared === 0) return { snapshot: null, cut: 'missing' }
  if (declared > MAX_SNAPSHOT_BYTES) return { snapshot: null, cut: 'too_large' }
  const bytes = files.read(path) ?? new Uint8Array(0)
  const contentType: SnapshotType | null = startsWith(bytes, PNG) ? 'image/png' : startsWith(bytes, JPEG) ? 'image/jpeg' : null
  if (!contentType) return { snapshot: null, cut: 'not_an_image' }
  return { snapshot: { contentType, bytes }, cut: null }
}

const inFolder = (folder: string, name: string | null): string | null =>
  name && !name.includes('/') && !name.includes('\\') ? `${folder}/${name}` : null

interface ViewRef {
  guid: string | null
  bcfv: string
  snapshot: string | null
}

function readView(files: BcfArchive, ref: ViewRef): BcfViewpointRead | null {
  const info = parsed(files.read(ref.bcfv))
  if (!info) return null
  const read = cameraOf(info)
  const statesCamera = childNamed(info, 'PerspectiveCamera') ?? childNamed(info, 'OrthogonalCamera')
  if (!read && statesCamera) return null
  const { planes, dropped } = planesOf(info)
  const { components, selectionCut, coloringCut, visibilityCut } = componentsOf(info)
  if (!read && components.selection.length === 0) return null
  const { snapshot, cut } = snapshotOf(files, ref.snapshot)
  const view: ParsedViewpoint = { camera: read?.camera ?? null, clippingPlanes: planes, components, pin: null }
  return {
    guid: ref.guid || normalGuid(info.attributes.Guid) || ref.bcfv.slice(ref.bcfv.indexOf('/') + 1).replace(/\.bcfv$/i, '').toLowerCase(),
    view,
    snapshot,
    cuts: { planes: dropped, selection: selectionCut, coloring: coloringCut, visibility: visibilityCut, snapshot: cut, camera: read?.clamped ?? false },
  }
}

function viewRefs(files: BcfArchive, markup: XmlElement, topic: XmlElement, folder: string): ViewRef[] {
  const listed = [...childrenNamed(childNamed(topic, 'Viewpoints'), 'ViewPoint'), ...childrenNamed(markup, 'Viewpoints')]
  const seen = new Set<string>()
  const refs = listed.flatMap((entry) => {
    const bcfv = inFolder(folder, childText(entry, 'Viewpoint'))
    if (!bcfv || seen.has(bcfv)) return []
    seen.add(bcfv)
    return [{ guid: normalGuid(entry.attributes.Guid) || null, bcfv, snapshot: inFolder(folder, childText(entry, 'Snapshot')) }]
  })
  if (refs.length > 0) return refs
  const legacy = `${folder}/viewpoint.bcfv`
  if (!files.has(legacy)) return []
  const legacySnapshot = `${folder}/snapshot.png`
  return [{ guid: null, bcfv: legacy, snapshot: files.has(legacySnapshot) ? legacySnapshot : null }]
}

function commentsOf(markup: XmlElement, topic: XmlElement): BcfComment[] {
  const elements = [...childrenNamed(childNamed(topic, 'Comments'), 'Comment'), ...childrenNamed(markup, 'Comment')]
  return elements.flatMap((comment, index) => {
    const text = childText(comment, 'Comment')
    const viewpointGuid = normalGuid(childNamed(comment, 'Viewpoint')?.attributes.Guid) || null
    if (!text && !viewpointGuid) return []
    return [
      {
        guid: normalGuid(comment.attributes.Guid) || `comment-${index + 1}`,
        date: instant(childText(comment, 'Date')),
        author: childText(comment, 'Author'),
        text: text ?? '',
        modifiedDate: instant(childText(comment, 'ModifiedDate')),
        modifiedAuthor: childText(comment, 'ModifiedAuthor'),
        viewpointGuid,
      },
    ]
  })
}

function labelsOf(topic: XmlElement): string[] {
  const labels = childrenNamed(topic, 'Labels').flatMap((element) => {
    const nested = childrenNamed(element, 'Label')
    return nested.length > 0 ? nested.map((label) => label.text.trim()) : [element.text.trim()]
  })
  return [...new Set(labels.filter((label) => label !== ''))]
}

function filesOf(markup: XmlElement): BcfFileRef[] {
  const header = childNamed(markup, 'Header')
  const files = [...childrenNamed(header, 'File'), ...childrenNamed(childNamed(header, 'Files'), 'File')]
  return files.map((file) => ({
    ifcProject: file.attributes.IfcProject?.trim() || null,
    filename: childText(file, 'Filename'),
    date: instant(childText(file, 'Date')),
  }))
}

function relatedOf(topic: XmlElement): string[] {
  const related = [...childrenNamed(topic, 'RelatedTopic'), ...childrenNamed(childNamed(topic, 'RelatedTopics'), 'RelatedTopic')]
  return [...new Set(related.map((element) => normalGuid(element.attributes.Guid)).filter((guid) => guid !== ''))]
}

function readTopic(files: BcfArchive, folder: string, bytes: Uint8Array): BcfTopicRead | BcfTopicUnread {
  const markup = parsed(bytes)
  if (!markup) return { folder, reason: 'bad_xml' }
  const topic = childNamed(markup, 'Topic')
  if (!topic) return { folder, reason: 'no_topic' }
  const refs = viewRefs(files, markup, topic, folder)
  const viewpoints = refs.flatMap((ref) => readView(files, ref) ?? [])
  return {
    folder,
    guid: normalGuid(topic.attributes.Guid) || folder.toLowerCase(),
    title: childText(topic, 'Title'),
    description: childText(topic, 'Description'),
    topicType: topic.attributes.TopicType?.trim() || null,
    topicStatus: topic.attributes.TopicStatus?.trim() || null,
    priority: childText(topic, 'Priority'),
    labels: labelsOf(topic),
    assignedTo: childText(topic, 'AssignedTo'),
    dueDate: childText(topic, 'DueDate'),
    stage: childText(topic, 'Stage'),
    serverAssignedId: topic.attributes.ServerAssignedId?.trim() || childText(topic, 'Index'),
    creationDate: instant(childText(topic, 'CreationDate')),
    creationAuthor: childText(topic, 'CreationAuthor'),
    modifiedDate: instant(childText(topic, 'ModifiedDate')),
    modifiedAuthor: childText(topic, 'ModifiedAuthor'),
    files: filesOf(markup),
    relatedTopics: relatedOf(topic),
    comments: commentsOf(markup, topic),
    viewpoints,
    viewpointsWithoutCamera: refs.length - viewpoints.length,
  }
}

const isRead = (entry: BcfTopicRead | BcfTopicUnread): entry is BcfTopicRead => 'guid' in entry

/** Every topic of an untrusted BCF file; refuses the archive with `BcfArchiveError`. Reads only what a topic names. */
export function readBcf(bytes: Uint8Array): BcfRead {
  const files = openBcfArchive(bytes)
  const topics: BcfTopicRead[] = []
  const unread: BcfTopicUnread[] = []
  for (const path of files.paths) {
    const match = /^([^/]+)\/markup\.bcf$/i.exec(path)
    if (!match) continue
    const entry = readTopic(files, match[1], files.read(path) ?? new Uint8Array(0))
    if (isRead(entry)) topics.push(entry)
    else unread.push(entry)
  }
  return { version: versionOf(files), topics, unread }
}
