// The audit schemas of a CAD program connected to the workspace, spread into
// `AUDIT_SCHEMAS` (`./schemas.mjs`, whose header holds the rules every entry follows).

export const CAD_AUDIT_SCHEMAS = /** @type {const} */ ({
  'cad.device.ended': {
    targets: [{ type: 'cad_device' }],
    metadata: { because: 'string', personId: 'string', name: 'string', platform: 'string' },
  },
  'cad.model.copies_deleted': {
    targets: [{ type: 'cad_model' }],
    metadata: { projectId: 'string', documentId: 'string', copies: 'number' },
  },
  'org.cad_reports.updated': {
    targets: [{ type: 'organization' }],
    metadata: { level: 'string', previous: 'string' },
  },
  'org.cad_updates.updated': {
    targets: [{ type: 'organization' }],
    metadata: { mode: 'string', previous: 'string', delayDays: 'number', approvedVersion: 'string', firstComputers: 'number' },
  },
  'platform.cad_release.rollout_set': {
    targets: [{ type: 'cad_release_version' }],
    metadata: { share: 'number', previous: 'number' },
  },
  'platform.cad_release.withdrawn': {
    targets: [{ type: 'cad_release_version' }],
    metadata: { reason: 'string' },
  },
})
