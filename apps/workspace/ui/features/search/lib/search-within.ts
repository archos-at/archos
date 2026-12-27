export const SEARCH_WITHIN_PARAM = 'within'
export const SEARCH_WITHIN_FOLDER = 'folder'

export type SearchWithin = 'folder' | 'shelf'

type ParamReader = Pick<URLSearchParams, 'get'> | null | undefined

export function searchWithinOf(params: ParamReader): SearchWithin {
  return params?.get(SEARCH_WITHIN_PARAM) === SEARCH_WITHIN_FOLDER ? 'folder' : 'shelf'
}

export function searchFolderOf(params: ParamReader): string | null {
  const folderId = params?.get('folder')?.trim() || null
  return folderId !== null && searchWithinOf(params) === 'folder' ? folderId : null
}

export function withSearchWithin(params: URLSearchParams, within: SearchWithin): URLSearchParams {
  if (within === 'folder') params.set(SEARCH_WITHIN_PARAM, SEARCH_WITHIN_FOLDER)
  else params.delete(SEARCH_WITHIN_PARAM)
  return params
}
