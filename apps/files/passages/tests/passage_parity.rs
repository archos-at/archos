use passages::{Label, Source, cut_named};
use reader::{Page, Pdf};
use serde_json::json;
use std::error::Error;
use std::path::Path;

#[test]
#[ignore = "exports the cut texts the binding-rule eval reads (evals/oib-retrieval); needs PASSAGE_MANIFEST and PASSAGE_OUT"]
fn passages_are_exported_for_the_eval() -> Result<(), Box<dyn Error>> {
    let (Ok(manifest), Ok(out)) = (std::env::var("PASSAGE_MANIFEST"), std::env::var("PASSAGE_OUT")) else { return Ok(()) };
    let out = Path::new(&out);
    std::fs::create_dir_all(out)?;
    for entry in std::fs::read_to_string(manifest)?.lines() {
        let Some((name, path)) = entry.split_once('\t') else { continue };
        let pages: Vec<Page> = Pdf::open(std::fs::read(path)?)?.pages().into_iter().flatten().collect();
        let file_name = format!("{name}.pdf");
        let rows: Vec<_> = cut_named(&pages, Source::Law, Label { file_name: &file_name, doc_class: None })
            .iter()
            .map(|passage| {
                let changes = passage.changes.as_ref().map(|changes| json!({"change_marks": changes.marks, "changes_against": changes.against}));
                json!({"text": passage.text, "embedded": passage.embedded(&file_name, None), "place": passage.place, "changes": changes})
            })
            .collect();
        std::fs::write(out.join(format!("{name}.law.json")), serde_json::to_string_pretty(&rows)?)?;
    }
    Ok(())
}
