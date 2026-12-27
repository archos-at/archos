import type { BlogBlocksCopy } from './copy';

export const en: BlogBlocksCopy = {
  title: 'Blocks for blog posts',
  description: 'The blocks that can be placed in a post, with example content. Not linked, not indexed.',
  kicker: 'Internal',
  heading: 'Blocks for blog posts.',
  lead: 'Every block the editors can place in a post, with example content from an architecture office. All numbers on this page are example values.',
  blocks: {
    keyTakeaways: {
      name: 'Key takeaways',
      note: 'Sits at the top of a post, three to five sentences to take away.',
      examples: [
        {
          items: [
            'Rev. D changes three things inside the module: the workplace, a built-in cabinet and an installation wall.',
            'Structure, facade and the walls between modules are unchanged.',
            'Every change goes back to a meeting record, an email or the room schedule.',
          ],
        },
      ],
    },
    keyFigures: {
      name: 'Key figures',
      note: 'Two to four values in a row. Every value names its source.',
      examples: [
        {
          items: [
            { value: '3', label: 'changes inside the module', source: 'Comparison of Rev. C with Rev. D, module 1:25' },
            { value: '0', label: 'changes to structure and facade', source: 'Comparison of Rev. C with Rev. D, module 1:25' },
            { value: '10', label: 'meeting records and emails read', source: 'Project files as of 25 Sept.' },
          ],
        },
      ],
    },
    image: {
      name: 'Image',
      note: 'A picture or drawing that reaches out of the reading column, with its caption below.',
      examples: [
        {
          image: 'revision-d',
          alt: 'Floor plan of a residential module with kitchen counter, bathroom and entrance.',
          caption: 'Residential module in plan, Rev. D of 25 September.',
        },
      ],
    },
    screenshot: {
      name: 'Product screenshot',
      note: 'Like an image, with a title in front of the caption.',
      examples: [
        {
          image: 'model-check',
          alt: 'Report on a building model with a list of the deviations found.',
          title: 'A check on the model',
          caption: 'Every deviation names the element and the rule behind it.',
        },
      ],
    },
    gallery: {
      name: 'Gallery',
      note: 'Several pictures to page through with a mouse, a finger or the arrow keys.',
      examples: [
        {
          label: 'Two revisions of a residential module',
          items: [
            { title: 'Rev. C, 12 Sept.', text: 'The kitchen counter stands in the middle of the upper wall.', image: 'revision-c', alt: 'Floor plan of a residential module, Rev. C: kitchen counter in the middle of the upper wall, bathroom top right, entrance on the right.' },
            { title: 'Rev. D, 25 Sept.', text: 'The kitchen counter runs the full width.', image: 'revision-d', alt: 'The same floor plan in Rev. D: kitchen counter across the full width with a desk, built-in cabinet at the entrance, installation wall at the bathroom.' },
          ],
        },
      ],
    },
    compare: {
      name: 'Before and after',
      note: 'Two revisions of the same drawing. The divider moves with a mouse, a finger and the arrow keys.',
      examples: [
        {
          before: 'revision-c',
          beforeAlt: 'Floor plan of a residential module, Rev. C: kitchen counter in the middle of the upper wall, bathroom top right, entrance on the right.',
          beforeLabel: 'Rev. C, 12 Sept.',
          after: 'revision-d',
          afterAlt: 'The same floor plan in Rev. D: kitchen counter across the full width with a desk, built-in cabinet at the entrance, installation wall at the bathroom.',
          afterLabel: 'Rev. D, 25 Sept.',
          caption: 'Residential module in plan, Rev. C of 12 September and Rev. D of 25 September.',
        },
      ],
    },
    annotatedImage: {
      name: 'Image with markers',
      note: 'Numbers on a drawing and the same numbers below it with their notes.',
      examples: [
        {
          image: 'revision-d',
          imageAlt: 'Floor plan of a residential module in Rev. D with three numbered markers.',
          markers: [
            {
              x: 22.5,
              y: 26,
              title: 'Workplace built into the kitchen counter',
              text: 'The counter now runs the full width of the module, with a desk on the left. The client asked for a workplace in every unit, meeting record no. 12.',
            },
            { x: 80.3, y: 74, title: 'Built-in cabinet at the entrance', text: 'More storage, as the room schedule asks for every unit, p. 6.' },
            {
              x: 65,
              y: 40,
              title: 'Installation wall at the bathroom',
              text: 'The services now run together in the new lining wall instead of through the wall between modules. Building services meeting of 25 September.',
            },
          ],
          caption: 'What changed in Rev. D, with the record behind each change.',
        },
      ],
    },
    chart: {
      name: 'Charts',
      note: 'Bars, grouped or stacked, and lines. The editors type the values as a small table, the server draws the chart.',
      examples: [
        {
          form: 'bar',
          title: 'Each revision changes fewer rooms.',
          caption: 'Rooms changed per revision, housing with 24 units.',
          labels: ['Rev. A', 'Rev. B', 'Rev. C', 'Rev. D', 'Rev. E'],
          series: [{ name: 'Rooms changed', values: [14, 9, 6, 3, 1] }],
          source: 'Example values',
        },
        {
          form: 'bar',
          title: 'Most revisions come during construction documents.',
          caption: 'Revisions per work stage in two projects.',
          labels: ['Pre-design', 'Design', 'Permit', 'Construction'],
          series: [
            { name: 'Housing, Seestadt', values: [4, 6, 3, 11] },
            { name: 'School, Floridsdorf', values: [3, 5, 4, 9] },
          ],
          source: 'Example values',
        },
        {
          form: 'bar',
          stacking: 'stacked',
          title: 'Most queries concern fire safety.',
          caption: 'Queries from the authority per month, by topic.',
          labels: ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June'],
          series: [
            { name: 'Fire safety', values: [5, 7, 4, 6, 8, 5] },
            { name: 'Accessibility', values: [2, 3, 2, 4, 2, 3] },
            { name: 'Parking', values: [1, 1, 2, 1, 0, 2] },
          ],
          source: 'Example values',
        },
        {
          form: 'line',
          title: 'Open queries fall towards the permit application.',
          caption: 'Open and new queries in the project per calendar week.',
          axisLabel: 'Queries',
          labels: ['W 30', 'W 31', 'W 32', 'W 33', 'W 34', 'W 35', 'W 36', 'W 37', 'W 38', 'W 39', 'W 40', 'W 41'],
          series: [
            { name: 'Open', values: [18, 21, 24, 22, 19, 17, 15, 12, 10, 7, 5, 3] },
            { name: 'New', values: [6, 7, 5, 3, 2, 3, 2, 1, 2, 1, 1, 0] },
          ],
          source: 'Example values',
        },
      ],
    },
    legalSource: {
      name: 'Legal source',
      note: 'A norm or a law the post relies on: the passage, the edition, its wording and the way to the source.',
      examples: [
        {
          title: 'OIB-Richtlinie 3',
          section: 'Point 11.2.1',
          version: 'Edition May 2023',
          issuer: 'Austrian Institute of Construction Engineering',
          excerpt: 'Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen.',
          excerptLang: 'de',
          url: 'https://www.oib.or.at/',
        },
      ],
    },
    qaExcerpt: {
      name: 'Question and answer',
      note: 'A question from the office and the answer as the workspace gives it, with its sources.',
      examples: [
        {
          question: 'Is the stair wide enough as an escape route?',
          asker: 'Project lead, housing in Vienna',
          answer:
            '**Yes, except in one place.** The fire safety concept sets a clear width of at least 1.20 m for the stair. The 1:100 floor plan shows 1.30 m, with the handrail already taken off.\n\nAt the landing on the second floor a shaft narrows it to 1.15 m. That should be settled with the building services engineers before the plan goes in for the permit.',
          sources: [
            { kind: 'project', title: 'Floor plans 1:100', detail: 'Rev. D' },
            { kind: 'project', title: 'Fire safety concept', detail: 'point 4.2' },
            { kind: 'building_law', title: 'OIB-Richtlinie 2', detail: 'point 5' },
            { kind: 'office', title: 'Escape route checklist' },
          ],
          sourceCount: 7,
        },
      ],
    },
    quote: {
      name: 'Quote',
      note: 'A sentence by a person, and below it who said it.',
      examples: [
        {
          quote: 'Here stands a sentence that someone really said and approved in this form.',
          name: 'First name Last name',
          role: 'Project lead',
          office: 'Example office',
        },
      ],
    },
    callout: {
      name: 'Note',
      note: 'A remark beside the text. The important version stands out more.',
      examples: [
        {
          tone: 'note',
          title: 'State of the documents',
          text: 'The revisions in this post are from 25 September. Later changes are not included.',
        },
        {
          tone: 'important',
          title: 'Check before the permit application',
          text: 'The width at the landing is below the figure in the fire safety concept.',
        },
      ],
    },
    code: {
      name: 'Code',
      note: 'Commands, excerpts from files, formats.',
      examples: [
        {
          language: 'text',
          code: "#88= IFCWALL('2O2Fr$t4X7Zf8NOew3FLKr',#5,'EG IW Wohnen/Büro',$,$,#71,#86,$,.PARTITIONING.);\n#91= IFCRELVOIDSELEMENT('1YvctVUKr0kugbFTf53O9L',#5,$,$,#88,#90);",
        },
      ],
    },
    cta: {
      name: 'Call to action',
      note: 'A next step at the end of a post, with one or two targets on the website.',
      examples: [
        {
          title: 'See it with one of your projects?',
          text: 'We show you a real question from your office.',
          primary: 'demo',
          secondary: 'contact',
        },
      ],
    },
    customFigure: {
      name: 'Custom figure',
      note: 'A figure built for one post. The editors choose it from a list, it is built and tested in code.',
      examples: [
        {
          figure: 'three-houses-plan',
          caption: 'A floor plan to switch. All three houses come from the same order.',
        },
      ],
    },
    isoStackFigure: {
      name: 'Stack',
      note: 'The layers of a system from top to bottom, with what joins them from the side.',
      examples: [
        {
          title: 'The way to an answer',
          alt: 'Exploded stack of six layers: sources, ingestion, index, retrieval, verification, answer',
          caption: 'Every {name} answer falls through this stack. Each layer only trusts what the layer above already cleaned up.',
          layers: [
            { label: 'Sources', sublabel: 'Law, office, project, web', glyph: 'tiles' },
            { label: 'Ingestion', sublabel: 'Text, tables, drawings', glyph: 'funnel' },
            { label: 'Index', sublabel: 'Vectors and full text in one store', glyph: 'disc', accent: true },
            { label: 'Retrieval', sublabel: 'Two channels in parallel', glyph: 'lines' },
            { label: 'Verification', sublabel: 'Quotes checked against the source', glyph: 'check' },
            { label: 'Answer', sublabel: 'Cited down to the page', glyph: 'doc' },
          ],
          satellites: [
            { layer: 5, label: 'Project memory', sub: 'Notes, recalled per question' },
            { layer: 5, label: 'Lessons', sub: 'From your reports, platform-wide' },
          ],
        },
      ],
    },
    scopeFigure: {
      name: 'Levels',
      note: 'Areas that lie inside one another, and who sees them.',
      examples: [
        {
          title: 'Four levels, one inside the other',
          alt: 'Four nested frames: platform with shared building law, office archive, project documents, conversation. An arrow shows a question searching outward from the conversation.',
          caption: 'A question searches outward from where it is asked: its conversation, its project, your office, the shared law. It never searches inward from outside, and never sideways into another office.',
          levels: [
            { label: 'Platform', holds: 'Building law, shared lessons', visible: 'Everyone' },
            { label: 'Office', holds: 'Your archive, your standards', visible: 'Your office' },
            { label: 'Project', holds: 'Briefs, permits, drawings', visible: 'Project members' },
            { label: 'Conversation', holds: 'What you attach right now', visible: 'This chat' },
          ],
          search: 'A question searches outward',
        },
      ],
    },
    hybridFigure: {
      name: 'Two ways',
      note: 'One question, two ways to search, one shared list.',
      examples: [
        {
          title: 'Two channels, one candidate list',
          alt: 'A question branching into a semantic and a lexical channel, merged into one candidate list with a per-document cap',
          caption: 'Each channel covers the other\'s blind spot: embeddings find paraphrase, exact matching finds section numbers. The cap keeps a 200 page guideline from crowding out a two page decree.',
          labels: {
            query: 'Question',
            querySub: '“Escape route width, kindergarten?”',
            semantic: 'Semantic channel',
            semanticSub: 'Finds paraphrase',
            lexical: 'Lexical channel',
            lexicalSub: 'Finds “OIB-4 Punkt 2.1.1”',
            merge: 'Candidates merged',
            mergeSub: 'Both channels count',
            cap: 'Cap per document',
            capSub: 'No PDF crowds out the rest',
          },
        },
      ],
    },
    lessonLoopFigure: {
      name: 'Loop',
      note: 'Six steps and the way back to the first.',
      examples: [
        {
          title: 'The learning loop',
          alt: 'Six stations in a cycle: report, anonymization, distillation, audit, deduplication, active lesson flowing back into every answer',
          caption: 'A report travels the loop without any further work from you. The control group deliberately sits outside it: a small share of conversations gets no lessons, so their effect stays measurable.',
          labels: {
            steps: [
              { label: 'Report', sub: 'Category and one sentence' },
              { label: 'Anonymization', sub: 'Names and projects removed' },
              { label: 'Distillation', sub: 'The mistake behind the case' },
              { label: 'Audit', sub: 'Second model, independent' },
              { label: 'Deduplication', sub: '50 reports, one lesson' },
              { label: 'Lesson active', sub: 'Platform-wide' },
            ],
            loop: 'Every answer carries it',
            holdout: 'Control group',
            holdoutSub: 'Conversations without lessons',
          },
        },
      ],
    },
  },
};
