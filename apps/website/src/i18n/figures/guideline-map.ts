import type { StateSlug } from '../knowledge-paths';

const short: Record<StateSlug, string> = {
  wien: 'W',
  niederoesterreich: 'NÖ',
  oberoesterreich: 'OÖ',
  steiermark: 'Stmk',
  kaernten: 'Ktn',
  salzburg: 'Sbg',
  tirol: 'T',
  vorarlberg: 'Vbg',
  burgenland: 'Bgld',
};

const de = {
  question: 'Welche Richtlinien die Karte zeigt',
  parts: { guidelines1to5: 'OIB 1 bis 5', guideline6: 'OIB 6' },
  columns: { state: 'Bundesland', guidelines1to5: 'OIB-Richtlinien 1 bis 5', guideline6: 'OIB-Richtlinie 6', ordinance: 'Verordnung' },
  caption: 'Verbindliche Ausgabe der OIB-Richtlinien in den neun Bundesländern',
  short,
  areaLabel: '{state}: OIB 1 bis 5 Ausgabe {first}, OIB 6 Ausgabe {sixth}',
  edition: 'Ausgabe {year}',
  latest: 'Zuletzt geändert: {states}, seit {date}',
  and: 'und',
  since: 'seit {date}',
  asOf: 'Stand {date}. Der Tag ist der des Inkrafttretens, das Landesgesetzblatt ist jenes, mit dem die Ausgabe verbindlich wurde. Quelle: Rechtsinformationssystem des Bundes (RIS).',
  overview: 'Die Übersicht des OIB zum Vergleich',
  allStates: 'Alle neun Bundesländer im Vergleich',
};

const en: typeof de = {
  question: 'Which guidelines the map shows',
  parts: { guidelines1to5: 'OIB 1 to 5', guideline6: 'OIB 6' },
  columns: { state: 'State', guidelines1to5: 'OIB guidelines 1 to 5', guideline6: 'OIB guideline 6', ordinance: 'Ordinance' },
  caption: 'Binding edition of the OIB guidelines in the nine Austrian states',
  short,
  areaLabel: '{state}: OIB 1 to 5, {first} edition; OIB 6, {sixth} edition',
  edition: '{year} edition',
  latest: 'Changed most recently: {states}, since {date}',
  and: 'and',
  since: 'since {date}',
  asOf: 'As of {date}. Each date is the day the rule took effect, each state law gazette (LGBl.) the one that made the edition binding. Source: the federal legal information system (RIS).',
  overview: 'The OIB overview, for comparison',
  allStates: 'Compare all nine states',
};

export default { de, en };
