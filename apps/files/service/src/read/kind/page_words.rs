use lazy_regex::{Captures, Lazy, Regex, lazy_regex};
use std::borrow::Cow;

static CODE_FENCE: Lazy<Regex> = lazy_regex!(r"^[ \t]*(?:>[ \t]*|(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}|~{3,})(.*)$");
static CONTAINER: Lazy<Regex> = lazy_regex!(
    r#"^([ \t]*(?:>[ \t]*|(?:[-*+]|\d{1,9}[.)])[ \t]+)*):{3,}[ \t]*(?:(callout|details|columns|column)(?:\[((?:\\.|\[(?:\\.|[^\[\]\\])*\]|[^\[\]\\])*)\])?(?:\{(?:"[^"]*"|'[^']*'|[^"'}])*\})?[ \t]*$|[A-Za-z])"#
);
static CONTAINER_END: Lazy<Regex> = lazy_regex!(r"^([ \t>]*):{3,}[ \t]*$");
static LEAF: Lazy<Regex> = lazy_regex!(
    r#"^([ \t]*(?:>[ \t]*|(?:[-*+]|\d{1,9}[.)])[ \t]+)*)::(page|file|contents|open-points)(?:\[((?:\\.|\[(?:\\.|[^\[\]\\])*\]|[^\[\]\\])*)\])?(?:\{((?:"[^"]*"|'[^']*'|[^"'}])*)\})?[ \t]*$"#
);
static INLINE: Lazy<Regex> = lazy_regex!(
    r#"\\.|`[^`]*`|(?P<line_break>[ \t]*<(?i:br)[ \t]*/?>[ \t]*)|:{2,}|!\[(?:\\.|[^\[\]\\])*\]\([^()]*\)|[ \t]*:cite\[(?:\\.|\[(?:\\.|[^\[\]\\])*\]|[^\[\]\\])+\]\{(?P<cited>(?:"[^"]*"|'[^']*'|[^"'}])*)\}|:person\[(?P<person>(?:\\.|\[(?:\\.|[^\[\]\\])*\]|[^\[\]\\])+)\]\{(?P<attributes>[^}]*)\}|\[(?P<words>(?:\\.|\[(?:\\.|[^\[\]\\])*\]|[^\[\]\\])+)\]\((?:</app/[^<>]*>|/app/(?:[^\s()<>]|\([^\s()<>]*\))*)(?:[ \t]+(?:"[^"]*"|'[^']*'))?\)"#
);
static ATTRIBUTE: Lazy<Regex> = lazy_regex!(r#"(?:^|\s)([A-Za-z][\w-]*)=(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))"#);
static ESCAPED: Lazy<Regex> = lazy_regex!(r"\\([[:punct:]])");

struct Fence {
    sign: char,
    length: usize,
    quoted: usize,
}

struct Container {
    ours: bool,
    quoted: usize,
}

fn quoted(line: &str) -> usize {
    line.chars().take_while(|sign| matches!(sign, ' ' | '\t' | '>')).filter(|sign| *sign == '>').count()
}

fn opened_fence(line: &str) -> Option<Fence> {
    let found = CODE_FENCE.captures(line)?;
    let (marks, info) = (found.get(1)?.as_str(), found.get(2)?.as_str());
    let sign = marks.chars().next()?;
    (sign == '~' || !info.contains(sign)).then(|| Fence { sign, length: marks.len(), quoted: quoted(line) })
}

impl Fence {
    fn ends_with(&self, line: &str) -> bool {
        let marks = line.trim_start_matches([' ', '\t', '>']).trim_end();
        marks.len() >= self.length && marks.chars().all(|sign| sign == self.sign)
    }
}

fn states(attributes: &str, name: &str) -> bool {
    ATTRIBUTE.captures_iter(attributes).any(|found| {
        let value = [2, 3, 4].into_iter().find_map(|at| found.get(at)).map_or("", |value| value.as_str());
        found.get(1).is_some_and(|named| named.as_str() == name) && !value.trim().is_empty()
    })
}

fn group<'a>(found: &'a Captures<'_>, at: usize) -> &'a str {
    found.get(at).map_or("", |group| group.as_str())
}

fn unescaped(words: &str) -> Cow<'_, str> {
    ESCAPED.replace_all(words.trim(), "$1")
}

fn inline_words(line: &str) -> Cow<'_, str> {
    INLINE.replace_all(line, |found: &Captures<'_>| {
        if found.name("cited").is_some_and(|cited| states(cited.as_str(), "document") || states(cited.as_str(), "url")) {
            return String::new();
        }
        if found.name("line_break").is_some() {
            return " ".to_owned();
        }
        let person = found.name("person").filter(|_| states(found.name("attributes").map_or("", |attributes| attributes.as_str()), "user"));
        let words = person.or_else(|| found.name("words")).map(|words| unescaped(words.as_str())).filter(|words| !words.is_empty());
        words.unwrap_or_else(|| Cow::Borrowed(group(found, 0))).into_owned()
    })
}

fn on_its_own_line(markers: &str, label: &str) -> String {
    let markers = markers.trim_end();
    match unescaped(&inline_words(label)) {
        label if label.is_empty() => markers.to_owned(),
        label if markers.is_empty() => format!("{label}\n"),
        label => format!("{markers} {label}"),
    }
}

fn leaf_words(line: &str) -> Option<String> {
    let found = LEAF.captures(line)?;
    let (name, label, attributes) = (group(&found, 2), group(&found, 3), group(&found, 4));
    let ours = match name {
        "contents" => label.trim().is_empty(),
        "open-points" => !label.trim().is_empty() || states(attributes, "project"),
        _ => states(attributes, "href"),
    };
    ours.then(|| on_its_own_line(group(&found, 1), label))
}

pub(super) fn page_words(markdown: &str) -> String {
    let mut fence: Option<Fence> = None;
    let mut containers: Vec<Container> = Vec::new();
    let words = |line: &str| -> String {
        let depth = quoted(line);
        fence = fence.take().filter(|fence| fence.quoted <= depth);
        containers.retain(|container| container.quoted <= depth);
        if let Some(open) = &fence {
            if open.ends_with(line) {
                fence = None;
            }
            return line.to_owned();
        }
        fence = opened_fence(line);
        if fence.is_some() {
            return line.to_owned();
        }
        if let Some(found) = CONTAINER.captures(line) {
            let ours = found.get(2).is_some();
            containers.push(Container { ours, quoted: depth });
            return if ours { on_its_own_line(group(&found, 1), group(&found, 3)) } else { line.to_owned() };
        }
        if let Some(found) = CONTAINER_END.captures(line) {
            let ours = containers.pop().is_some_and(|container| container.ours);
            return if ours { group(&found, 1).trim_end().to_owned() } else { line.to_owned() };
        }
        leaf_words(line).unwrap_or_else(|| inline_words(line).into_owned())
    };
    markdown.split('\n').map(words).collect::<Vec<_>>().join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(markdown: &str) -> Vec<String> {
        page_words(markdown).lines().map(str::trim).filter(|line| !line.is_empty()).map(str::to_owned).collect()
    }

    #[test]
    fn a_page_keeps_the_words_of_its_directives_and_none_of_their_signs() {
        let page = "\
:::callout{tone=\"warning\"}
Frist beachten
:::

:::details[Offene **Fragen** \\[Statik\\]]
Wer rechnet nach?
:::

::::columns
:::column
Links
:::
:::column
Rechts
:::
::::

::contents
::page[Baubesprechung 3]{href=\"/app/files/1\"}
::file[Plan [Index C].pdf]{href=\"/app/files/2\"}
::open-points[Offenes im Projekt]{project=\"p-1\"}
::open-points{project=\"p-1\"}
- ::page[In der Liste]{href=\"/app/files/3\"}

:person[Kim Muster]{user=\"u-1\"} prüft das [Protokoll](/app/files/4 \"Titel\") und den [Plan (alt)](</app/files/5 6>).";
        assert_eq!(
            lines(page),
            [
                "Frist beachten",
                "Offene **Fragen** [Statik]",
                "Wer rechnet nach?",
                "Links",
                "Rechts",
                "Baubesprechung 3",
                "Plan [Index C].pdf",
                "Offenes im Projekt",
                "- In der Liste",
                "Kim Muster prüft das Protokoll und den Plan (alt).",
            ]
        );
    }

    #[test]
    fn a_sentence_is_found_without_the_source_behind_it() {
        let cite = r#":cite[Richtlinie [2019], Punkt 3.1, S. 5]{document="a.pdf" page="5" quote="mindestens {1,20} m"}"#;
        assert_eq!(
            page_words(&format!("Die Breite beträgt 1,20 m{cite}. Die Höhe 2 m {cite}{cite}, mehr nicht.")),
            "Die Breite beträgt 1,20 m. Die Höhe 2 m, mehr nicht."
        );
        assert_eq!(page_words(&format!("| 1,20 m{cite} | ja |")), "| 1,20 m | ja |");
        assert_eq!(page_words(r#"Bauwerke :cite[§ 88]{url="https://example.org/a"}."#), "Bauwerke.");
        for kept in [r#"a :cite[ohne Quelle]{page="2"}"#, r#"\:cite[A]{document="a.pdf"}"#, r#"`:cite[A]{document="a.pdf"}`"#] {
            assert_eq!(page_words(kept), kept);
        }
    }

    #[test]
    fn the_lines_of_a_cell_are_words_apart() {
        assert_eq!(page_words("| Aula <br>Nord<BR/>West | ja |"), "| Aula Nord West | ja |");
        for kept in ["`a<br>b`", r"a\<br>b"] {
            assert_eq!(page_words(kept), kept);
        }
    }

    #[test]
    fn a_label_stands_apart_from_the_words_that_follow_it() {
        assert_eq!(page_words(":::details[Fragen]\nWer rechnet nach?\n:::"), "Fragen\n\nWer rechnet nach?\n");
        assert_eq!(page_words("::page[Protokoll]{href=\"/app/files/1\"}\nDanach"), "Protokoll\n\nDanach");
    }

    #[test]
    fn a_directive_inside_a_quote_ends_with_the_quote() {
        assert_eq!(lines("> :::callout{tone=\"tip\"}\n> Tipp\n> :::\n> Weiter"), [">", "> Tipp", ">", "> Weiter"]);
        assert_eq!(lines("> :::callout\n> Tipp\n\n:::"), [">", "> Tipp", ":::"]);
    }

    #[test]
    fn code_shows_the_signs_as_written() {
        for code in [
            "```md\n:::callout{tone=\"tip\"}\n::page[A]{href=\"/app/1\"}\n[a](/app/1)\n:::\n```",
            "~~~~\n~~~\n:::columns\n:person[Kim]{user=\"u\"}\n~~~~",
            "- ```\n  ::contents\n  ```",
            "> ```\n> ::contents\n> ```",
            "`[a](/app/1)` und `:person[Kim]{user=\"u\"}`",
        ] {
            assert_eq!(page_words(code), code);
        }
        assert_eq!(page_words("```\n[a](/app/1)\n```\n[a](/app/1)"), "```\n[a](/app/1)\n```\na");
        assert_eq!(page_words("> ```\n[a](/app/1)"), "> ```\na");
    }

    #[test]
    fn markdown_without_page_directives_is_left_as_it_is() {
        let ordinary = "\
# Titel {#anker}

> Zitat mit [Verweis](https://example.org/app/1) und ![Bild](/app/bild.png)

:::check
| A | B |
:::

:::
Maßstab 1:100, Uhrzeit 10:30, a::b, std::vec, `x`:::
::page[ohne Ziel]
::page
::contents[Inhalt]
::open-points
::leader[A]{href=\"/app/1\"}
:person[Kim] und :person[Kim]{rolle=\"Statik\"} und \\:person[Kim]{user=\"u\"}
\\[Wort](/app/1), [Wort](/apparat/1), [Wort](app/1), [ ](/app/1)
:::calloutbox
Text
:::
1. Punkt\\*
";
        assert_eq!(page_words(ordinary), ordinary);
    }

    #[test]
    fn a_container_of_another_kind_keeps_its_own_end() {
        assert_eq!(page_words(":::callout\n:::check\nA\n:::\n:::\n:::"), "\n:::check\nA\n:::\n\n:::");
    }
}
