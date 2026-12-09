import type { ParsedViewpoint, SnapshotType } from '@/lib/annotations/viewpoint-wire'

export const BCF_WRITE_VERSIONS = ['2.1', '3.0'] as const
export type BcfWriteVersion = (typeof BCF_WRITE_VERSIONS)[number]

export interface BcfSnapshot {
  contentType: SnapshotType
  bytes: Uint8Array
}

export interface BcfFileRef {
  ifcProject: string | null
  filename: string | null
  date: Date | null
}

export interface BcfComment {
  guid: string
  date: Date | null
  author: string | null
  text: string
  modifiedDate: Date | null
  modifiedAuthor: string | null
  viewpointGuid: string | null
}

export interface BcfViewpoint {
  guid: string
  view: ParsedViewpoint
  snapshot: BcfSnapshot | null
}

export interface BcfTopic {
  guid: string
  title: string
  description: string | null
  topicType: string | null
  topicStatus: string | null
  priority: string | null
  labels: string[]
  assignedTo: string | null
  /** `xs:dateTime` as written. */
  dueDate: string | null
  stage: string | null
  serverAssignedId: string | null
  creationDate: Date | null
  creationAuthor: string | null
  modifiedDate: Date | null
  modifiedAuthor: string | null
  files: BcfFileRef[]
  relatedTopics: string[]
  comments: BcfComment[]
  viewpoints: BcfViewpoint[]
}

/** What 3.0's `extensions.xml` declares; 2.1 has no such file and the writer leaves it out. */
export interface BcfExtensions {
  topicTypes: string[]
  topicStatuses: string[]
  priorities: string[]
  topicLabels: string[]
  stages: string[]
  users: string[]
}

export interface BcfDocument {
  /** `project.bcfp` is written only with an id: both versions' schemas require `ProjectId`. */
  projectId?: string | null
  projectName: string | null
  topics: BcfTopic[]
  extensions: BcfExtensions
}

export interface BcfViewCuts {
  planes: number
  selection: number
  coloring: number
  visibility: boolean
  snapshot: 'too_large' | 'not_an_image' | 'missing' | null
  camera: boolean
}

export interface BcfViewpointRead extends BcfViewpoint {
  cuts: BcfViewCuts
}

export interface BcfTopicRead extends Omit<BcfTopic, 'viewpoints' | 'title'> {
  folder: string
  title: string | null
  viewpoints: BcfViewpointRead[]
  viewpointsWithoutCamera: number
}

export interface BcfTopicUnread {
  folder: string
  reason: 'bad_xml' | 'no_topic'
}

export interface BcfRead {
  version: '2.0' | '2.1' | '3.0' | null
  topics: BcfTopicRead[]
  unread: BcfTopicUnread[]
}
