import type { HelpText } from '@/lib/features/help-text'

export const person = {
  profile: {
    summary: 'See your account and adjust appearance, language and your personal settings.',
    when: [
      'In the evening the light interface is too bright for you.',
      'You want to check what {productName} has remembered about how you work.',
    ],
    steps: [
      'Click your name at the bottom of the side bar, then [[nav.userMenu.profile]].',
      'Set the look and language under [[profile.appearance.title]] and [[profile.language.title]].',
      'Under [[profile.memory.title]] you see and change what {productName} has remembered.',
    ],
  },
  connectors: {
    summary: 'Connect other services with your own sign-in so that {productName} can look things up and work there for you.',
    when: [
      'The office’s tasks live in another program.',
      'A project’s documents sit in a service the client prescribes.',
    ],
    steps: [
      'In your profile, open [[profile.connectors.title]].',
      'Choose [[connectors.add]] and find the service in the directory or enter its address.',
      'Sign in to the service.',
      'When {productName} wants to do something there, decide with [[connectorChat.call.allowOnce]] or [[connectorChat.call.decline]].',
    ],
    ask: 'Check our task program for what is still open on this project.',
  },
  help: {
    summary: 'Read what {productName} can do for your work and how it is done.',
    when: [
      'You know what you want to get done, but not where.',
      'A feature is offered to you and you want to understand it first.',
    ],
    steps: [
      'Click your name in the side bar, then [[nav.userMenu.help]].',
      'Choose what you want to get done, or search for a word.',
      'On each page, [[help.open]] takes you to the right place, and [[help.askAction]] lets {productName} start on the work right away.',
    ],
    ask: 'What can you get done for me in this project?',
  },
  whats_new: {
    summary: 'Read what has changed in {productName}.',
    when: [
      'A button looks different from last week.',
      'You want to tell the office what is new at the weekly meeting.',
    ],
    steps: [
      'Click your name in the side bar, then [[nav.userMenu.whatsNew]].',
      'Changes are listed week by week, and [[whatsNew.filterLabel]] lets you pick an area.',
      'In your profile you set whether new weeks are marked in the menu.',
    ],
  },
  onboarding: {
    summary: 'Set up the office, create the first project and get to know the main places.',
    when: [
      'Your office is just starting with {productName}.',
      'A new colleague wants to find their way around on the first day.',
    ],
    steps: [
      'When creating a new office, enter its name and country and confirm with [[onboarding.form.submit]].',
      'After that, [[onboarding.firstSteps.create]] takes you to the first project.',
      'You can start the tour at any time from your name and [[nav.userMenu.productTour]].',
    ],
  },
  product_feedback: {
    summary: 'Report bugs and ideas straight to the team behind {productName} and read their reply there.',
    when: [
      'Something does not work the way you expect.',
      'While working you miss a feature.',
    ],
    steps: [
      'Click your name in the side bar, then [[feedback.threads.open]].',
      'Choose [[feedback.threads.new]], say what it is about and describe the situation, with a picture if you like.',
      'Send it with [[feedback.dialog.send]] and read the reply in the same window.',
    ],
  },
} satisfies Record<string, HelpText>
