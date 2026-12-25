export const references = {
  intro: 'Closed projects of the office that resemble this one. {productName} draws on them in chat as precedents.',
  basis: {
    title: 'Compared by',
    fact: '{label}: {value}',
    missing: 'Still missing from the brief: {facts}.',
  },
  empty: {
    title: 'No closed projects in the office yet.',
    description: 'Once a project is closed it appears here, with what it shares with this one.',
  },
  noneAlike: 'No closed project shares a trait with this one yet.',
  others: {
    title: 'Other closed projects',
    description: 'Nothing in common with this project recorded, newest first.',
  },
  more: '… and {count, plural, one {# more closed project} other {# more closed projects}}, which {productName} also searches in chat.',
  ask: {
    action: 'Ask {productName}',
    question: 'What can we take from the project “{name}” for this project?',
  },
  fields: {
    period: 'Period',
    bundesland: 'Federal state',
    oibEdition: 'OIB edition',
    oibEditionValue: 'OIB guidelines {edition}',
    sharedTraits: 'In common',
    unconfirmed: 'from the documents, unconfirmed',
  },
  decisions: {
    title: 'Decisions',
    kind: {
      decision: 'Decision',
      constraint: 'Constraint',
    },
    origin: {
      person: 'Confirmed by a person',
      documents: 'From the documents',
      agent: 'Noted by {productName}',
    },
    source: '{file}, p. {page}',
    sourceWithoutPage: '{file}',
  },
  permits: {
    title: 'Permits and conditions',
    kind: {
      approval: 'Permit',
      information_request: 'Request for information',
      refusal: 'Refusal',
      other: 'Other notice',
    },
    requirementKind: {
      condition: 'Condition',
      information_request: 'Request for information',
      note: 'Note',
    },
    issuedOn: 'Issued {date}',
  },
  summary:
    '{decisions, plural, one {# decision} other {# decisions}} · {permits, plural, one {# permit} other {# permits}}',
}
