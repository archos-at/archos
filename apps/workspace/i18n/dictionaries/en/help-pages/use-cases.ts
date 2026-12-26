import type { UseCaseText } from '@/lib/features/help-text'

export const useCases = {
  'run-project': {
    summary: 'Know what is decided, what is open and who is working on it, from the first day to the handover.',
    when: [
      'A commission comes in and its documents are scattered.',
      'After the meeting, everyone should know what there is to do.',
      'Half a year later, someone asks why it was decided that way.',
    ],
  },
  'plans-and-models': {
    summary: 'View, measure, compare and check plans and models before they leave the office.',
    when: [
      'The submission is tomorrow and someone should look it over once more.',
      'A new version of a plan arrives and you want to know what changed.',
      'You need dimensions, areas or quantities that are written down nowhere.',
    ],
  },
  'create-documents': {
    summary: 'Reports, letters, lists and notes grow out of what the project already holds.',
    when: [
      'The client is waiting for a report on where things stand.',
      'A site visit with photos should become a file note.',
      'A table or presentation should look like everything else from your office.',
    ],
  },
  'hand-over-work': {
    summary: 'Hand over work that {productName} does for you, once or every week.',
    when: [
      'Something has to be done every Monday and nobody likes to think of it.',
      'Your office has a set way of doing things that not everyone knows by heart.',
      'You want to see and release the result, but not to sit over it yourself.',
    ],
  },
  'files-and-mail': {
    summary: 'Documents and emails are where everyone on the project finds them.',
    when: [
      'The plan is somewhere in an email from last month.',
      'A consultant sends twenty files at once.',
      'You are looking for something and only remember what it was about.',
    ],
  },
  'work-together': {
    summary: 'Show, ask and hand over without anything getting lost in an inbox.',
    when: [
      'A colleague should carry on where you stopped.',
      'You need a decision from someone who is on site right now.',
      'A consultant should comment on the plan.',
    ],
  },
  'find-answers': {
    summary: 'Answers from your projects, your office’s knowledge, the web and building law, each with its source.',
    when: [
      'Someone on the phone asks something that is in one of a hundred documents.',
      'You want to know how your office solved it last time.',
      'You need the passage you can show to the authority.',
    ],
  },
  'run-office': {
    summary: 'Keep people, costs and standards in hand, and keep what the office has learned.',
    when: [
      'Someone new starts and should be able to work on the first day.',
      'Everything that leaves the office should look the same.',
      'What was learned in one project should be known in the next.',
    ],
  },
} satisfies Record<string, UseCaseText>
