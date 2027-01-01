import type { FolderRequest } from '@/lib/file-server/wire'

export interface BriefedFile {
  name: string
  href: string
  at: string | null
}

export interface BriefedPerson {
  userId: string
  name: string
  email: string | null
}

export type ProjectBriefing =
  | { kind: 'files'; files: BriefedFile[] }
  | { kind: 'folder'; projectId: string; folder: FolderRequest }
  /** Nobody can tell the person who set the project up more about it: its documents are what is missing. */
  | { kind: 'documents'; projectId: string }
  /** Who leads the project; everybody else on it when nobody is named as leading. */
  | { kind: 'ask'; projectName: string; toAsk: BriefedPerson[]; areLeads: boolean; asksInChat: boolean }
