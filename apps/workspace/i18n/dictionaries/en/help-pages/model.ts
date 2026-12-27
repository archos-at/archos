import type { HelpText } from '@/lib/features/help-text'

export const model = {
  viewer: {
    summary: 'View, cut open, walk through and measure the building model right in the browser.',
    when: [
      'A consultant sends a new model and you want to look at it without starting your CAD program.',
      'In a meeting you show the client where the stair sits in the house.',
      'You need a quick dimension that is on none of the drawings.',
    ],
    steps: [
      'Open your project’s IFC file in [[nav.sections.files]].',
      'Turn the model with the mouse and click an element to select it.',
      'Use [[bim.view.section]] to cut the building open and [[bim.view.walk]] to walk through the rooms at eye height.',
      'Use [[bim.view.measure]] and click points to read off distances and areas.',
    ],
  },
  tables: {
    summary: 'Get a room schedule with areas and volumes per storey out of the model.',
    when: [
      'The client wants the current usable areas and the model is newer than any list.',
      'After a redesign you compare how big the rooms are now.',
      'For the cost estimate you need the areas in your spreadsheet.',
    ],
    steps: [
      'Open the model and then [[files.preview.view.details]].',
      'Choose [[bim.details.tables]].',
      'Read the rooms by storey in the [[bim.schedule.title]] and click one to find it in the model.',
      'Use [[bim.schedule.download]] to download the schedule.',
    ],
    ask: 'List all rooms in this model with their net area, storey by storey.',
  },
  check: {
    summary: 'See what fits in the model, what is missing and what you have already settled.',
    when: [
      'Before the model goes to the consultants you want to know what information is still missing.',
      'Before submission you go through doors, stairs and room heights one by one.',
      'You have settled something from the drawing and want to record it on the model.',
    ],
    steps: [
      'Open the model, then [[files.preview.view.details]] and [[bim.details.check]].',
      'Expand a requirement to see the measured values and the elements in the model.',
      'Record what you have settled yourself with [[bim.compliance.confirmed.confirm]], if you may edit the project.',
      'Pass missing information on to your CAD program with [[bim.compliance.export.short]].',
    ],
    ask: 'Check in this model whether all doors and stairs carry the information they need, and show me the gaps.',
  },
  marks: {
    summary: 'Put annotations right on the model, with view, cut and selection, and exchange them with other programs.',
    when: [
      'While looking through the model you spot an opening that someone on the team should check.',
      'The services engineer sends their clashes as a BCF file.',
      'You want to take the open points on the model into your CAD program.',
    ],
    steps: [
      'Open the model and turn it to the spot in question.',
      'Choose [[bim.view.annotate]], write your note and save it with the Enter key.',
      'Open an annotation and choose [[bim.marks.jump]] to see the saved view again.',
      'To exchange them, open [[files.preview.view.details]] and, next to [[bim.details.bcf]], the menu [[bim.marks.bcf.menu]].',
    ],
    ask: 'Show me all open annotations on this model.',
  },
  in_chat: {
    summary: 'Ask questions about the building model in your own words and get answers with the matching elements.',
    when: [
      'Someone asks on the phone how many doors there are on the second floor.',
      'You want to know which external walls a particular build-up affects.',
      'Before tendering you need quantities without counting them yourself.',
    ],
    steps: [
      'Open the chat of the project that holds the model.',
      'Ask your question in full sentences and name the element and the storey.',
      'If it is about one element, click it in the model and choose [[bim.view.ask]].',
    ],
    ask: 'How many doors does the model have on the second floor, and how wide are they?',
  },
  cad: {
    summary: 'Connect Archicad and ask, check and have changes proposed on the open model, which happen only once you confirm them.',
    when: [
      'You have to add the same value to many elements.',
      'You want to know what the open model still lacks without building lists.',
      'A redesign touches several walls and you want to see the change beforehand.',
    ],
    steps: [
      'In the user menu, open the entry for {productName} in Archicad and download the file for your computer.',
      'Open the file, install it and start Archicad with a project.',
      'Sign in to {productName} in Archicad, choose [[cad.connect.insideAction]] and assign the model to a project.',
      'Write what should be changed and check the preview before you apply it.',
      'If you do not like the result, choose [[cad.change.takeBack]].',
    ],
    ask: 'In the open Archicad model, enter the fire rating from the door list for all internal doors.',
  },
} satisfies Record<string, HelpText>
