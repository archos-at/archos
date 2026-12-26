import type { HelpText } from '@/lib/features/help-text'

export const agents = {
  own_agents: {
    summary: 'Let your own assistant, such as Claude, ChatGPT or Cursor, work in {productName} with your rights.',
    when: [
      'You already work in another assistant and want to reach a project’s documents from there.',
      'While writing a fee proposal, your assistant should look up what the project has filed about it.',
    ],
    steps: [
      'Open your profile and find the [[profile.connectAgent.title]] section.',
      'Copy the address shown there and pick your program to see its instructions.',
      'Enter the address in that program and sign in with your account.',
      'If there is no address, access has not been switched on for your office yet.',
    ],
  },
} satisfies Record<string, HelpText>
