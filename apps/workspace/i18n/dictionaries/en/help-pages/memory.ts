import type { HelpText } from '@/lib/features/help-text'

export const memory = {
  personal: {
    summary: '{productName} remembers how you work, and only you see these notes.',
    when: [
      'You always want short answers that name their source.',
      'You are in charge of tendering at the office and do not want to explain that each time.',
      'An old note about you is no longer true and should go.',
    ],
    steps: [
      'Open [[nav.userMenu.memory]] in the user menu.',
      'Choose [[personalMemory.add]], write one sentence and choose [[personalMemory.addSubmit]].',
      'You can pin, edit or remove notes.',
    ],
    ask: 'Remember that I want short answers that name their source.',
  },
  project: {
    summary: 'Record a project’s decisions and quirks so that everyone on the team and {productName} know them.',
    when: [
      'The client has decided on the façade in the meeting.',
      'Someone new joins the project and should know what matters.',
      'An old assumption no longer holds and should not be used any more.',
    ],
    steps: [
      'Open [[nav.sections.settings]] and then [[settings.project.nav.memory]].',
      'Choose [[projects.memory.addMemory]] and write a short note that makes sense on its own.',
      'Check what {productName} noted itself and mark what is right with [[projects.memory.confirm]].',
      'Edit or remove what is wrong, if you may edit the project.',
    ],
    ask: 'Note for this project that the façade will be built in larch.',
  },
} satisfies Record<string, HelpText>
