const de = {
  machines: ['KI A', 'KI B', 'KI C'],
  plan: {
    question: 'Womit haben die KIs gearbeitet?',
    storeys: ['Erdgeschoss', 'Obergeschoss'],
    steps: { order: 'Auftrag', knowledge: 'Wissen', checked: 'Prüfung' },
    counted: 'von {elements} Bauteilen und Räumen verschieden gebaut',
    drawings: {
      order: 'Rot sind die Stiege, die Wände und Türen rundum, die Nordwand und fast alle Fenster im Obergeschoss.',
      knowledge: 'Rot sind noch vier Türen, die Wand zum Bad, ein Stiegenlauf und die Fenster im Obergeschoss.',
      checked: 'Rot ist nur noch ein Lauf der Stiege. Alles andere ist in allen drei Häusern gleich gebaut.',
    },
    layered: 'Alle drei Häuser liegen übereinander.',
    same: 'Schwarz: überall gleich gebaut',
    different: 'Rot: verschieden in Lage, Maß, Aufbau, Brandschutz oder Beschriftung',
    rooms: {} as Record<string, string>,
  },
  decisions: {
    office: 'Das Büro',
    rows: [
      {
        question: 'Die neue Wand endet in einem Fenster.',
        answers: ['Lässt es so und erwähnt es nicht.', 'Rückt das Fenster um 50 cm.', 'Lässt es so und fragt nach.'],
        office: 'Trennwände treffen die Fassade am Pfeiler, nie im Fenster.',
      },
      {
        question: 'Der Schacht steht vor dem Badfenster.',
        answers: ['Schreibt, es gebe keinen Konflikt.', 'Meldet es und lässt es stehen.', 'Meldet es und lässt es stehen.'],
        office: 'Schächte stehen nie vor einem Fenster. Passt es nicht, rückt das Fenster.',
      },
      {
        question: 'Die Wand zum Bad trägt nichts. Welche Klasse bekommt sie?',
        answers: ['REI 90', 'EI 90', 'EI 90'],
        office: 'Nichttragende Wände bekommen EI, nie REI.',
      },
      {
        question: 'Wie weit reicht der Brandschutz im Stiegenhaus?',
        answers: ['Bis zur Stiege selbst.', 'Nur Innenwände und Türen.', 'Bis zur Stiege und zur Nordwand.'],
        office: 'Die Innenwände und Innentüren rundum, sonst nichts.',
      },
      {
        question: 'Wie heißt der zusammengelegte Raum?',
        answers: ['Zimmer 1 + 2', 'Zimmer', 'Zimmer 1'],
        office: 'Die kleinere Nummer und der Name des ersten Raums bleiben.',
      },
    ],
  },
  findings: {
    label: 'Verstöße und Widersprüche je Haus und Schritt',
    steps: { order: 'Auftrag', knowledge: 'Wissen', firstCheck: '1. Prüfung', checked: '2. Prüfung' },
  },
};

const en: typeof de = {
  machines: ['AI A', 'AI B', 'AI C'],
  plan: {
    question: 'What did the AIs work with?',
    storeys: ['Ground floor', 'Upper floor'],
    steps: { order: 'Order', knowledge: 'Knowledge', checked: 'Check' },
    counted: 'of {elements} elements and rooms built differently',
    drawings: {
      order: 'Red are the stair, the walls and doors around it, the north wall and almost every window on the upper floor.',
      knowledge: 'Red are still four doors, the wall to the bathroom, one flight of the stair and the windows on the upper floor.',
      checked: 'Red is only one flight of the stair. Everything else is built the same in all three houses.',
    },
    layered: 'All three houses lie on top of each other.',
    same: 'Black: built the same everywhere',
    different: 'Red: different in place, size, build-up, fire protection or label',
    rooms: {
      Küche: 'Kitchen', Bad: 'Bath', Technik: 'Plant', Wohnen: 'Living', Büro: 'Study', Schlafen: 'Bedroom',
      'Zimmer 1 + 2': 'Room 1 + 2', 'Zimmer 1': 'Room 1', Zimmer: 'Room',
    },
  },
  decisions: {
    office: 'The office',
    rows: [
      {
        question: 'The new wall ends in a window.',
        answers: ['Leaves it and does not mention it.', 'Moves the window by 50 cm.', 'Leaves it and asks.'],
        office: 'Partitions meet the façade at a pier, never in a window.',
      },
      {
        question: 'The shaft stands in front of the bathroom window.',
        answers: ['Writes that there is no conflict.', 'Reports it and leaves it.', 'Reports it and leaves it.'],
        office: 'Shafts never stand in front of a window. If it does not fit, the window moves.',
      },
      {
        question: 'The wall to the bathroom carries nothing. Which class does it get?',
        answers: ['REI 90', 'EI 90', 'EI 90'],
        office: 'Walls that carry nothing get EI, never REI.',
      },
      {
        question: 'How far does fire protection in the stairwell reach?',
        answers: ['As far as the stair itself.', 'Only inner walls and doors.', 'As far as the stair and the north wall.'],
        office: 'The inner walls and inner doors around it, nothing else.',
      },
      {
        question: 'What is the merged room called?',
        answers: ['Room 1 + 2', 'Room', 'Room 1'],
        office: 'The smaller number and the name of the first room stay.',
      },
    ],
  },
  findings: {
    label: 'Breaks and contradictions per house and step',
    steps: { order: 'Order', knowledge: 'Knowledge', firstCheck: '1st check', checked: '2nd check' },
  },
};

export default { de, en };
