export const INVITATION_AUDIT_SCHEMAS = /** @type {const} */ ({
  'org.invitation.sent': {
    targets: [{ type: 'organization' }],
    metadata: { invitationId: 'string', role: 'string' },
  },
  'org.invitation.resent': {
    targets: [{ type: 'organization' }],
    metadata: { invitationId: 'string', role: 'string' },
  },
  'org.invitation.withdrawn': {
    targets: [{ type: 'organization' }],
    metadata: { invitationId: 'string', role: 'string' },
  },
  'org.invitation.accepted': {
    targets: [{ type: 'organization' }],
    metadata: { invitationId: 'string', role: 'string' },
  },
  'project.invitation.added': {
    targets: [{ type: 'project' }],
    metadata: { invitationId: 'string', roleSlug: 'string' },
  },
})
