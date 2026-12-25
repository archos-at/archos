import { json, request, type JsonFetch } from '@/lib/api/json-client'
import {
  folderNormsDecisionSchema,
  folderNormsSchema,
  type DecideFolderNormsBody,
  type FolderNorms,
  type FolderNormsDecision,
} from './folder-norms-wire'

export const folderNormsPath = (folderId: string) => `/api/office-shelf/folders/${encodeURIComponent(folderId)}/norms`

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export function fetchFolderNorms(folderId: string): Promise<FolderNorms> {
  return request(defaultFetch, folderNormsPath(folderId), {}, (value) => folderNormsSchema.parse(value))
}

export function decideFolderNorms(folderId: string, body: DecideFolderNormsBody): Promise<FolderNormsDecision> {
  return request(defaultFetch, folderNormsPath(folderId), json('POST', body), (value) =>
    folderNormsDecisionSchema.parse(value)
  )
}
