import type { HelpText } from '@/lib/features/help-text'

export const knowledge = {
  office_norms: {
    summary: 'File your office’s standards, commentaries and directives, so {productName} can rely on them.',
    when: [
      'The office has bought a new edition of an ÖNORM standard.',
      'A directive from the building authority should be taken into account for questions at the office.',
      'You want to see whether an edition you hold is still current.',
    ],
    steps: [
      'Open [[nav.sections.baseKnowledge]] and upload the files, if you may manage the office library.',
      'Check kind, designation and edition and choose [[baseKnowledge.norms.confirm]].',
      'If {productName} should read the text of a purchased standard, allow it on the standard with [[baseKnowledge.detail.allowAi]], if your licence permits.',
    ],
    ask: 'Which sound insulation standard does our office hold, and in which edition?',
  },
  law: {
    summary: 'Ask questions on building law and get the answer with the passage it rests on.',
    when: [
      'While designing it is unclear how wide the escape route has to be.',
      'The authority has a query and you need the exact passage.',
      'The client wants to know whether a terrace roof needs a permit.',
    ],
    steps: [
      'Open your project’s [[nav.sections.chat]].',
      'Ask your question and name the building and place, as far as the project does not know them yet.',
      'Under [[chat.answerSources.label]], click a source to read the passage yourself.',
    ],
    ask: 'How wide does the escape route in this building have to be? Give me the passage.',
  },
  web: {
    summary: 'Get current information from the web with its source, when your documents do not hold the answer.',
    when: [
      'You are looking for the data sheet of a window the client mentions.',
      'You want to know which manufacturers offer a roof membrane of this kind.',
      'Before writing an offer you need the opening hours and contacts of an authority.',
    ],
    steps: [
      'Ask in the [[nav.sections.chat]] and say that the web should be searched.',
      'Open the sources under [[chat.answerSources.label]] before you use anything.',
      'Administrators can switch [[organization.settings.webSearch]] off for the whole office.',
    ],
    ask: 'Search the web for the data sheet of this roof window and name the source.',
  },
} satisfies Record<string, HelpText>
