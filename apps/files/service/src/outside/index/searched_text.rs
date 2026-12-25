use fancy_regex::Regex;
use std::borrow::Cow;
use std::sync::LazyLock;

const SOFT_HYPHEN: char = '\u{ad}';

const TORN_AT_LINE_END: &str = r"(?<=\p{L})[\x{ad}-][ \t]*\r?\n[ \t]*(?=\p{Ll})(?!(?:und|oder|bzw|sowie|bis|als)\b)";

static TORN: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(TORN_AT_LINE_END).ok());

pub(super) fn searched_text(text: &str) -> String {
    let joined = TORN.as_ref().map_or(Cow::Borrowed(text), |torn| torn.replace_all(text, ""));
    joined.replace(SOFT_HYPHEN, "")
}

#[cfg(test)]
mod searched_text_rules {
    use super::{TORN, searched_text};
    use serde::Deserialize;

    const CASES: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/knowledge-layer/tests/fixtures/torn_words.json"));

    #[derive(Deserialize)]
    struct Case {
        stored: String,
        searched: String,
    }

    #[test]
    fn the_index_searches_a_torn_word_joined_as_the_knowledge_layer_does() -> Result<(), serde_json::Error> {
        assert!(TORN.is_some(), "the torn-word pattern compiles");
        let cases: Vec<Case> = serde_json::from_str(CASES)?;
        assert!(cases.len() >= 10, "the cases the knowledge layer holds are read");
        for case in cases {
            assert_eq!(searched_text(&case.stored), case.searched, "{:?}", case.stored);
        }
        Ok(())
    }
}
