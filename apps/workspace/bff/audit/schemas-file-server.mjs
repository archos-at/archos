// The audit schemas of an office's own file server connected to the workspace, spread into
// `AUDIT_SCHEMAS` (`./schemas.mjs`, whose header holds the rules every entry follows).

export const FILE_SERVER_AUDIT_SCHEMAS = /** @type {const} */ ({
  'file_server.connected': {
    targets: [{ type: 'file_server' }],
    metadata: { name: 'string', platform: 'string', folders: 'number' },
  },
  'file_server.disconnected': {
    targets: [{ type: 'file_server' }],
    metadata: { because: 'string', name: 'string', platform: 'string' },
  },
  'file_server.folder_linked': {
    targets: [{ type: 'project' }, { type: 'file_server' }],
  },
  'file_server.folder_unlinked': {
    targets: [{ type: 'project' }, { type: 'file_server' }],
  },
  'file_server.file_saved': {
    targets: [{ type: 'document' }, { type: 'file_server' }],
    metadata: { projectId: 'string', fileSize: 'number' },
  },
})
