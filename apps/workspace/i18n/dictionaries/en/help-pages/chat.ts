import type { HelpText } from '@/lib/features/help-text'

export const chat = {
  ask: {
    summary: 'Hand work to {productName}, from a report out of project documents to a recurring task, and get the result in the chat.',
    when: [
      'After the site meeting you have notes and photos and the minutes should reach everyone today.',
      'A pile of new drawings and letters has arrived and needs reading and sorting.',
      'Every Friday the client needs an update and you do not want to gather it yourself each time.',
    ],
    steps: [
      'In the project, open the [[nav.sections.chat]].',
      'Say in one sentence what should come out, from what and for whom, and add any missing files.',
      'If {productName} asks back, pick an answer or write your own.',
      'Check the result and say in the same chat what should be different.',
      'If something should happen regularly, say how often and {productName} sets up a task for it.',
    ],
    ask: 'Write a status report for the client from the minutes of the last three site meetings and repeat it every Friday.',
  },
  sources: {
    summary: 'Jump to the place in a document or drawing that an answer rests on.',
    when: [
      'You want to read a statement for yourself before passing it to the client.',
      'The answer gives a dimension and you want to see where it stands on the drawing.',
    ],
    steps: [
      'Click a source number in the answer to see the passage.',
      'With [[chat.citationPeek.openAtPage]] the document opens right there.',
      'There you can also download the document.',
    ],
    ask: 'Show me on the ground floor plan where the building services are housed.',
  },
  similar_passages: {
    summary: 'Check where the office has already dealt with a passage you have selected.',
    when: [
      'A condition in a permit looks familiar from an earlier project.',
      'You are writing a tender and want to see how the office last worded an item.',
    ],
    steps: [
      'Open a PDF and select the passage with the mouse.',
      'Choose [[knowledge.viewer.findSimilar]].',
      'The matches appear beside it, grouped by project, and [[knowledge.similar.open]] takes you to each place.',
    ],
  },
  feedback: {
    summary: 'Say with one click whether an answer helped, and what was missing.',
    when: [
      'A report is exactly what you needed.',
      'An answer drew on the wrong drawing.',
    ],
    steps: [
      'Click thumbs up or thumbs down under the answer.',
      'After thumbs down, choose what the problem was.',
      'If you like, describe what a good answer would have said and choose [[chat.feedback.commentSubmit]].',
    ],
  },
  export: {
    summary: 'Take an answer with you, with or without sources, keep it as a page or get it as a Word document.',
    when: [
      'A summary needs to go into an email to the client.',
      'A check result belongs to the project and should not vanish in the chat.',
    ],
    steps: [
      'Under the answer, copy the text with the copy icon and, where there are sources, choose [[chat.answerActions.copyMenuWithSources]] or [[chat.answerActions.copyMenuPlain]].',
      'The save as page button keeps the answer in the project.',
      'For a Word file, ask {productName} for it in the chat.',
    ],
    ask: 'Give me your last answer as a Word document.',
  },
  views: {
    summary: 'See results as a visual view right in the chat, enlarge it and download it.',
    when: [
      'A long area schedule is hard to read as running text.',
      'You want to show the client options side by side.',
    ],
    steps: [
      'Ask in the chat for an overview as a view.',
      'The view appears in the answer, and the icons at its top right open it in [[common.htmlView.fullscreen]].',
      'There, choose [[common.htmlView.download]] to save it.',
    ],
    ask: 'Show the usable area per floor as a clear view with bars.',
  },
  attachments: {
    summary: 'Drop files and photos straight into the chat and have them worked on.',
    when: [
      'A consultant sends a report and you want to know what matters in it.',
      'You have photos from site that belong in the minutes.',
    ],
    steps: [
      'Drag the files into the chat or pick them with the attach button in the message field.',
      'In a project chat they go into the project files, in your personal chat they belong to that chat only.',
      'Say what should happen with them and send the message.',
    ],
    ask: 'Read the attached fire safety concept and list what we still need to change in the drawings.',
  },
  dictation: {
    summary: 'Speak a message instead of typing it.',
    when: [
      'You are on site with only one hand free.',
      'After a meeting you want to tell what you noticed before you forget it.',
    ],
    steps: [
      'Click the microphone called [[chat.dictation.start]] in the message field and allow access.',
      'Speak freely, then choose [[chat.dictation.stop]].',
      'Read through the text in the message field and send it.',
    ],
  },
  skills: {
    summary: 'Have work done the way you or the office have laid it down.',
    when: [
      'Meeting minutes should always have the same structure in your office.',
      'A drawing check before submission follows the same list every time.',
    ],
    steps: [
      'Type a slash in the message field and pick the skill from the list.',
      'Add what needs doing and send the message.',
      'Under the answer you see which skills were used.',
    ],
    ask: 'Write up the meeting minutes from my notes the way we always do it in the office.',
  },
  proposals: {
    summary: 'Check what {productName} wants to change, then apply or discard it.',
    when: [
      '{productName} proposes renaming and filing newly arrived files.',
      'A conversation turns up a new entry for the project profile.',
    ],
    steps: [
      'Read the card in the answer and check what would change.',
      'Choose [[chat.cards.proposalReceipt.accept]] or [[chat.cards.proposalReceipt.reject]].',
      'With several proposals at once there is also [[chat.cards.operationProposal.group.acceptAll]].',
    ],
    ask: 'Propose how we should name the new files and sort them into folders.',
  },
  research: {
    summary: 'Find and read reports from earlier deep research runs.',
    when: [
      'You need a report someone had made weeks ago.',
      'Before a decision you want to read what was checked back then.',
    ],
    steps: [
      'New deep research runs are no longer started, so just ask long questions in the chat.',
      'Open [[nav.allChats]] in the side bar.',
      'If there are older research chats, the Deep Research filter shows exactly those.',
      'Open the chat to read the report.',
    ],
  },
} satisfies Record<string, HelpText>
