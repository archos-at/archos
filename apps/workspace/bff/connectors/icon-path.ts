/** Where the app shows a connector's picture from. Without `version` it still loads, or answers 404 where there is none. */
export const connectorIconPath = (id: string, version?: string): string =>
  `/api/connectors/${id}/icon${version ? `?v=${version}` : ''}`

/** Where the app shows a listed service's picture from. Without `version` it was not looked for yet, or there is none. */
export const directoryIconPath = (id: string, version?: string | null): string =>
  `/api/connectors/directory/icon?${new URLSearchParams({ id, ...(version ? { v: version } : {}) })}`
