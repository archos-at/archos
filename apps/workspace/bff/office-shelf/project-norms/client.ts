import { json, request, type JsonFetch } from '@/lib/api/json-client'
import {
  placeProjectNormsResponseSchema,
  projectNormsResponseSchema,
  type PlaceProjectNormsBody,
  type PlaceProjectNormsResponse,
  type ProjectNormsResponse,
} from './wire'

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export const projectNormsPath = (projectId: string, folderId: string | null = null): string =>
  `/api/projects/${encodeURIComponent(projectId)}/norms${folderId ? `?folderId=${encodeURIComponent(folderId)}` : ''}`

export function fetchProjectNorms(
  projectId: string,
  folderId: string | null,
  run: JsonFetch = defaultFetch
): Promise<ProjectNormsResponse> {
  return request(run, projectNormsPath(projectId, folderId), {}, (value) => projectNormsResponseSchema.parse(value))
}

export function placeProjectNorms(
  projectId: string,
  body: PlaceProjectNormsBody,
  run: JsonFetch = defaultFetch
): Promise<PlaceProjectNormsResponse> {
  return request(run, projectNormsPath(projectId), json('POST', body), (value) =>
    placeProjectNormsResponseSchema.parse(value)
  )
}
