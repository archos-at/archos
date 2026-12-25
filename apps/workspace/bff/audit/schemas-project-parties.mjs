// The audit schemas of a project's parties and their address rules (KAN-34), spread into
// `AUDIT_SCHEMAS` (`./schemas.mjs`, whose header holds the rules every entry follows).

export const PROJECT_PARTY_AUDIT_SCHEMAS = /** @type {const} */ ({
  'project.party.added': {
    targets: [{ type: 'project' }],
    metadata: { partyId: 'string' },
  },
  'project.party.changed': {
    targets: [{ type: 'project' }],
    metadata: { partyId: 'string' },
  },
  'project.party.deleted': {
    targets: [{ type: 'project' }],
    metadata: { partyId: 'string' },
  },
  'project.party.address_added': {
    targets: [{ type: 'project' }],
    metadata: { partyId: 'string', ruleId: 'string', kind: 'string' },
  },
  'project.party.address_deleted': {
    targets: [{ type: 'project' }],
    metadata: { partyId: 'string', ruleId: 'string' },
  },
})
