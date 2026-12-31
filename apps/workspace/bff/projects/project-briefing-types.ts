import type { FolderRequest } from '@/lib/file-server/wire'

export interface BriefedFile {
  name: string
  href: string
  at: string | null
  begins?: string | null
}

export interface BriefedPerson {
  userId: string
  name: string
  email: string | null
}

export interface ProjectBriefing {
  projectId: string
  projectName: string
  phase: string | null
  /** Who leads the project; everybody else on it when nobody is named as leading. */
  toAsk: BriefedPerson[]
  areLeads: boolean
  asksInChat: boolean
  /** What others filed last; null where only the reader filed something so far. */
  documents: BriefedFile[] | null
  decisions: BriefedFile[]
  folderToAskFor: FolderRequest | null
}

/** The newest files in the project's folders on the office's server; null where there is nothing to look into. */
export type BriefedServer = { files: BriefedFile[] } | null
