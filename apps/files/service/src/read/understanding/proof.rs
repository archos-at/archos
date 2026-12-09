use super::look::{PageKind, Reading, SettledBy, Storey, View};
use super::model::Models;
use super::relate::Version;
use super::{Limits, PageRead, Pictures, Understander, Understanding, transcribe};
use crate::outside::provider::{AtOnce, Observation, Provider, Step};
use memory::{Budget, Cgroup, Room};
use reader::{Page, Pdf};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const KEY_NAME: &str = "OPENROUTER_KEY=";

fn setting(name: &str) -> Fallible<String> {
    std::env::var(name).map_err(|_| format!("{name} is not set; run tests/understand-proof.sh").into())
}

fn understander() -> Fallible<Understander> {
    let env_file = std::fs::read_to_string(setting("UNDERSTAND_PROOF_KEY_FILE")?)?;
    let key = env_file.lines().find_map(|line| line.strip_prefix(KEY_NAME)).ok_or("the key file names no OPENROUTER_KEY")?;
    let mut models = Models::openrouter(key.trim().trim_matches(['"', '\'']));
    if let Ok(model) = std::env::var("UNDERSTAND_PROOF_TEXT_MODEL") {
        models.text.model = model;
    }
    if let Ok(model) = std::env::var("UNDERSTAND_PROOF_VISION_MODEL") {
        models.vision.model.clone_from(&model);
        models.transcription.model = model;
    }
    let look_long_side = std::env::var("UNDERSTAND_PROOF_LOOK_SIDE").ok().and_then(|side| side.parse().ok()).unwrap_or(Limits::default().look_long_side);
    let room = Room::new(Budget::of(&Cgroup::mounted(), 0).work, std::thread::available_parallelism().map_or(1, usize::from));
    Ok(Understander { asker: Provider::new(AtOnce::default())?, models, limits: Limits { look_long_side, ..Limits::default() }, room })
}

fn out_dir() -> Fallible<PathBuf> {
    let dir = PathBuf::from(setting("UNDERSTAND_PROOF_OUT")?);
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn opened(folder: &Path, name: &str) -> Fallible<(Arc<Pdf>, Vec<Page>)> {
    let pdf = Pdf::open(std::fs::read(folder.join(name).join("doc.pdf"))?)?;
    let pages = pdf.pages().into_iter().flatten().collect();
    Ok((Arc::new(pdf), pages))
}

#[derive(Debug, Clone, Copy, Default, Serialize)]
struct Tally {
    requests: u64,
    input_tokens: u64,
    output_tokens: u64,
    cost_usd: f64,
    failed: u64,
}

#[derive(Debug, Default, Serialize)]
struct FileProof {
    name: String,
    pages: usize,
    settled_by_rule: usize,
    looked: usize,
    transcribed: usize,
    described: usize,
    over_the_cap: usize,
    seconds: f64,
    steps: BTreeMap<Step, Tally>,
    quotes: Value,
    understood: bool,
    failures: Vec<String>,
}

fn tally(proof: &mut FileProof, observed: &[Observation]) {
    for observation in observed {
        let tally = proof.steps.entry(observation.step).or_default();
        tally.requests += 1;
        if let Some(call) = &observation.call {
            tally.input_tokens += call.input_tokens;
            tally.output_tokens += call.output_tokens;
            tally.cost_usd += call.cost_usd.unwrap_or(0.0);
        }
        if let Some(error) = &observation.error {
            tally.failed += 1;
            proof.failures.push(format!("{:?}: {error}", observation.step));
        }
    }
}

async fn prove_file(understander: &Understander, folder: &Path, out: &Path, name: &str) -> Fallible<FileProof> {
    let (pdf, read) = opened(folder, name)?;
    let started = Instant::now();
    let mut proof = FileProof { name: name.to_owned(), pages: read.len(), ..FileProof::default() };
    let pages = understander.pages(Pictures::Pdf(pdf), &read, Vec::new()).await;
    tally(&mut proof, &pages.observed);
    if let Some(stopped) = &pages.stopped {
        proof.failures.push(format!("stopped: {stopped}"));
    }
    let mut understanding = Understanding { pages: pages.pages, document: None, permit: None };
    let words = understanding.words(&read);
    let asked = understander.document(&format!("{name}.pdf"), &words, &[]).await;
    tally(&mut proof, &asked.observed);
    match asked.outcome {
        Ok(understood) => {
            proof.understood = true;
            proof.quotes = json!({ "answered": understood.answered, "dropped": understood.dropped });
            if understood.facts.is_a_notice() {
                let permit = understander.permit(&words).await;
                tally(&mut proof, &permit.observed);
                understanding.permit = permit.outcome.ok().flatten();
            }
            understanding.document = Some(understood);
        }
        Err(error) => proof.failures.push(format!("understand: {error}")),
    }
    proof.seconds = started.elapsed().as_secs_f64();
    let by = |holds: &dyn Fn(&PageRead) -> bool| understanding.pages.iter().filter(|page| holds(page)).count();
    proof.settled_by_rule = by(&|page| page.look.is_some_and(|look| look.settled_by == SettledBy::Rule));
    proof.looked = by(&|page| page.look.is_some_and(|look| look.settled_by == SettledBy::Model));
    proof.transcribed = by(&|page| page.transcript.is_some());
    proof.described = by(&|page| page.depiction.is_some());
    proof.over_the_cap = usize::try_from(understanding.coverage().render_cap)?;
    std::fs::write(out.join(format!("{name}.understanding.json")), serde_json::to_string_pretty(&understanding)?)?;
    std::fs::write(
        out.join(format!("{name}.sheets.json")),
        serde_json::to_string_pretty(&understanding.pages.iter().filter_map(PageRead::sheet_row).collect::<Vec<_>>())?,
    )?;
    std::fs::write(out.join(format!("{name}.observed.json")), serde_json::to_string(&pages.observed)?)?;
    Ok(proof)
}

fn table(proofs: &[FileProof]) -> String {
    let steps = [Step::Look, Step::Transcribe, Step::Describe, Step::Understand, Step::Permit];
    let mut out = String::from(
        "file\tpages\tby_rule\tlook\ttranscribe\tdescribe\tunderstand\tpermit\trequests\ttokens_in\ttokens_out\tcost_usd\tseconds\tfailed\tover_cap\n",
    );
    let mut total = FileProof { name: "TOTAL".to_owned(), ..FileProof::default() };
    for proof in proofs {
        total.pages += proof.pages;
        total.settled_by_rule += proof.settled_by_rule;
        total.over_the_cap += proof.over_the_cap;
        total.seconds += proof.seconds;
        for (step, tally) in &proof.steps {
            let sum = total.steps.entry(*step).or_default();
            sum.requests += tally.requests;
            sum.input_tokens += tally.input_tokens;
            sum.output_tokens += tally.output_tokens;
            sum.cost_usd += tally.cost_usd;
            sum.failed += tally.failed;
        }
    }
    for proof in proofs.iter().chain([&total]) {
        let of = |step: &Step| proof.steps.get(step).copied().unwrap_or_default();
        let all = |pick: &dyn Fn(&Tally) -> u64| proof.steps.values().map(pick).sum::<u64>();
        let counts = steps.iter().map(|step| of(step).requests.to_string()).collect::<Vec<_>>().join("\t");
        let cost: f64 = proof.steps.values().map(|tally| tally.cost_usd).sum();
        out.push_str(&format!(
            "{}\t{}\t{}\t{counts}\t{}\t{}\t{}\t{cost:.5}\t{:.1}\t{}\t{}\n",
            proof.name,
            proof.pages,
            proof.settled_by_rule,
            all(&|tally| tally.requests),
            all(&|tally| tally.input_tokens),
            all(&|tally| tally.output_tokens),
            proof.seconds,
            all(&|tally| tally.failed),
            proof.over_the_cap,
        ));
    }
    let per_step = steps.iter().map(|step| {
        let sum = total.steps.get(step).copied().unwrap_or_default();
        format!("{step:?}\t{} requests\t{} in\t{} out\t${:.5}", sum.requests, sum.input_tokens, sum.output_tokens, sum.cost_usd)
    });
    out.push_str(&per_step.collect::<Vec<_>>().join("\n"));
    out
}

fn look_scores(out: &Path, labels: &Path) -> Fallible<String> {
    let labelled: Value = serde_json::from_str(&std::fs::read_to_string(labels)?)?;
    let rows = labelled.get("rows").and_then(Value::as_object).ok_or("the label file has no rows")?;
    let (mut must, mut found, mut plain, mut alarms, mut by_rule, mut rule_missed) = (0, 0, 0, 0, 0, 0);
    let (mut kinds, mut kind_right, mut views, mut view_right, mut storeys, mut storey_right) = (0, 0, 0, 0, 0, 0);
    let mut wrong = Vec::new();
    for (key, row) in rows {
        let Some((name, page)) = key.rsplit_once('#') else { continue };
        let Ok(stored) = std::fs::read_to_string(out.join(format!("{name}.understanding.json"))) else { continue };
        let understanding: Understanding = serde_json::from_str(&stored)?;
        let Some(look) = understanding.pages.iter().find(|read| Some(read.page) == page.parse().ok()).and_then(|read| read.look) else {
            wrong.push(format!("{key}: no look"));
            continue;
        };
        let truth = row.get("truth").cloned().unwrap_or_default();
        let describes = look.reading == Reading::Describe;
        by_rule += usize::from(look.settled_by == SettledBy::Rule);
        match truth.get("look").and_then(Value::as_bool) {
            Some(true) => {
                must += 1;
                found += usize::from(describes);
                rule_missed += usize::from(look.settled_by == SettledBy::Rule);
                if !describes {
                    wrong.push(format!("{key}: needs looking, got {:.2} by {:?}", look.needs_looking, look.settled_by));
                }
            }
            Some(false) => {
                plain += 1;
                alarms += usize::from(describes);
                if describes {
                    wrong.push(format!("{key}: plain page sent to describe at {:.2}", look.needs_looking));
                }
            }
            None => {}
        }
        let accepted: Vec<PageKind> = serde_json::from_value(truth.get("kinds").cloned().unwrap_or_default()).unwrap_or_default();
        kinds += 1;
        if look.kind.is_some_and(|kind| accepted.contains(&kind)) {
            kind_right += 1;
        } else {
            wrong.push(format!("{key}: kind {:?} for {accepted:?} by {:?}", look.kind, look.settled_by));
        }
        if let Ok(view) = serde_json::from_value::<View>(truth.get("view").cloned().unwrap_or_default()) {
            views += 1;
            view_right += usize::from(look.view == Some(view));
            if look.view != Some(view) {
                wrong.push(format!("{key}: view {:?} for {view:?}", look.view));
            }
        }
        if let Ok(storey) = serde_json::from_value::<Storey>(truth.get("storey").cloned().unwrap_or_default()) {
            storeys += 1;
            storey_right += usize::from(look.storey == Some(storey));
            if look.storey != Some(storey) {
                wrong.push(format!("{key}: storey {:?} for {storey:?}", look.storey));
            }
        }
    }
    Ok(format!(
        "labelled pages {kinds}, settled by rule {by_rule} (of them needing a look: {rule_missed})\nneeds looking: found {found}/{must}, false alarms {alarms}/{plain}\nkind {kind_right}/{kinds}, view {view_right}/{views}, storey {storey_right}/{storeys}\n{}",
        wrong.join("\n")
    ))
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "asks the real provider and costs money; run tests/understand-proof.sh"]
async fn understand_proof_set() -> Fallible<()> {
    let understander = understander()?;
    let folder = PathBuf::from(setting("UNDERSTAND_PROOF_PDFS")?);
    let out = out_dir()?;
    let only: Option<Vec<String>> = std::env::var("UNDERSTAND_PROOF_ONLY").ok().map(|names| names.split(',').map(str::to_owned).collect());
    let mut names: Vec<String> = std::fs::read_dir(&folder)?.flatten().filter_map(|entry| entry.file_name().into_string().ok()).collect();
    names.retain(|name| only.as_ref().is_none_or(|only| only.contains(name)));
    names.sort();
    let mut proofs = Vec::new();
    for name in &names {
        let proof = prove_file(&understander, &folder, &out, name).await?;
        eprintln!(
            "{name}: {} requests in {:.1} s, failures {:?}",
            proof.steps.values().map(|tally| tally.requests).sum::<u64>(),
            proof.seconds,
            proof.failures
        );
        proofs.push(proof);
    }
    std::fs::write(out.join("files.json"), serde_json::to_string_pretty(&proofs)?)?;
    let numbers = table(&proofs);
    std::fs::write(out.join("numbers.tsv"), &numbers)?;
    println!("{numbers}");
    let scores = look_scores(&out, Path::new(&setting("UNDERSTAND_PROOF_LABELS")?))?;
    std::fs::write(out.join("look-scores.txt"), &scores)?;
    println!("{scores}");
    for proof in &proofs {
        println!("{}: understood {}, quotes {}", proof.name, proof.understood, proof.quotes);
    }
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "asks the real provider and costs money; run tests/understand-proof.sh"]
async fn understand_proof_transcription() -> Fallible<()> {
    let understander = understander()?;
    let folder = PathBuf::from(setting("UNDERSTAND_PROOF_PDFS")?);
    let (pdf, read) = opened(&folder, "scan-paderborn-b")?;
    let mut lines = Vec::new();
    for number in [2_u32, 9, 21] {
        let picture = pdf.render(number, transcribe::READ_LONG_SIDE)?.jpeg(transcribe::READ_JPEG_QUALITY)?;
        let asked = transcribe::transcribe(&understander.asker, &understander.models.transcription, picture).await;
        let call = asked.observed.last().and_then(|observation| observation.call.clone());
        let transcript = asked.outcome?.unwrap_or_default().to_lowercase();
        let own = read.iter().find(|page| page.number == number).map(Page::text).unwrap_or_default().to_lowercase();
        let words: Vec<&str> = own.split(|c: char| !c.is_alphanumeric()).filter(|word| word.chars().count() > 3).collect();
        let found = words.iter().filter(|word| transcript.contains(**word)).count();
        lines.push(format!(
            "page {number}: {found}/{} words of the scan's own text layer are in the transcript; {} in, {} out, ${:.5}, model {}",
            words.len(),
            call.as_ref().map_or(0, |call| call.input_tokens),
            call.as_ref().map_or(0, |call| call.output_tokens),
            call.as_ref().and_then(|call| call.cost_usd).unwrap_or(0.0),
            call.as_ref().map_or("", |call| call.model.as_str()),
        ));
    }
    let report = lines.join("\n");
    std::fs::write(out_dir()?.join("transcription.txt"), &report)?;
    println!("{report}");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "asks the real provider and costs money; run tests/understand-proof.sh"]
async fn understand_proof_relation() -> Fallible<()> {
    let understander = understander()?;
    let out = out_dir()?;
    let version = |name: &str, file_name: &str| -> Fallible<Version> {
        let understanding: Understanding = serde_json::from_str(&std::fs::read_to_string(out.join(format!("{name}.understanding.json")))?)?;
        let facts = understanding.document.as_ref().map(|understood| understood.facts.clone()).ok_or("the set must be proven first")?;
        Ok(Version {
            file_name: file_name.to_owned(),
            document_type: Some(facts.document_type),
            tags: facts.tags(),
            summary: facts.summary,
            title_block: None,
            sheets: understanding.pages.iter().map(|page| page.title_block.clone()).filter(|printed| !printed.is_empty()).collect(),
            start_of_text: String::new(),
        })
    };
    let new = version("plan-hort-trebbin", "Hort_Trebbin_Genehmigungsplanung_Index_B.pdf")?;
    let candidates = [
        version("plan-kita-muenster", "Kita_Muenster_Plaene.pdf")?,
        version("plan-hort-trebbin", "Hort_Trebbin_Genehmigungsplanung_Index_A.pdf")?,
        version("brandschutz-hsd", "Brandschutzkonzept.pdf")?,
    ];
    let same = understander.relation(&new, &candidates).await;
    let other = understander.relation(&version("lv-swm", "LV_Rohbau.pdf")?, &candidates).await;
    let report = format!(
        "same sheet set, index A to B: {:?}\nunrelated file: {:?}\ncalls: {:?}",
        same.outcome,
        other.outcome,
        same.observed.iter().chain(&other.observed).map(|observation| &observation.call).collect::<Vec<_>>()
    );
    std::fs::write(out.join("relation.txt"), &report)?;
    println!("{report}");
    Ok(())
}
