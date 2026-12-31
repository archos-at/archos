// The audit schemas of an office's own file server connected to the workspace, spread into
// `AUDIT_SCHEMAS` (`./schemas.mjs`, whose header holds the rules every entry follows).

export const FILE_SERVER_AUDIT_SCHEMAS = /** @type {const} */ ({
  'file_server.connected': {
    targets: [{ type: 'file_server' }],
    metadata: { name: 'string', platform: 'string', folders: 'number', byLink: 'boolean' },
  },
  'file_server.invitation_made': {
    targets: [{ type: 'file_server_invitation' }],
  },
  'file_server.invitation_withdrawn': {
    targets: [{ type: 'file_server_invitation' }],
  },
  'file_server.disconnected': {
    targets: [{ type: 'file_server' }],
    metadata: { because: 'string', name: 'string', platform: 'string' },
  },
  'file_server.removed': {
    targets: [{ type: 'file_server' }],
    metadata: { name: 'string', platform: 'string' },
  },
  'file_server.folder_linked': {
    targets: [{ type: 'project' }, { type: 'file_server' }],
    metadata: { folder: 'string', nameWithheld: 'boolean' },
  },
  'file_server.folder_followed': {
    targets: [{ type: 'project' }, { type: 'file_server' }],
    metadata: { from: 'string', folder: 'string', nameWithheld: 'boolean' },
  },
  'file_server.folder_unlinked': {
    targets: [{ type: 'project' }, { type: 'file_server' }],
    metadata: { folder: 'string', nameWithheld: 'boolean' },
  },
  'file_server.save_started': {
    targets: [{ type: 'document' }, { type: 'file_server' }],
    metadata: { projectId: 'string', folder: 'string', filename: 'string', fileSize: 'number', nameWithheld: 'boolean' },
  },
  'file_server.save_ended': {
    targets: [{ type: 'document' }, { type: 'file_server' }],
    metadata: { projectId: 'string', folder: 'string', filename: 'string', fileSize: 'number', outcome: 'string', nameWithheld: 'boolean' },
  },
})
