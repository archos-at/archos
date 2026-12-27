import type { HelpText } from '@/lib/features/help-text'

export const team = {
  sharing: {
    summary: 'Share a chat and its answers with your colleagues.',
    when: [
      'You have sorted out a clash between two drawings with {productName}, and site supervision should be able to read it.',
      'You are handing a project over for the holidays and want your stand-in to carry on in your chat.',
    ],
    steps: [
      'Open the chat and choose [[collaboration.sharing.action]] at the top.',
      'Search for the person and choose [[collaboration.sharing.invite.submit]].',
      'Decide whether they can only read or also write.',
      'In the same window you can also pass on the link. It opens the chat only for people who have access.',
    ],
    ask: 'Share this chat with my project lead and let them write in it too.',
  },
  mentions_assignments: {
    summary: 'Ask someone directly for an answer, or make them responsible for a file.',
    when: [
      'You do not know what was agreed with the client about the tiling, and your colleague does.',
      'A drawing has arrived from a consultant and someone needs to go through it.',
    ],
    steps: [
      'Type @ in the chat and pick the person who should answer.',
      'Send the message with your question. The person is asked to reply.',
      'For a file, open it and choose [[files.preview.peekViews.details]] there.',
      'Choose [[files.assignment.assign]] and then the person, or [[files.assignment.assignToMe]].',
    ],
    ask: 'Make me responsible for the first floor plan.',
  },
  inbox: {
    summary: 'See in one place who is waiting for you, what is new and what you are waiting for.',
    when: [
      'In the morning you want to know what has landed with you since yesterday.',
      'An approval comes at a bad moment but should show up again next week.',
      'The structural engineer still owes you an answer.',
    ],
    steps: [
      'Open [[collaboration.inbox.navLabel]] and pick an entry.',
      '[[collaboration.inbox.page.go]] takes you to the place it is about.',
      'Put the entry off until later or choose [[collaboration.inbox.move.done]].',
      'What you expect from others has its own list, where you can also send a reminder.',
    ],
    ask: 'What is waiting for me in my inbox today?',
  },
  push: {
    summary: 'Get a notification on your phone or computer as soon as something lands in your inbox.',
    when: [
      'You are on site and waiting for an approval from the office.',
      'A longer piece of work is running and you do not want to keep checking whether it is finished.',
    ],
    steps: [
      'Open {productName} on the device that should notify you and go to your profile.',
      'Switch on [[notifications.device.label]] and allow notifications in the browser.',
      'On iPhone and iPad, first add {productName} to the Home Screen and open it from there.',
      'In your inbox, use [[notifications.rules.open]] to decide what you are notified about.',
    ],
  },
} satisfies Record<string, HelpText>
