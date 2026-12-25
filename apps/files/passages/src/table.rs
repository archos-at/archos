use super::leaf::{Leaf, LooseTable, chars};
use super::{Caption, Draft, Heading, MAX_PASSAGE_PAGES, Pages, Place};
use reader::{Table, Tinted};
use std::collections::HashSet;
use std::ops::Range;

const MAX_PART_CHARS: usize = 1600;
const CONJUNCTIONS: [&str; 5] = ["und", "oder", "bzw.", "sowie", "bis"];

#[derive(Debug)]
pub(super) struct Fragment {
    pub(super) label: String,
    pub(super) title: String,
    pub(super) rows: Vec<Vec<Tinted>>,
    pub(super) page: u32,
    pub(super) continuation: bool,
}

#[derive(Debug)]
pub(super) struct Stretch {
    pub(super) from: (u32, usize),
    pub(super) lead: String,
    pub(super) home: Option<Home>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Home {
    pub heading: Heading,
    pub section: Option<u32>,
}

#[derive(Debug)]
struct Joined {
    caption: Caption,
    rows: Vec<Vec<Tinted>>,
    row_pages: Vec<u32>,
    header_rows: usize,
}

pub(super) fn filled_rows(table: &Table, pipe: &str) -> Vec<Vec<Tinted>> {
    let clean = |row: usize, column: usize| one_line(&table.cell(row, column)).replaced('|', pipe);
    let rows = table.rows.iter().enumerate().map(|(at, row)| (0..row.len()).map(|column| clean(at, column)).collect::<Vec<_>>());
    rows.filter(|row| row.iter().any(|cell| !cell.text.is_empty())).collect()
}

fn one_line(cell: &Tinted) -> Tinted {
    let mut text = Tinted::default();
    for line in cell.text.lines().map(|line| words_of(cell, line)).filter(|line| !line.text.is_empty()) {
        match line_break(&text.text, &line.text) {
            Break::InAWord => text.truncate(text.text.len() - 1),
            Break::AtAHyphen => {}
            Break::BetweenWords if !text.text.is_empty() => text.push_str(" "),
            Break::BetweenWords => {}
        }
        text.push(&line);
    }
    text
}

fn words_of(cell: &Tinted, line: &str) -> Tinted {
    let at = |part: &str| part.as_ptr() as usize - cell.text.as_ptr() as usize;
    let words: Vec<Tinted> = line.split_whitespace().map(|word| Tinted::of(&cell.text, &cell.tints, at(word)..at(word) + word.len())).collect();
    Tinted::joined(&words, " ")
}

fn same_rows(rows: &[Vec<Tinted>], others: &[Vec<Tinted>]) -> bool {
    rows.len() == others.len()
        && rows.iter().zip(others).all(|(row, other)| row.len() == other.len() && row.iter().zip(other).all(|(cell, other)| cell.text == other.text))
}

enum Break {
    InAWord,
    AtAHyphen,
    BetweenWords,
}

fn line_break(above: &str, below: &str) -> Break {
    let hyphenated = above.strip_suffix('-').is_some_and(|word| word.ends_with(char::is_alphabetic));
    let suspended = below.split(' ').next().is_some_and(|word| CONJUNCTIONS.contains(&word));
    match below.chars().next() {
        Some(first) if hyphenated && !suspended && first.is_lowercase() => Break::InAWord,
        Some(first) if hyphenated && first.is_uppercase() => Break::AtAHyphen,
        _ => Break::BetweenWords,
    }
}

fn header_rows(rows: &[Vec<Tinted>]) -> usize {
    let below = rows.get(1).filter(|_| rows.len() > 2);
    let spans = below.is_some_and(|row| row.first().is_some_and(|cell| cell.text.is_empty()) && row.iter().skip(1).any(|cell| !cell.text.is_empty()));
    if spans { 2 } else { 1 }
}

fn joined<'a>(fragments: impl IntoIterator<Item = &'a Fragment>) -> Vec<Joined> {
    let mut tables: Vec<Joined> = Vec::new();
    for fragment in fragments {
        match tables.last_mut().filter(|table| fragment.continuation && table.caption.id == fragment.label) {
            Some(table) => {
                let repeated =
                    table.rows.get(..table.header_rows).is_some_and(|header| fragment.rows.get(..header.len()).is_some_and(|start| same_rows(start, header)));
                let skipped = if repeated { table.header_rows } else { 0 };
                let added = fragment.rows.iter().skip(skipped);
                table.row_pages.extend(added.clone().map(|_| fragment.page));
                table.rows.extend(added.cloned());
            }
            None => tables.push(Joined {
                caption: Caption { id: fragment.label.clone(), title: fragment.title.clone() },
                rows: fragment.rows.clone(),
                row_pages: vec![fragment.page; fragment.rows.len()],
                header_rows: header_rows(&fragment.rows),
            }),
        }
    }
    tables
}

fn row_line(row: &[Tinted], width: usize) -> Tinted {
    let empty = Tinted::default();
    let mut line = Tinted::plain("| ");
    line.push(&Tinted::joined((0..width).map(|at| row.get(at).unwrap_or(&empty)), " | "));
    line.push_str(" |");
    line
}

fn head_line(header: &[Vec<Tinted>], width: usize) -> Tinted {
    match header {
        [] => row_line(&[], width),
        [only] => row_line(only, width),
        [top, sub, ..] => {
            let empty = Tinted::default();
            let mut last = &empty;
            let merged: Vec<Tinted> = (0..width)
                .map(|at| {
                    let (top, sub) = (top.get(at).unwrap_or(&empty), sub.get(at).unwrap_or(&empty));
                    if !top.text.is_empty() {
                        last = top;
                    }
                    if sub.text.is_empty() { top.clone() } else { Tinted::joined([last, sub], " ").trimmed() }
                })
                .collect();
            row_line(&merged, width)
        }
    }
}

fn parts(rows: &[Vec<Tinted>], header_rows: usize, max_chars: usize) -> Vec<Tinted> {
    paged_parts(rows, header_rows, max_chars, &[]).into_iter().map(|(markdown, _)| markdown).collect()
}

fn paged_parts(rows: &[Vec<Tinted>], header_rows: usize, max_chars: usize, row_pages: &[u32]) -> Vec<(Tinted, Range<usize>)> {
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    let head = [head_line(rows.get(..header_rows).unwrap_or_default(), width), Tinted::plain(&format!("|{}", "---|".repeat(width)))];
    let head_chars: usize = head.iter().map(|line| chars(&line.text) + 1).sum();
    let notes_from = rows.iter().rposition(|row| footnote(row).is_none()).map_or(0, |at| at + 1).max(header_rows);
    let mut groups: Vec<Group> = vec![Group::from(header_rows)];
    let mut size = head_chars;
    for (at, row) in rows.iter().enumerate().skip(header_rows) {
        let note = footnote(row).filter(|_| at >= notes_from);
        let line = note.cloned().unwrap_or_else(|| row_line(row, width));
        let cost = chars(&line.text) + 1;
        let opened = groups.last().and_then(|group| row_pages.get(group.taken.start));
        let beyond = opened.zip(row_pages.get(at)).is_some_and(|(first, page)| page.saturating_sub(*first) >= MAX_PASSAGE_PAGES);
        if groups.last().is_some_and(|group| !group.is_empty()) && (size + cost > max_chars || beyond) {
            groups.push(Group::from(at));
            size = head_chars;
        }
        if let Some(group) = groups.last_mut() {
            group.take(at, line, note.is_some());
        }
        size += cost;
    }
    groups.into_iter().filter(|group| !group.is_empty()).map(|group| group.written(&head)).collect()
}

struct Group {
    body: Vec<Tinted>,
    notes: Vec<Tinted>,
    taken: Range<usize>,
}

impl Group {
    fn from(at: usize) -> Self {
        Self { body: Vec::new(), notes: Vec::new(), taken: at..at }
    }

    fn take(&mut self, at: usize, line: Tinted, note: bool) {
        let lines = if note { &mut self.notes } else { &mut self.body };
        lines.push(line);
        self.taken.end = at + 1;
    }

    fn is_empty(&self) -> bool {
        self.body.is_empty() && self.notes.is_empty()
    }

    fn written(self, head: &[Tinted]) -> (Tinted, Range<usize>) {
        let table = Tinted::joined(head.iter().chain(&self.body), "\n");
        let blocks: Vec<Tinted> = [table, Tinted::joined(&self.notes, "\n")].into_iter().filter(|block| !block.text.is_empty()).collect();
        (Tinted::joined(&blocks, "\n\n"), self.taken)
    }
}

fn footnote(row: &[Tinted]) -> Option<&Tinted> {
    let (first, rest) = row.split_first()?;
    let marked = first.text.split_once(' ').is_some_and(|(mark, _)| is_note_mark(mark));
    (marked && rest.iter().all(|cell| cell.text.is_empty())).then_some(first)
}

fn is_note_mark(mark: &str) -> bool {
    let number = mark.strip_prefix('(').unwrap_or(mark).strip_suffix(')');
    let numbered = number.is_some_and(|number| !number.is_empty() && number.chars().all(|digit| digit.is_ascii_digit()));
    numbered || !mark.is_empty() && mark.chars().all(|star| star == '*')
}

fn pages_of(row_pages: &[u32], taken: Range<usize>) -> Option<Pages> {
    let pages = row_pages.get(taken)?;
    Some(Pages { first: *pages.iter().min()?, last: *pages.iter().max()? })
}

fn part_suffix(part: usize, count: usize) -> String {
    if count > 1 { format!(" (Teil {} von {count})", part + 1) } else { String::new() }
}

fn part_number(part: usize) -> u32 {
    u32::try_from(part + 1).unwrap_or(u32::MAX)
}

pub(super) fn captioned(leaves: &[&Leaf<'_>], title: Option<&str>) -> Vec<Draft> {
    let mut drafts = Vec::new();
    for table in joined(leaves.iter().flat_map(|leaf| &leaf.captioned)) {
        let caption = table.caption.line();
        let lead = title.filter(|title| !title.is_empty()).map_or_else(String::new, |title| format!("{title}\n"));
        let parts = paged_parts(&table.rows, table.header_rows, MAX_PART_CHARS, &table.row_pages);
        let count = parts.len();
        let whole = pages_of(&table.row_pages, 0..table.row_pages.len());
        for (part, (markdown, taken)) in parts.into_iter().enumerate() {
            let Some(pages) = pages_of(&table.row_pages, taken).or(whole) else { continue };
            drafts.push(Draft::tinted(
                led(&format!("{lead}{caption}{}\n\n", part_suffix(part, count)), &markdown),
                Place::CaptionedTable { pages, caption: table.caption.clone(), part: part_number(part) },
            ));
        }
    }
    drafts
}

fn stands_in<'s>(found: &LooseTable<'_>, stretches: &'s [Stretch]) -> Option<&'s Stretch> {
    let above = stretches.iter().filter(|stretch| stretch.from < (found.page, found.blocks_above));
    above.max_by_key(|stretch| stretch.from).filter(|stretch| stretch.home.is_some())
}

pub(super) fn loose(leaf: &Leaf<'_>, stretches: &[Stretch]) -> Vec<Draft> {
    let mut drafts = Vec::new();
    for found in &leaf.loose {
        let rows = filled_rows(found.table, "\\|");
        let stretch = stands_in(found, stretches);
        let home = stretch.and_then(|stretch| stretch.home.clone());
        let marker = stretch.map_or_else(|| format!("[TABLE from page {}]", found.page), |stretch| stretch.lead.clone());
        if rows.len() < 2 {
            let place = Place::Table { page: found.page, index: found.index, part: None, home };
            drafts.push(Draft::tinted(led(&format!("{marker}\n\n"), &found.table.painted()), place));
            continue;
        }
        let parts = parts(&rows, 1, MAX_PART_CHARS);
        let count = parts.len();
        for (part, markdown) in parts.into_iter().enumerate() {
            let place = Place::Table { page: found.page, index: found.index, part: Some(part_number(part)), home: home.clone() };
            drafts.push(Draft::tinted(led(&format!("{marker}{}\n\n", part_suffix(part, count)), &markdown), place));
        }
    }
    drafts
}

fn led(lead: &str, body: &Tinted) -> Tinted {
    let mut text = Tinted::plain(lead);
    text.push(body);
    text
}

pub(super) fn page_text(leaf: &Leaf<'_>, margins: &HashSet<(u32, usize)>) -> Tinted {
    let mut blocks: Vec<Tinted> = Vec::new();
    if !leaf.lines.is_empty() {
        blocks.push(leaf.tinted_text(margins));
    }
    for fragment in &leaf.captioned {
        let caption = Caption { id: fragment.label.clone(), title: fragment.title.clone() };
        let (caption, header_rows) = if fragment.continuation { (String::new(), 0) } else { (caption.line(), header_rows(&fragment.rows)) };
        let body = Tinted::joined(&parts(&fragment.rows, header_rows, usize::MAX), "\n");
        let pieces: Vec<Tinted> = [Tinted::plain(&caption), body].into_iter().filter(|block| !block.text.is_empty()).collect();
        blocks.push(Tinted::joined(&pieces, "\n\n"));
    }
    Tinted::joined(&blocks, "\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(cells: &[&[&str]]) -> Vec<Vec<Tinted>> {
        cells.iter().map(|row| row.iter().map(|cell| Tinted::plain(cell)).collect()).collect()
    }

    #[test]
    fn the_footnotes_closing_a_table_stand_under_it_as_lines() {
        let table = rows(&[
            &["Bauteil", "GK 4", "GK 5"],
            &["2.4 Bodenbeläge", "Cfl-s1 (6)", "Cfl-s1"],
            &["(1) zählt nicht", "", ""],
            &["4.1 Dächer", "BROOF (t1)", "BROOF (t1) (8)"],
            &["(6) Laubhölzer sind zulässig;", "", ""],
            &["(8) Bei Dächern mit einer Neigung ≥ 20° …", "", ""],
        ]);
        let written: Vec<String> = parts(&table, 1, usize::MAX).into_iter().map(|part| part.text).collect();
        assert_eq!(
            written,
            [
                "| Bauteil | GK 4 | GK 5 |\n|---|---|---|\n| 2.4 Bodenbeläge | Cfl-s1 (6) | Cfl-s1 |\n| (1) zählt nicht |  |  |\n| 4.1 Dächer | BROOF (t1) | BROOF (t1) (8) |\n\n(6) Laubhölzer sind zulässig;\n(8) Bei Dächern mit einer Neigung ≥ 20° …"
            ]
        );
    }

    #[test]
    fn a_part_cut_among_the_footnotes_keeps_them_under_its_head() {
        let table =
            rows(&[&["Bauteil", "GK 4"], &["2.4 Bodenbeläge", "Cfl-s1 (6)"], &["(6) Laubhölzer sind zulässig;", ""], &["(7) Bei Dächern genügt Kies;", ""]]);
        let written: Vec<String> = parts(&table, 1, 90).into_iter().map(|part| part.text).collect();
        assert_eq!(
            written,
            [
                "| Bauteil | GK 4 |\n|---|---|\n| 2.4 Bodenbeläge | Cfl-s1 (6) |",
                "| Bauteil | GK 4 |\n|---|---|\n\n(6) Laubhölzer sind zulässig;\n(7) Bei Dächern genügt Kies;"
            ]
        );
    }
}
