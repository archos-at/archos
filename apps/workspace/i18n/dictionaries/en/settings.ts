export const settings = {
  title: 'Settings',
  loading: 'Loading settings …',
  ariaLabel: 'Settings',
  savedAutomatically: 'Settings are saved automatically.',
  appearance: {
    uiTheme: 'UI Theme Options',
    uiThemeAria: 'UI theme',
  },
  language: {
    heading: 'Language',
    ariaLabel: 'Interface language',
  },
  openProfile: 'Open full profile',
  project: {
    nav: {
      label: 'Project settings',
      overview: 'Overview',
      members: 'Members',
      memory: 'Project memory',
      skills: 'Skills',
      usage: 'Usage & budget',
      documents: 'Documents & index',
      design: 'Appearance',
      references: 'Similar projects',
    },
    overview: {
      about: 'Project',
      sections: 'Sections',
      name: 'Name',
      briefing: 'Project profile',
      briefingEmpty: 'None yet',
      openSetup: 'Continue setup',
      unreadable: 'Not loaded',
      activity: {
        label: 'Activity',
        thisMonth: 'This month',
        asked: '{questions, plural, one {# question} other {# questions}} · {people, plural, one {# person} other {# people}}',
        none: 'No questions',
        questions: '{count, plural, one {# question} other {# questions}}',
        empty: 'No questions in the last 30 days.',
      },
      similar: {
        none: 'None',
      },
      usage: {
        ofLimit: '{spent} of {limit}',
        blocked: 'Limit reached',
      },
      documents: {
        count: '{count, plural, one {# document} other {# documents}}',
        empty: 'None yet',
      },
      memory: {
        notes: '{count, plural, one {# note} other {# notes}}',
        toReview: '{count} to review',
        empty: 'Still empty',
      },
      members: {
        empty: 'Nobody assigned',
      },
    },
    members: {
      title: 'Members',
      description:
        'Assign project roles to organization members. Organization admins always have access.',
    },
    memory: {
      readOnlyHint: 'You can read what {productName} remembers. Changing it needs write access to the project.',
    },
    usage: {
      title: 'Usage',
      description: 'Measured against the limits that would stop {productName} here.',
      today: 'Today',
      thisMonth: 'This month',
      requests: '{count, plural, one {# request} other {# requests}}',
      byModelTitle: 'By model, this month',
      empty: 'No usage recorded in this project this month.',
      limitTitle: 'Project limit',
      limitDescription:
        'A limit here stops {productName} in this project only, before the organization’s limit is reached. It can never exceed the organization’s limit.',
      noProjectLimit: 'No project limit. Only the organization’s limit applies.',
      orgCeiling: 'Organization limit: {limits}',
      orgCeilingNone: 'The organization has no limit set.',
      setLimit: 'Set limit',
      editLimit: 'Change limit',
      blockedProject: 'This project’s limit is exhausted. New requests here are blocked.',
      blockedOrganization: 'The organization’s limit is exhausted. New requests are blocked everywhere.',
    },
    documents: {
      uploadsTitle: 'Upload history',
      indexTitle: 'Knowledge index',
      indexDescription:
        'Rebuild the indexed content of every document in this project. Your files stay as they are.',
      reindexAction: 'Re-index project',
      reindexConfirmTitle: 'Re-index every document in this project?',
      reindexBusy: 'Re-indexing…',
      reindexStarted:
        'Re-indexing started. It runs in the background and carries on after a restart; the status of each document updates as it finishes.',
      reindexFailed: 'Re-indexing could not be started. Please try again.',
      knowledgeTitle: 'Knowledge base',
      knowledgeDescription: 'What {productName} has read from this project’s documents.',
      knowledgeLink: 'Open knowledge base',
      inboundMailTitle: 'Project mail address',
    },
  },
}
