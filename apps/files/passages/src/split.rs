use icu_segmenter::SentenceSegmenter;
use icu_segmenter::options::SentenceBreakInvariantOptions;
use lazy_regex::{Lazy, Regex, lazy_regex};
use std::ops::Range;
use text_splitter::{ChunkConfig, ChunkSizer, TextSplitter};

pub(super) const LIMIT: usize = 1024;
const OVERLAP: usize = 128;
const SENTENCE_END: &str = "\n\n";
const LINE_END: &str = "\n";
const ABBREVIATION_MARK: &str = "${word}_";

static ABBREVIATION: Lazy<Regex> = lazy_regex!(
    r"\b(?P<word>\p{L}|Abs|Art|Nr|Ziff|lit|gem|bzw|vgl|ggf|inkl|exkl|zzgl|max|min|mind|ca|Pkt|Kap|Abschn|Anh|Tab|Abb|Bsp|usw|etc|sog|lt|insb|insbes|bzgl|evtl|einschl|allg|entspr|Hrsg|Aufl|ff|Fn|Anm|Rz|Rn|Erl|Rev|BGBl|LGBl|Dr|Dipl|Ing|Mag|Arch|Bmst|St|Str|Jh|Mio|Mrd|Std|Tel|Fa|ehem|geb|gez|vs)\."
);
static GAP: Lazy<Regex> = lazy_regex!(r"\s+");

pub(super) fn tokens(text: &str) -> usize {
    bpe_openai::cl100k_base().count(text)
}

pub(super) fn parts(text: &str, room: usize) -> Vec<String> {
    Budget { capacity: room, overlap: OVERLAP }.spans(text).into_iter().filter_map(|span| text.get(span)).map(str::to_owned).collect()
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Budget {
    pub(super) capacity: usize,
    pub(super) overlap: usize,
}

impl Budget {
    pub(super) fn spans(self, text: &str) -> Vec<Range<usize>> {
        let outline = Outline::of(text);
        let measure = Measure { outline: &outline, text };
        let capacity = self.capacity.max(1);
        let plain = || ChunkConfig::new(capacity).with_sizer(measure);
        let config = plain().with_overlap(self.overlap).unwrap_or_else(|_| plain());
        TextSplitter::<Measure<'_>>::new(config).chunk_indices(&outline.text).map(|(start, chunk)| outline.in_text(start..start + chunk.len())).collect()
    }
}

#[derive(Debug)]
struct Outline {
    text: String,
    stretches: Vec<(usize, usize)>,
}

impl Outline {
    fn of(text: &str) -> Self {
        let masked = ABBREVIATION.replace_all(text, ABBREVIATION_MARK);
        let sentence_starts: Vec<usize> = SentenceSegmenter::new(SentenceBreakInvariantOptions::default()).segment_str(&masked.replace('\n', " ")).collect();
        let mut outline = Self { text: String::with_capacity(text.len()), stretches: vec![(0, 0)] };
        let mut copied = 0;
        for gap in GAP.find_iter(&masked) {
            outline.text.push_str(masked.get(copied..gap.start()).unwrap_or_default());
            let separator = if sentence_starts.binary_search(&gap.end()).is_ok() {
                SENTENCE_END
            } else if gap.as_str().contains('\n') {
                LINE_END
            } else {
                gap.as_str()
            };
            outline.text.push_str(separator);
            outline.stretches.push((outline.text.len(), gap.end()));
            copied = gap.end();
        }
        outline.text.push_str(masked.get(copied..).unwrap_or_default());
        outline
    }

    fn in_text(&self, span: Range<usize>) -> Range<usize> {
        self.offset(span.start, |stretch| stretch <= span.start)..self.offset(span.end, |stretch| stretch < span.end)
    }

    fn offset(&self, at: usize, holds: impl Fn(usize) -> bool) -> usize {
        let after = self.stretches.partition_point(|(outlined, _)| holds(*outlined));
        self.stretches.get(after.saturating_sub(1)).map_or(at, |(outlined, original)| original + at.saturating_sub(*outlined))
    }
}

#[derive(Debug, Clone, Copy)]
struct Measure<'a> {
    outline: &'a Outline,
    text: &'a str,
}

impl ChunkSizer for Measure<'_> {
    fn size(&self, chunk: &str) -> usize {
        let start = chunk.as_ptr().addr().checked_sub(self.outline.text.as_ptr().addr());
        let original = start.and_then(|start| self.text.get(self.outline.in_text(start..start + chunk.len())));
        tokens(original.unwrap_or(chunk))
    }
}
