import type { HelpText } from '@/lib/features/help-text'

export const docs = {
  project_files: {
    summary: 'Keep every plan, official decision and photo of a project in one place.',
    when: [
      'A consultant sends a folder full of plans, and everyone in the office should find them.',
      'You are back from the site and want the photos in the project right away.',
      'You need a report that someone else uploaded.',
    ],
    steps: [
      'Open [[nav.sections.files]] in your project.',
      'Use [[files.add.label]] to upload files or whole folders, or drag them onto the page.',
      '{productName} reads each file, and once it is read you can ask questions about it.',
    ],
    ask: 'Which documents about fire safety are in this project?',
  },
  pages: {
    summary: 'Write notes, minutes and reports right in the project and link them to each other.',
    when: [
      'After a site visit you want to record your findings with the project right away.',
      'Minutes should point to the plan and to the people they are about.',
      'Your notes are still in Notion and belong in the project.',
    ],
    steps: [
      'Open [[nav.sections.files]], choose [[files.add.label]] and then [[files.add.page]].',
      'Give the page a title and start writing, or begin with a template such as [[pages.starters.visit.name]].',
      'Type “/” to add blocks and “@” to link pages and people.',
    ],
    ask: 'Turn my notes into a page with the minutes of the site meeting.',
  },
  office_shelf: {
    summary: 'Keep the office’s templates, details and reference material ready for every project.',
    when: [
      'You are looking for the proven plinth detail from an earlier project.',
      'A new colleague needs the template for the site report.',
      'A data sheet should not be filed anew in every project.',
    ],
    steps: [
      'Open [[nav.sections.officeShelf]] in the side bar.',
      'Open a file to look at it.',
      'People who may manage the office library upload new material with [[files.add.label]].',
    ],
    ask: 'Do we have a template for the site report in the office library?',
  },
  office_server: {
    summary: 'Find and read documents that are on your office server, without uploading them.',
    when: [
      'The project’s correspondence has been on the server for years, and you are looking for a promise in it.',
      'You need the structural plan in the project, but not the whole folder.',
      'Someone asks what an official decision says, and it lies only on the server.',
    ],
    steps: [
      'An administrator connects the office server under Organization and assigns the folder to the project.',
      'Open [[nav.sections.files]] in the project. The project’s folders are under [[fileServer.place.heading]].',
      'Open a file you need in the project, or tick several. Then choose [[fileServer.place.keep]].',
    ],
    ask: 'Search the office server for what was agreed about the load capacity of the floors.',
  },
  personal_shelf: {
    summary: 'File your own documents that only you can see.',
    when: [
      'You are collecting sketches and notes that do not belong in the project yet.',
      'You want to have a document checked without sharing it with the office.',
    ],
    steps: [
      'Outside a project, open [[nav.personalShelf]] in the side bar.',
      'Use [[files.add.label]] to upload files, or drag them onto the page.',
      'To bring over a copy from a project, use [[files.actions.copyTo]] in the file’s menu.',
    ],
  },
  preview: {
    summary: 'Look at plans and documents without downloading them.',
    when: [
      'You want a quick look at the floor plan during a phone call.',
      'You are going through a folder of photos or plans.',
      'You want to know what {productName} read in a report.',
    ],
    steps: [
      'Click a file in your files.',
      'Use the arrows at the top to move to the next or previous file.',
      '[[files.preview.view.details]] shows the summary, who is responsible and the versions.',
    ],
    ask: 'Sum up this report for me in a few sentences.',
  },
  ask_on_plan: {
    summary: 'Mark a spot on the plan and ask about exactly that.',
    when: [
      'You do not understand a detail in a section and want it explained.',
      'You want to know whether an area of the floor plan matches the tender.',
      'Otherwise you would have to describe the spot at length.',
    ],
    steps: [
      'Open the plan.',
      'Drag a frame around the spot with your mouse and choose [[files.preview.frame.ask]]. On a tablet, choose [[files.preview.drawingTools.ask]] first.',
      'Type your question in the chat and send it.',
      'Places the answer refers to are marked with letters on the plan.',
    ],
    ask: 'What does this part of the drawing show?',
  },
  annotations: {
    summary: 'Note things right on the plan and follow open points until they are done.',
    when: [
      'While going through a plan you spot a mistake that someone has to fix.',
      'Before the meeting you want to know what is still open in the project.',
      'A consultant has to clarify a spot, and you do not want to forget it.',
    ],
    steps: [
      'Open the plan and choose [[files.preview.drawingTools.annotate]].',
      'Click the spot and write what needs doing. Anyone you name with “@” can be made responsible.',
      'Find all open points of the project in [[nav.sections.files]] under [[files.rootSort.openPoints]] in the menu with more actions.',
      'When a point is fixed, choose [[files.openPoints.issue.resolve]].',
    ],
    ask: 'Add a note on the ground floor plan that the door width is missing at the plant room.',
  },
  plan_rounds: {
    summary: 'Invite everyone working on a sheet to go through it together by a set day.',
    when: [
      'Structure, services and site supervision should have looked at the working drawing by Friday.',
      'You want to see at a glance who has to act on a point next.',
      'A correction is drawn in, and whoever raised it should confirm it.',
    ],
    steps: [
      'Open the plan and choose [[files.review.start.open]] in the menu with more actions.',
      'Find the people and set who reviews, draws, responds or follows.',
      'Set the day under [[files.review.start.due]] and choose [[files.review.start.submit]].',
      'The list at the plan shows each open point with the person who has to act on it.',
      'Once every point is settled, choose [[files.review.start.invite]] in the same menu and then [[files.review.start.closeRound]].',
    ],
    ask: 'Start a review of the ground floor plan with my project team, due on Friday.',
  },
  review_guests: {
    summary: 'Let someone outside the office look at a single plan and respond, without an account.',
    when: [
      'The structural engineer does not work in {productName} but should answer right on the plan.',
      'A contractor should see this one sheet and nothing else of the project.',
    ],
    steps: [
      'Open the plan and its review.',
      'Enter the person’s name and company and set whether they respond or follow.',
      'Choose [[files.review.guestInvite.submit]] and then [[files.review.guestInvite.copy]].',
      'Send the link yourself. It opens this sheet only, and what is for the office alone stays in the office.',
    ],
  },
  decisions: {
    summary: 'Record what was decided in the project, by whom and why.',
    when: [
      'The client chooses a different window over the phone.',
      'Months later someone asks why the stair was moved.',
      'A question is still open and must not get lost.',
    ],
    steps: [
      'In [[nav.sections.files]], open [[decisions.title]].',
      'Choose [[decisions.record.start]] and write the decision in one sentence.',
      'Say who decided under [[decisions.fields.decider]] and save with [[decisions.record.save]].',
      'If you are asked to confirm, answer with [[decisions.answer.yes]] or [[decisions.answer.wrong]].',
    ],
    ask: 'Record that the client has decided on timber windows.',
  },
  review_meetings: {
    summary: 'Go through plans point by point in a meeting and turn that into the minutes.',
    when: [
      'In the regular meeting you go through the open notes on screen.',
      'After the meeting everyone should have the minutes the same day.',
      'Someone from outside the office is present and should not see internal notes.',
    ],
    steps: [
      'Open a plan that is in review and choose [[files.review.foot.startMeeting]] in the menu with more actions.',
      'Tick who is present and start.',
      'Use [[reviewMeetings.bar.next]] to go through the list.',
      'Choose [[reviewMeetings.bar.createMinutes]], check the preview and the recipients and then [[reviewMeetings.minutes.side.send]].',
    ],
  },
  measure: {
    summary: 'Measure distances, areas and whole rooms right in the plan.',
    when: [
      'A dimension is missing from the plan and you need it now.',
      'You want to check an opening or a corridor before you release it.',
      'You are counting doors, columns or parking spaces on a sheet.',
    ],
    steps: [
      'Open the plan in your project’s files.',
      'Choose [[files.preview.drawingTools.measure]] and click the points one after another.',
      'A double-click ends the distance, a click on the first point closes the area.',
      '[[files.review.measure.asNote]] keeps the measurement on the plan for everyone on the project.',
    ],
    ask: 'How big is the kitchen in the ground floor plan?',
  },
  measure_scale: {
    summary: 'Give a plan its true scale, so that every measurement is right.',
    when: [
      'The plan is a scan, or it was shrunk when it was exported.',
      'A measured length does not match the one written on the plan.',
    ],
    steps: [
      'Open the plan and choose [[files.preview.drawingTools.measure]].',
      'Open [[files.review.measure.checkScale]].',
      'Measure a distance whose length you know, and enter its real length.',
      'From now on, every measurement on this sheet uses this scale.',
    ],
  },
  measure_rooms: {
    summary: 'Get every room of a plan with its area as a list.',
    when: [
      'You need a room list and all there is is the PDF.',
      'You want to know whether a room label matches the drawn area.',
      'Someone asks for the usable area of a floor.',
    ],
    steps: [
      'Open the plan and choose [[files.preview.drawingTools.measure]].',
      'Click into a room to see its area and its perimeter.',
      '[[documentRooms.card.allRooms]] opens the list of every room on the sheet.',
      '[[documentRooms.table.export]] downloads the list.',
    ],
    ask: 'Read every room with its area from this plan and show them to me as a list.',
  },
  plan_drawings: {
    summary: 'Sketch by hand over a plan, visible to everyone on the project.',
    when: [
      'A line over the plan says it faster than a sentence.',
      'You want to try an idea on the plan without changing the file.',
      'You want to see what was drawn on the previous revision.',
    ],
    steps: [
      'Open the plan and choose [[files.preview.drawings.draw]].',
      'Draw, and choose [[files.preview.drawings.done]].',
      'Once there are drawings, the switch [[files.preview.drawings.label]] at the top right of the plan hides and shows what was drawn.',
      'The arrow beside it lays the drawings of older versions over the plan, faded.',
      'Under ⋯ you also get the plan as a PDF: [[files.preview.drawings.pdf]].',
    ],
    ask: 'Draw the escape route onto this floor plan.',
  },
  versions: {
    summary: 'See what changed between two revisions of a plan, and release a version.',
    when: [
      'The structural engineer sends a new revision and nobody says what is different.',
      'You want to be sure the site works from the right revision.',
      'A draft should only count once someone has checked it.',
    ],
    steps: [
      'Upload the new revision to the project.',
      'If {productName} asks whether it is a newer version, choose [[files.preview.revision.confirm]].',
      'Open the file and under [[files.preview.view.details]] choose [[files.preview.revision.compare]] on the earlier version.',
      'Send a draft for checking there with [[files.lifecycle.actions.submit]].',
    ],
    ask: 'Compare the new floor plan with the previous version and tell me what changed.',
  },
  search: {
    summary: 'Find plans and documents across the office by name, plan number or content.',
    when: [
      'You know the detail exists, but not in which project.',
      'You need the list of all current plans of a project.',
      'You are looking for the official decision that contains a certain condition.',
    ],
    steps: [
      'Open [[nav.sections.search]] and type what you are looking for.',
      'Narrow the results with [[search.filters.toggle]], for example by project or kind.',
      '[[search.views.register]] shows the results as a table with revision and version.',
      'Keep a search you often need with [[search.saved.save]].',
    ],
    ask: 'Find me all sections through the stairwell.',
  },
  filing: {
    summary: 'Sort new files into the right folders, from a suggestion you approve.',
    when: [
      'After an upload many plans lie loose at the top level.',
      'You take over a project that nobody has tidied for a long time.',
    ],
    steps: [
      'First create the folders you want in your files.',
      'Upload files, and {productName} suggests a folder where one fits.',
      '[[files.filing.move]] accepts the suggestion, [[files.filing.keep]] leaves the file where it is.',
      'To do all files at once, choose [[files.rootSort.menuItem]] in the menu with more actions.',
    ],
    ask: 'Sort the loose files in this project into the right folders.',
  },
  bin: {
    summary: 'Bring back deleted files and folders.',
    when: [
      'Someone deleted a folder of plans by mistake.',
      'You need a document that you removed yourself a short while ago.',
    ],
    steps: [
      'Open [[files.workspace.openBin]] in your files.',
      'Each entry shows who deleted it and how long it stays.',
      'Choose [[files.bin.restore]]. Anyone who could edit the folder may do this.',
    ],
  },
  download: {
    summary: 'Download files, whole folders or a selection to your own computer.',
    when: [
      'The contractor needs the current plans in one go.',
      'You want to keep working on a spreadsheet in your own program.',
      'Someone needs an earlier version of a plan.',
    ],
    steps: [
      'Choose [[files.actions.download]] in a file’s menu.',
      'For Word and similar files the menu also offers [[files.actions.downloadPdf]].',
      '[[files.actions.print]] sends a drawing straight to the printer; with the file open, Ctrl+P does the same.',
      'Select several files and choose [[files.zipDownload.action]].',
    ],
  },
  agent_authored: {
    summary: 'Get letters, spreadsheets and reports from the chat as a finished draft and file them in the project.',
    when: [
      'You need a letter to the authority and do not want to start from scratch.',
      'The details in the project should become a table for the client.',
      'A site visit report has to go out today.',
    ],
    steps: [
      'Tell the chat in your project which document you need.',
      'Go through the draft at your own pace and say in the chat what should change.',
      'When it fits, choose [[chat.cards.documentDraft.file]] or [[chat.cards.fileDraft.download]].',
    ],
    ask: 'Draft the cover letter for the building application as a Word document.',
  },
} satisfies Record<string, HelpText>
