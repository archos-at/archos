import type { HelpText } from '@/lib/features/help-text'

export const mail = {
  inbox: {
    summary: 'Check project email in one place and file it, attachments included, where it belongs.',
    when: [
      'In the morning new drawings and minutes from the consultants are waiting.',
      'An attachment should go into the right folder as a new version of a drawing.',
      'You want to know who sent what to the project and when.',
    ],
    steps: [
      'In [[nav.sections.files]], open [[inboundMail.title]] and choose a mail.',
      'If the suggestion fits, choose [[inboundMail.filing.fileNow]].',
      'Otherwise go through the steps with [[inboundMail.filing.open]] and choose the folder and text yourself.',
      'Dismiss mail that does not belong to the project.',
    ],
    ask: 'File the new emails in the project and tell me where you are not sure.',
  },
  address: {
    summary: 'Give each project its own email address, so mail sent there lands in the project.',
    when: [
      'A project starts and consultants and contractors should know where to send things.',
      'You forward an important email from your mailbox into the project.',
      'The address should be in everyone’s address book at the office.',
    ],
    steps: [
      'In [[nav.sections.files]], open [[inboundMail.title]].',
      'If there is no address yet, a project manager chooses [[inboundMail.address.create]].',
      'Copy the address via [[inboundMail.header.addressButton]] and [[inboundMail.header.addressCopy]].',
      'Send or forward mail to this address.',
    ],
    ask: 'What is the email address of this project?',
  },
  parties: {
    summary: 'Record which project party a sender writes for, so each mail is attributed right away.',
    when: [
      'Someone from the structural engineers writes for the first time and the address says nothing.',
      'A company writes from several addresses of the same domain.',
      'Later you want to know which side a commitment came from.',
    ],
    steps: [
      'Open a waiting mail in [[inboundMail.title]].',
      'Next to the sender, choose [[inboundMail.party.ask]].',
      'Pick an existing party, or enter a name and role and choose [[inboundMail.party.create]].',
    ],
    ask: 'Assign the sender address of this email to the structural engineers as a project party.',
  },
  topics: {
    summary: 'Collect mail on one matter across all threads and record what was agreed.',
    when: [
      'The load assumption for the top floor is discussed in several mail threads.',
      'Before the site meeting you want to read back what was promised about the windows.',
      'Something is agreed and should be backed by the passage in the mail.',
    ],
    steps: [
      'Open a mail thread in [[nav.sections.files]].',
      'Choose [[mailTopics.chips.add]] and find a topic or name a new one.',
      'Click the topic to see all the mail under it.',
      'Use [[mailTopics.agreements.quoteMail]] to record what was agreed.',
    ],
    ask: 'Summarise what was agreed about the windows in this project’s emails.',
  },
  archive_import: {
    summary: 'Bring an old Outlook archive into the project, with attachments in folders and text in mail threads.',
    when: [
      'A running project should be taken over with all of its correspondence.',
      'Someone leaves the team and the project mail sits in one mailbox only.',
      'For an additional claim you need mail from the past years.',
    ],
    steps: [
      'Open your project’s [[nav.sections.files]] and choose [[files.add.label]].',
      'Choose [[files.upload.importMailArchive]] and then a PST or OST file.',
      'Let the import run and then open the folder it created.',
      'Anyone who may file documents in the project can start the import.',
    ],
  },
} satisfies Record<string, HelpText>
