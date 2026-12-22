export const members = {
  header: {
    eyebrow: 'Access',
    title: '{name} members',
    projectFallback: 'Project',
    descriptionManage:
      'Grant organization members access to this project by assigning a project role, or set no access to remove them.',
    descriptionReadOnly:
      'Everyone with access to this project. Only project admins can change roles or add members.',
  },
  roles: {
    'project-viewer': 'Viewer',
    'project-contributor': 'Contributor',
    'project-editor': 'Editor',
    'project-admin': 'Admin',
  },
  roleDescriptions: {
    'project-viewer':
      'Cannot ask {productName} or change anything. Can read project content, files, and conversations.',
    'project-contributor':
      'Can read and ask {productName} in this project, but not change its documents or memory.',
    'project-editor': 'Can read, ask {productName}, edit documents, and update the project profile and memory. Cannot manage members.',
    'project-admin': 'Can do everything in the project, including managing its settings, members, and roles.',
  },
  validation: {
    emailRequired: 'Email is required',
    emailInvalid: 'Enter a valid email address',
  },
  errors: {
    loadFailed: 'Failed to load members',
    updateFailed: 'Failed to update role',
    loadTitle: "Couldn't load members",
    actionTitle: 'Access update failed',
    lastAdmin:
      'This project must keep at least one admin. Make someone else an admin before removing or changing this one.',
  },
  invite: {
    title: 'Add a member',
    description: 'Grant an existing organization member access to this project.',
    memberLabel: 'Member',
    searchPlaceholder: 'Search by name or email',
    suggestionsAria: 'Matching organization members',
    noSuggestions: 'No organization members match. New teammates must join the organization first.',
    noSuggestionsInvite: 'Not in the office yet? Type the full email address and you can invite them.',
    office: {
      offer: '{email} is not in your office yet.',
      send: 'Invite to the office',
      sending: 'Sending',
      sent: 'Invitation sent to {email}. Once they have joined, give them a role in this project here.',
      alreadyInvited: '{email} is already invited but has not joined yet.',
    },
    roleLabel: 'Role',
    submit: 'Add member',
    notFound:
      'No organization member uses that email. They need to join the organization before they can be added to this project.',
    success: '{name} now has {role} access to this project.',
    alreadyHasRole: '{name} already has {role} access to this project — nothing to change.',
  },
  readOnly: {
    title: 'Read-only access',
    description:
      'You can see everyone on this project. Only project admins can change roles or add members.',
  },
  roster: {
    title: 'Members',
    counts: '{active} with access to this project · {total} in the organization.',
    searchPlaceholder: 'Search by name or email',
    searchAria: 'Search project members',
    saving: 'saving',
    roleForMember: 'Project role for {name}',
    noAccessOption: 'No project access',
    noAccess: 'No access',
    officeAccess: 'Always has access',
    officeAccessNote: 'Manages the office, so every project is open to them.',
    youBadge: 'You',
    emptyTitle: 'No members yet',
    emptyDescription: 'Organization members you add will appear here with their project role.',
    noMatchTitle: 'No matching members',
    noMatchDescription: 'No one matches your search. Clear it to see the full roster.',
    clearSearch: 'Clear search',
  },
  confirm: {
    selfChangeTitle: 'Change your own role?',
    selfChangeDescription:
      "You're about to change your own project role to {role}. If the new role can't manage members, you won't be able to undo this yourself — another project admin would have to.",
    selfChangeConfirm: 'Change my role',
    selfRemoveTitle: 'Remove your own access?',
    selfRemoveDescription:
      "You're about to remove your own access to this project. You'll lose the ability to see or manage it, and will need another project admin to add you back.",
    selfRemoveConfirm: 'Remove my access',
    roleChangeTitle: 'Change their role instead?',
    roleChangeDescription:
      '{name} already has {from} access to this project. "Add member" would change their role to {to} rather than adding someone new.',
    roleChangeConfirm: 'Change role to {role}',
  },
}
