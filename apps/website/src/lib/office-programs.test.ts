import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import assistants from '../i18n/pages/assistants';
import comparison from '../i18n/pages/comparison';
import { LOCALES } from '../i18n/paths';
import { coveredTasks, covers, evidenceOf, isComing, isOwn, OFFICE_TASKS, PROGRAMS, PROJECT_TASKS, programName, programsFor, programsWithEveryLaw, projectTasksCovered, type OfficeProgram, type OfficeTask } from './office-programs';

const COPY = join(import.meta.dir, '../i18n');
const NUMBERS = { de: ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn'], en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'] };
const own = PROGRAMS.find(isOwn)!;
const others = PROGRAMS.filter((program) => !isOwn(program));
const widest = Math.max(...PROGRAMS.map(coveredTasks));
const coverTheProject = (programs: OfficeProgram[]) => PROJECT_TASKS.every((task) => programs.some((program) => covers(program, task)));

describe('the comparison of programs', () => {
  test('every claim leads to evidence', () => {
    for (const program of PROGRAMS)
      for (const task of Object.keys(program.does) as OfficeTask[]) {
        expect(OFFICE_TASKS).toContain(task);
        expect(evidenceOf(program, task, 'de').href).toMatch(isOwn(program) ? /^\// : /^https:\/\//);
      }
  });

  test.each([...LOCALES])('the figures in the copy are the figures of the data (%s)', (locale) => {
    const { title, hero, drawing, together, faq } = comparison[locale];
    const word = (count: number) => NUMBERS[locale][count];
    expect(title).toContain(String(PROGRAMS.length));
    expect(hero.text).toContain(`${PROGRAMS.length} `);
    expect(hero.text.toLowerCase()).toContain(word(OFFICE_TASKS.length - coveredTasks(own) - own.coming!.length));
    for (const count of [OFFICE_TASKS.length, widest, coveredTasks(own)]) expect(faq[0].a).toContain(word(count));
    expect(together.title.toLowerCase()).toContain(word(3));
    for (const text of [drawing.together, drawing.label, together.counts.own]) expect(text).toContain(word(PROJECT_TASKS.length));
  });

  test('what is only promised is called so and never counts as covered', () => {
    const promised = PROGRAMS.flatMap((program) => OFFICE_TASKS.filter((task) => isComing(program, task)).map((task) => ({ program, task })));
    expect(promised.map(({ program, task }) => `${program.id} ${task}`)).toEqual(['own dwg']);
    for (const { program, task } of promised) expect(covers(program, task)).toBe(false);
    expect(comparison.de.hero.text).toContain('DWG kommt.');
    expect(comparison.en.hero.text).toContain('DWG is coming.');
  });

  test('only our own program covers the six project tasks, and they lead the drawing', () => {
    expect(OFFICE_TASKS.slice(0, PROJECT_TASKS.length)).toEqual(PROJECT_TASKS);
    expect(PROJECT_TASKS.every((task) => own.does[task] && !own.does[task].limited)).toBe(true);
    expect(others.filter((program) => projectTasksCovered(program) >= PROJECT_TASKS.length)).toEqual([]);
    expect(others.map(projectTasksCovered).sort().reverse().slice(0, 3)).toEqual([3, 3, 2]);
  });

  test('without it the project takes the three programs the copy names, never two', () => {
    for (const locale of LOCALES) {
      const named = others.filter((program) => comparison[locale].together.lead.includes(programName(program)));
      expect(named).toHaveLength(3);
      expect(coverTheProject(named)).toBe(true);
    }
    expect(others.flatMap((one) => others.filter((two) => coverTheProject([one, two])))).toEqual([]);
  });

  test('no program covers every task, and none names the building law of both countries', () => {
    expect(widest).toBeLessThan(OFFICE_TASKS.length);
    expect(programsWithEveryLaw()).toEqual([]);
    expect(programsFor('law-de')).toHaveLength(5);
  });

  test('a competitor is named on the comparison page and nowhere else', async () => {
    const connected = JSON.stringify(assistants);
    const competitors = PROGRAMS.map(programName).filter((name) => name !== programName(own) && !connected.includes(name));
    const elsewhere = [...new Glob('**/!(*.test).ts').scanSync(COPY)].filter((file) => file !== 'pages/comparison.ts');
    const copies = await Promise.all(elsewhere.map(async (file) => ({ file, copy: JSON.stringify(await import(join(COPY, file))) })));
    expect(competitors).toContain('Veras');
    expect(copies.length).toBeGreaterThan(50);
    expect(copies.flatMap(({ file, copy }) => competitors.filter((name) => copy.includes(name)).map((name) => `${file}: ${name}`))).toEqual([]);
  });
});
