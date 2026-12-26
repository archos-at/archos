import type { HelpText } from '@/lib/features/help-text'

export const projects = {
  overview: {
    summary: 'Create a new project, open a running one and find knowledge from earlier projects.',
    when: [
      'A new commission arrives and its documents should live in one place.',
      'You switch between several sites in one morning and want to get into the right project quickly.',
      'You know the office has solved a detail before, but not in which project.',
    ],
    steps: [
      'Open the [[projects.portfolio.title]] and search by name, place or client.',
      'Click a project to open it.',
      'For a new one, choose [[projects.dialog.newProject]], enter the name and confirm with [[projects.form.submit]].',
    ],
    ask: 'Look through our other projects for how we solved the parapet detail on flat roofs.',
  },
  setup: {
    summary: 'Hand over the documents and have the project profile built from them.',
    when: [
      'You take over a project whose folders have grown over months.',
      'The client has sent a bundle of drawings and permits and you need an overview quickly.',
    ],
    steps: [
      'After creating the project, check its details, add the people involved and choose [[intakeProjectStep.next]].',
      'With [[intakeFilingStep.choose.pickFolder]] you hand over the whole project folder. {productName} preselects what is uploaded; [[intakeFilingStep.choice.adjust]] lets you change that.',
      'Answer the follow-up questions or skip them, and finally check the profile.',
      'With [[intakeShell.head.later]] you can close the setup at any time and continue later from the project overview.',
    ],
    ask: 'Tell me what is still missing in this project’s setup and fill in what the documents say.',
  },
  settings: {
    summary: 'Keep a project’s name, briefing and status up to date and see similar projects.',
    when: [
      'The client has renamed the scheme.',
      'A project is on hold because financing is still open.',
      'Handover is done and the project should stay as a reference.',
    ],
    steps: [
      'In the project, open [[nav.sections.settings]] in the side bar.',
      'There you see the name, briefing and similar projects and open what you want to change.',
      'If you may change the status, you find [[projects.lifecycle.card.pause]] and [[projects.lifecycle.card.close]] further down.',
    ],
  },
  members: {
    summary: 'Decide who in the office may read, work in or manage a project.',
    when: [
      'A colleague joins for the construction drawings.',
      'An intern should read the documents but change nothing.',
    ],
    steps: [
      'If you manage the project, open [[nav.sections.settings]] and then [[settings.project.members.title]].',
      'Choose [[members.invite.title]], find the person and give them a role.',
      'You can later change or withdraw the role directly in the list.',
    ],
  },
  usage: {
    summary: 'See how much a project has used and give it a limit of its own.',
    when: [
      'Before month end you want to know how much room the project still has.',
      'A fixed-fee project should not use more than a set amount.',
    ],
    steps: [
      'If you manage budgets, open [[nav.sections.settings]] and then [[settings.project.nav.usage]].',
      'You see what was used today and this month.',
      'With [[settings.project.usage.setLimit]] you cap this project within the organisation’s limit.',
    ],
  },
} satisfies Record<string, HelpText>
