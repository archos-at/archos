import type { HelpText } from '@/lib/features/help-text'

export const office = {
  admin: {
    summary: 'Manage people, roles and the settings that apply to the whole office.',
    when: [
      'Someone new starts on Monday and needs access.',
      'The intern should only be allowed to do certain things.',
      'An uploaded file was held back because it contains sensitive data.',
    ],
    steps: [
      'From your account menu, open [[nav.userMenu.organization]].',
      'Under [[organization.nav.access]] you see everyone and their roles.',
      'Enter an email address there, choose the role and, if you like, a project that opens to the person when they join. Then choose [[organization.invite.submit]].',
      'Open further projects to the new person in the project settings under members.',
      'This is only open to administrators or people with the matching role.',
    ],
  },
  appearance: {
    summary: 'Set logo, colours and typeface so that new files look like your office.',
    when: [
      'A report to the client should carry your logo and not look like a default.',
      'Your office has new letterhead and new files should follow it.',
      'A project with its own identity needs a different look.',
    ],
    steps: [
      'Open [[nav.userMenu.organization]] and then [[organization.nav.design]].',
      'Start from your letterhead as Word, PowerPoint or PDF, or set logo and colours yourself.',
      'Change existing settings right on the page, then choose [[designSystems.save]].',
      'Download a sample file to see the result.',
      'Only people who may manage the office appearance can change it.',
    ],
    ask: 'Give our office its own look, taken from the attached file.',
  },
} satisfies Record<string, HelpText>
