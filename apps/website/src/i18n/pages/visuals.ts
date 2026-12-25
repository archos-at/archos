const de = {
  story: { pause: 'Animation anhalten', resume: 'Animation fortsetzen', replay: 'Animation noch einmal abspielen' },
  revision: {
    drawing: 'Beispielprojekt Werkhaus: Das 1. Obergeschoß im Planstand Rev. D, drei Änderungen gegenüber Rev. C sind markiert',
    place: 'Werkhaus, 1. Obergeschoß',
    question: 'Was hat sich seit Rev. C geändert?',
    changes: [
      { what: 'Besprechungsraum ergänzt', why: 'Wunsch der Bauherrschaft nach einem geschlossenen Raum für sechs Personen.', source: 'Protokoll Nr. 12' },
      { what: 'Schrankwand am Gang', why: 'Stauraum, den das Raumprogramm für das Büro fordert.', source: 'Raumprogramm, S. 6' },
      { what: 'Zweite Tür im Schulungsraum', why: 'Man kommt hinein, ohne den Vortrag zu stören.', source: 'E-Mail vom 25. September' },
    ],
    revisions: { label: 'Planstand', before: 'Rev. C', after: 'Rev. D' },
    views: { label: 'Ansicht', model: 'Modell', plan: 'Plan' },
  },
  sources: {
    drawing: 'Die Unterlagen eines Büros als Papierstapel. Die Blätter, aus denen die Antwort stammt, heben sich heraus',
    ask: 'Frage wählen',
    districts: { law: 'Fachwissen', project: 'Projekt', office: 'Büro' },
    questions: [
      {
        question: 'Was ist mit dem Küchenplaner zu entscheiden?',
        answer: 'Drei Punkte sind offen: Lage der Ausgabe, Lüftung und Anschluss der Kühlung.',
        sources: ['OIB-Richtlinie 3', 'Protokoll Nr. 14', 'Raumprogramm, S. 6', 'Schulbau Simmering'],
      },
      {
        question: 'Wie weit ist es aus dem Seminarraum ins Freie?',
        answer: 'Bis zu 41,3 m. Erlaubt sind höchstens 40 m.',
        sources: ['OIB-Richtlinie 2, 5.1.1', 'Grundriss EG, Rev. D', 'Brandschutzkonzept, S. 4'],
      },
      {
        question: 'Warum gibt es den neuen Besprechungsraum?',
        answer: 'Die Bauherrschaft wollte einen geschlossenen Raum für sechs Personen.',
        sources: ['Protokoll Nr. 12', 'E-Mail vom 18. September', 'Bürostandard Trennwände'],
      },
    ],
  },
  clearance: {
    drawing: 'Schnitt durch das Werkhaus mit der lichten Raumhöhe im 1. Obergeschoß und der Höhe, die das Raumprogramm verlangt',
    control: 'Lichte Raumhöhe im Schnitt',
    low: 'Raumhöhe {gap} cm zu niedrig',
    met: 'Raumhöhe passt',
    demand: 'Das Raumprogramm verlangt 2,60 m.',
    required: 'gefordert 2,60 m',
    sources: ['Raumprogramm, S. 4', 'Schnitt 1-1, Rev. D'],
  },
  model: {
    drawing: 'Das Modell des Werkhauses, in Geschoße zerlegt. Zwei Wände ohne Angabe zum Feuerwiderstand sind markiert',
    storeys: 'Geschoß wählen',
    levels: ['Alle Geschoße', '2. Obergeschoß', '1. Obergeschoß', 'Erdgeschoß'],
    finding: 'Angabe zum Feuerwiderstand fehlt',
    findingText: 'Zwei Wände im 1. Obergeschoß.',
    passed: ['Geschoße vollständig', 'Räume und Flächen vollständig', 'Keine Kollisionen'],
  },
  wayOut: {
    drawing: 'Grundriss des Erdgeschoßes mit dem kürzesten Weg von einem Punkt ins Freie',
    question: 'Ist der Weg ins Freie kurz genug?',
    invite: 'Setzen Sie einen Punkt in den Plan.',
    point: 'Startpunkt des Fluchtwegs. Mit den Pfeiltasten verschieben',
    within: '{metres} m bis ins Freie. Das passt.',
    beyond: '{metres} m bis ins Freie. {over} m zu weit.',
    limit: 'höchstens 40 m',
    sources: ['OIB-Richtlinie 2, 5.1.1', 'Grundriss EG, Rev. D'],
    people: { first: 'Lena Hofer', second: 'Tobias Kern' },
    comment: 'Bleiben die Tische beweglich?',
    exit: 'Ausgang',
    exits: { label: 'Anzahl der Ausgänge', one: 'Ein Ausgang', two: 'Zwei Ausgänge' },
  },
};

const en: typeof de = {
  story: { pause: 'Pause the animation', resume: 'Resume the animation', replay: 'Play the animation again' },
  revision: {
    drawing: 'Example project Werkhaus: the first floor in plan revision D, with three changes since Rev. C marked',
    place: 'Werkhaus, first floor',
    question: 'What has changed since Rev. C?',
    changes: [
      { what: 'Meeting room added', why: 'The client asked for a closed room for six people.', source: 'Minutes no. 12' },
      { what: 'Cupboards along the corridor', why: 'Storage the room schedule requires for the office.', source: 'Room schedule, p. 6' },
      { what: 'Second door in the training room', why: 'People can come in without disturbing the talk.', source: 'Email of 25 September' },
    ],
    revisions: { label: 'Plan revision', before: 'Rev. C', after: 'Rev. D' },
    views: { label: 'View', model: 'Model', plan: 'Plan' },
  },
  sources: {
    drawing: 'The documents of an office as stacks of paper. The sheets the answer comes from rise out of them',
    ask: 'Choose a question',
    districts: { law: 'Specialist knowledge', project: 'Project', office: 'Office' },
    questions: [
      {
        question: 'What do we decide with the kitchen planner?',
        answer: 'Three points are open: where the counter goes, ventilation and the cooling connection.',
        sources: ['OIB Guideline 3', 'Minutes no. 14', 'Room schedule, p. 6', 'Simmering school'],
      },
      {
        question: 'How far is the seminar room from the exit?',
        answer: 'Up to 41.3 m. At most 40 m is allowed.',
        sources: ['OIB Guideline 2, 5.1.1', 'Ground floor plan, Rev. D', 'Fire safety concept, p. 4'],
      },
      {
        question: 'Why is there a new meeting room?',
        answer: 'The client wanted a closed room for six people.',
        sources: ['Minutes no. 12', 'Email of 18 September', 'Office standard for partitions'],
      },
    ],
  },
  clearance: {
    drawing: 'Section through the Werkhaus with the clear ceiling height on the first floor and the height the room schedule requires',
    control: 'Clear ceiling height in the section',
    low: 'Ceiling {gap} cm too low',
    met: 'Ceiling height is right',
    demand: 'The room schedule requires 2.60 m.',
    required: '2.60 m required',
    sources: ['Room schedule, p. 4', 'Section 1-1, Rev. D'],
  },
  model: {
    drawing: 'The model of the Werkhaus taken apart into storeys. Two walls with no fire rating entered are marked',
    storeys: 'Choose a storey',
    levels: ['All storeys', 'Second floor', 'First floor', 'Ground floor'],
    finding: 'Fire rating not entered',
    findingText: 'Two walls on the first floor.',
    passed: ['Storeys complete', 'Rooms and areas complete', 'No collisions'],
  },
  wayOut: {
    drawing: 'Ground floor plan with the shortest way from a point to the outside',
    question: 'Is the way out short enough?',
    invite: 'Set a point in the plan.',
    point: 'Start of the escape route. Move it with the arrow keys',
    within: '{metres} m to the outside. That works.',
    beyond: '{metres} m to the outside. {over} m too far.',
    limit: 'at most 40 m',
    sources: ['OIB Guideline 2, 5.1.1', 'Ground floor plan, Rev. D'],
    people: { first: 'Lena Hofer', second: 'Tobias Kern' },
    comment: 'Will the tables stay movable?',
    exit: 'Exit',
    exits: { label: 'Number of exits', one: 'One exit', two: 'Two exits' },
  },
};

export default { de, en };
