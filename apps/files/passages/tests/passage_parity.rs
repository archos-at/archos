use passages::{CUT_VERSION, Label, Source, cut_named};
use reader::{Page, Pdf};
use serde_json::json;
use std::error::Error;
use std::path::Path;
use std::time::Instant;

const TIMED_RUNS: usize = 5;

#[test]
#[ignore = "exports passages for the comparison with the Python cutters; needs PASSAGE_MANIFEST and PASSAGE_OUT"]
fn passages_are_exported_for_comparison() -> Result<(), Box<dyn Error>> {
    let (Ok(manifest), Ok(out)) = (std::env::var("PASSAGE_MANIFEST"), std::env::var("PASSAGE_OUT")) else { return Ok(()) };
    let out = Path::new(&out);
    std::fs::create_dir_all(out)?;
    let mut timings = Vec::new();
    for entry in std::fs::read_to_string(manifest)?.lines() {
        let Some((name, path)) = entry.split_once('\t') else { continue };
        let pages: Vec<Page> = Pdf::open(std::fs::read(path)?)?.pages().into_iter().flatten().collect();
        std::fs::write(out.join(format!("{name}.pages.json")), serde_json::to_string(&pages)?)?;
        let file_name = format!("{name}.pdf");
        let label = Label { file_name: &file_name, doc_class: None };
        for (mode, source) in [("office", Source::Office), ("law", Source::Law)] {
            let mut fastest = f64::MAX;
            let mut passages = Vec::new();
            for _ in 0..TIMED_RUNS {
                let started = Instant::now();
                passages = cut_named(&pages, source, label);
                fastest = fastest.min(started.elapsed().as_secs_f64() * 1000.0);
            }
            let rows: Vec<_> = passages
                .iter()
                .map(|passage| {
                    let changes = passage.changes.as_ref().map(|changes| json!({"change_marks": changes.marks, "changes_against": changes.against}));
                    json!({"text": passage.text, "embedded": passage.embedded(&file_name, None), "place": passage.place, "changes": changes})
                })
                .collect();
            std::fs::write(out.join(format!("{name}.{mode}.json")), serde_json::to_string_pretty(&rows)?)?;
            timings.push(
                json!({"name": name, "mode": mode, "cut_version": CUT_VERSION, "pages": pages.len(), "passages": passages.len(), "milliseconds": fastest}),
            );
        }
    }
    std::fs::write(out.join("timings.json"), serde_json::to_string_pretty(&timings)?)?;
    Ok(())
}
