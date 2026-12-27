import type { HelpText } from '@/lib/features/help-text'

export const automation = {
  tasks: {
    summary: 'Describe recurring work once and have {productName} do it on schedule.',
    when: [
      'Every Monday the open points of the project should be summed up before the site meeting starts.',
      'When new drawings arrive from a consultant, you want them compared with the last issue.',
      'The day before a submission, you want one more check that all documents are there.',
    ],
    steps: [
      'In your project, open [[nav.sections.automation]] and choose [[tasks.create.task]].',
      'A chat opens. Say there what should be done and what should come out of it.',
      'Check the card with the instruction, the sources, the result and the approval, and choose [[tasks.proposal.createAndStart]] or [[tasks.proposal.createOnly]].',
      'Each run is a chat of its own. When {productName} is missing something, it asks there and waits for your answer.',
      'A result that needs approval is filed in the project only once you choose [[tasks.approval.approve]].',
      'Anyone who may work in the project can create automations. Only people with the admin role can give one a schedule.',
    ],
    ask: 'Every Monday at 7, check the open points in this project and sum them up for me.',
  },
  skills: {
    summary: 'Write down once how a piece of work should be done, so that {productName} follows it every time.',
    when: [
      'Your office always writes meeting minutes in the same structure.',
      'Before every drawing issue you check the same points in the title block.',
      'A new colleague should prepare fee proposals the way the office usually does.',
    ],
    steps: [
      'In your project, open [[nav.sections.settings]] and then [[settings.project.nav.skills]].',
      'Choose [[skills.toolbox.newSkill]].',
      'Enter a name and a description, then write the steps as you would explain them to a colleague.',
      'Have the draft checked with [[skills.editor.review.action]] and save it.',
      'Your own skills also live in your profile. Only people with the admin role can create skills for a project.',
    ],
    ask: 'Turn the way we write meeting minutes into a skill for this project.',
  },
} satisfies Record<string, HelpText>
