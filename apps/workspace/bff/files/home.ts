import type { DocumentScope } from '../db/schema/documents'

export interface Housed {
  scope: DocumentScope
  projectId: string | null
  conversationId: string | null
  ownerUserId: string | null
}

const UNFIT = /[^A-Za-z0-9_.:-]/g

function named(kind: string, id: string | null): string {
  if (!id) throw new Error(`a ${kind} file needs the id of its ${kind}`)
  return `${kind}.${id.replace(UNFIT, '_')}`.slice(0, 200)
}

export function homeOf(housed: Housed): string {
  switch (housed.scope) {
    case 'project':
      return named('project', housed.projectId)
    case 'session':
      return named('chat', housed.conversationId)
    case 'personal':
      return named('personal', housed.ownerUserId)
    case 'office_shelf':
      return 'office'
  }
}

export function uploadLinkHome(userId: string): string {
  return named('upload', userId)
}
