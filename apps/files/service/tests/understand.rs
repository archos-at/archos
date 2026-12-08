use axum::extract::State;
use axum::http::header::{AUTHORIZATION, RETRY_AFTER};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use reader::{Block, Ink, Line, Page, Rect, TextBlock};
use serde_json::{Value, json};
use service::domain::{DocumentId, FileId, Org};
use service::observe::{self, FileRead, MOST_EVENTS, Sink, Tracer};
use service::provider::{AskError, AtOnce, Endpoint, Provider, Routing, Secret, Step, Unusable};
use service::understanding::document::{DocumentType, FactKey, PageWords, TypeTag};
use service::understanding::look::{PageKind, Reading, SettledBy, Storey, View};
use service::understanding::model::Models;
use service::understanding::relate::{Basis, Version};
use service::understanding::title_block::TitleBlock;
use service::understanding::{Limits, Pictures, Understander, calls, describe, document, look, relate, transcribe};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use uuid::Uuid;

mod stand_in;
use stand_in::{COST_PER_CALL, COST_PER_DECISION, pdf_of};

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const STAND_IN_KEY: &str = "stand-in-key";

#[derive(Debug, Default)]
struct StandIn {
    requests: AtomicUsize,
    chats: AtomicUsize,
    decisions: AtomicUsize,
    bodies: Mutex<Vec<Value>>,
    traced: Mutex<Vec<Value>>,
    timeline: Mutex<Vec<(&'static str, Instant)>>,
}

impl StandIn {
    fn happened(&self, what: &'static str) {
        if let Ok(mut timeline) = self.timeline.lock() {
            timeline.push((what, Instant::now()));
        }
    }

    fn first(&self, what: &str) -> Option<Instant> {
        self.timeline.lock().ok()?.iter().find(|(happened, _)| *happened == what).map(|(_, at)| *at)
    }
}

fn chat(content: &str, finish: &str) -> (StatusCode, HeaderMap, Json<Value>) {
    (StatusCode::OK, HeaderMap::new(), Json(stand_in::chat(content, finish)))
}

fn refused(status: StatusCode, message: &str) -> (StatusCode, HeaderMap, Json<Value>) {
    let mut headers = HeaderMap::new();
    headers.insert(RETRY_AFTER, "0".parse().unwrap_or_else(|_| axum::http::HeaderValue::from_static("0")));
    (status, headers, Json(json!({ "error": { "code": status.as_u16(), "message": message } })))
}

async fn completions(State(stand_in): State<Arc<StandIn>>, headers: HeaderMap, Json(body): Json<Value>) -> (StatusCode, HeaderMap, Json<Value>) {
    let nth = stand_in.requests.fetch_add(1, Ordering::SeqCst);
    let chat_nth = stand_in.chats.fetch_add(1, Ordering::SeqCst);
    stand_in.happened("chat asked");
    if let Ok(mut bodies) = stand_in.bodies.lock() {
        bodies.push(body.clone());
    }
    if headers.get(AUTHORIZATION).and_then(|value| value.to_str().ok()) != Some(&format!("Bearer {STAND_IN_KEY}")) {
        return refused(StatusCode::UNAUTHORIZED, "no key");
    }
    let well = stand_in::content(&body);
    match body.get("model").and_then(Value::as_str).unwrap_or_default() {
        "busy" => refused(StatusCode::TOO_MANY_REQUESTS, "rate limited"),
        "busy-once" if nth == 0 => refused(StatusCode::SERVICE_UNAVAILABLE, "overloaded"),
        "busy-thrice" if chat_nth < 3 => refused(StatusCode::TOO_MANY_REQUESTS, "rate limited"),
        "unpaid" => refused(StatusCode::PAYMENT_REQUIRED, "insufficient credits"),
        "rejects" => refused(StatusCode::BAD_REQUEST, "this model does not accept the request"),
        "badly" => chat("Gern, hier ist meine Einschätzung: das Dokument ist ein Konzept.", "stop"),
        "cut-off" => chat(well.get(..20).unwrap_or_default(), "length"),
        "cut-off-once" if body.get("max_tokens").and_then(Value::as_u64) < Some(4000) => chat(well.get(..20).unwrap_or_default(), "length"),
        "filtered" => chat("", "content_filter"),
        _ => chat(&well, "stop"),
    }
}

async fn decisions(State(stand_in): State<Arc<StandIn>>, Json(body): Json<Value>) -> (StatusCode, HeaderMap, Json<Value>) {
    stand_in.requests.fetch_add(1, Ordering::SeqCst);
    let nth = stand_in.decisions.fetch_add(1, Ordering::SeqCst);
    if body.get("model").and_then(Value::as_str) == Some("slow-second") && nth == 1 {
        tokio::time::sleep(Duration::from_millis(800)).await;
        stand_in.happened("slow decision answered");
    }
    if body.pointer("/questions/title_block/type") == Some(&json!("box")) {
        return refused(StatusCode::BAD_REQUEST, "Liquid does not accept box questions");
    }
    let answers = match body.get("model").and_then(Value::as_str).unwrap_or_default() {
        "unpaid" => return refused(StatusCode::PAYMENT_REQUIRED, "insufficient credits"),
        "sees-text" => json!({
            "kind": { "type": "choice", "choice": "text", "probabilities": { "text": 0.97, "drawing": 0.03 } },
            "view": { "type": "choice", "choice": "none", "probabilities": { "none": 0.99 } },
            "storey": { "type": "choice", "choice": "none", "probabilities": { "none": 0.99 } },
            "look": { "type": "noul", "noul": 0.04 },
        }),
        _ => stand_in::sees_a_drawing(),
    };
    (StatusCode::OK, HeaderMap::new(), Json(stand_in::decision(&answers)))
}

async fn ingestion(State(stand_in): State<Arc<StandIn>>, Json(body): Json<Value>) -> StatusCode {
    if let Ok(mut traced) = stand_in.traced.lock() {
        traced.push(body);
    }
    StatusCode::MULTI_STATUS
}

async fn stand_in() -> Fallible<(String, Arc<StandIn>)> {
    let state = Arc::new(StandIn::default());
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let address = listener.local_addr()?;
    let routes = Router::new().route("/chat/completions", post(completions)).route("/decisions", post(decisions));
    let router = routes.route("/api/public/ingestion", post(ingestion)).with_state(Arc::clone(&state));
    tokio::spawn(async move { axum::serve(listener, router).await });
    Ok((format!("http://{address}"), state))
}

fn endpoint(base: &str, path: &str, model: &str) -> Endpoint {
    Endpoint {
        url: format!("{base}{path}"),
        model: model.to_owned(),
        key: Secret(STAND_IN_KEY.to_owned()),
        routing: Routing::ZeroRetention,
        own_key: false,
        preferred_providers: Vec::new(),
        timeout: Duration::from_secs(5),
    }
}

fn asker() -> Fallible<Provider> {
    let mut asker = Provider::new(AtOnce::default())?;
    asker.first_pause = Duration::from_millis(1);
    Ok(asker)
}

fn words() -> Vec<PageWords> {
    let first = "Brandschutzkonzept Neubau Hort\nBauherr: Stadt Trebbin\nDas Gebäude wird der Gebäudeklasse 3 zugeordnet.";
    vec![PageWords { number: 1, text: first.to_owned() }, PageWords { number: 2, text: "Erstellt am 03.07.2024 in Trebbin.".to_owned() }]
}

fn page(number: u32, text: &str, ink: Ink) -> Page {
    let bounds = Rect { x0: 40.0, y0: 40.0, x1: 500.0, y1: 52.0 };
    let lines = text.lines().map(|line| Line { text: line.to_owned(), bounds, size: 10.0, bold: false }).collect();
    Page { number, width: 595.0, height: 842.0, blocks: vec![Block::Text(TextBlock { bounds, turn: 0, lines })], ink }
}

#[tokio::test]
async fn understand_keeps_what_the_file_says_and_counts_what_it_dropped() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let asked = document::understand(&asker()?, &endpoint(&base, "/chat/completions", "well"), "konzept.pdf", &words(), &[]).await;
    let understood = asked.outcome?;
    assert_eq!((understood.facts.document_type, understood.facts.tag), (DocumentType::FireSafetyConcept, TypeTag::Gutachten));
    assert_eq!(understood.facts.facts.iter().map(|fact| fact.key).collect::<Vec<_>>(), vec![FactKey::BuildingClass]);
    assert_eq!((understood.dropped.facts, understood.dropped.parties, understood.dropped.dates), (1, 1, 0));
    assert_eq!(understood.facts.tags(), vec!["Gutachten".to_owned(), "Brandschutz".to_owned()]);
    let paid: Vec<_> = calls(&asked.observed).collect();
    assert_eq!(paid.len(), 1);
    assert_eq!(
        paid.first().map(|call| (call.step, call.model.as_str(), call.input_tokens, call.cached_tokens, call.output_tokens, call.cost_usd)),
        Some((Step::Understand, "stand-in/served", 900, 300, 120, Some(COST_PER_CALL)))
    );
    let sent = stand_in.bodies.lock().map(|bodies| bodies.first().cloned().unwrap_or_default()).unwrap_or_default();
    assert_eq!(sent.pointer("/response_format/json_schema/strict"), Some(&json!(true)));
    assert!(sent.pointer("/messages/1/content/0/text").and_then(Value::as_str).is_some_and(|digest| digest.contains("[Seite 2]\nErstellt am 03.07.2024")));
    Ok(())
}

#[tokio::test]
async fn understand_names_an_answer_it_cannot_use_and_still_reports_what_it_cost() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let asked = document::understand(&asker()?, &endpoint(&base, "/chat/completions", "badly"), "konzept.pdf", &words(), &[]).await;
    assert!(matches!(asked.outcome, Err(AskError::Unusable(Unusable::NotTheShape(_)))), "{:?}", asked.outcome);
    assert_eq!(calls(&asked.observed).filter_map(|call| call.cost_usd).sum::<f64>(), COST_PER_CALL);
    assert!(asked.observed.last().is_some_and(|observation| observation.error.is_some()));
    assert_eq!(stand_in.requests.load(Ordering::SeqCst), 1);
    let filtered = document::understand(&asker()?, &endpoint(&base, "/chat/completions", "filtered"), "konzept.pdf", &words(), &[]).await;
    assert_eq!(filtered.outcome.err(), Some(AskError::Unusable(Unusable::Filtered)));
    Ok(())
}

#[tokio::test]
async fn understand_asks_a_cut_off_answer_once_more_with_twice_the_room() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let asked = document::understand(&asker()?, &endpoint(&base, "/chat/completions", "cut-off-once"), "konzept.pdf", &words(), &[]).await;
    assert!(asked.outcome.is_ok(), "{:?}", asked.outcome);
    assert_eq!(calls(&asked.observed).count(), 2);
    let limits: Vec<Option<u64>> =
        stand_in.bodies.lock().map(|bodies| bodies.iter().map(|body| body.get("max_tokens").and_then(Value::as_u64)).collect()).unwrap_or_default();
    assert_eq!(limits, vec![Some(3000), Some(6000)]);
    let twice = document::understand(&asker()?, &endpoint(&base, "/chat/completions", "cut-off"), "konzept.pdf", &words(), &[]).await;
    assert_eq!(twice.outcome.err(), Some(AskError::Unusable(Unusable::CutOff)));
    assert_eq!(calls(&twice.observed).count(), 2);
    Ok(())
}

#[tokio::test]
async fn understand_tells_busy_from_unpaid_from_rejected_from_unreachable() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let ask = |model: &'static str| {
        let base = base.clone();
        async move {
            Ok::<_, Box<dyn std::error::Error>>(
                document::understand(&asker()?, &endpoint(&base, "/chat/completions", model), "konzept.pdf", &words(), &[]).await,
            )
        }
    };
    let busy = ask("busy").await?;
    assert!(matches!(busy.outcome, Err(AskError::Busy(_))), "{:?}", busy.outcome);
    assert_eq!(stand_in.requests.swap(0, Ordering::SeqCst), 3);
    assert!(ask("busy-once").await?.outcome.is_ok());
    assert_eq!(stand_in.requests.swap(0, Ordering::SeqCst), 2);
    let unpaid = ask("unpaid").await?;
    assert!(matches!(unpaid.outcome, Err(AskError::RefusedPayment(_))), "{:?}", unpaid.outcome);
    assert_eq!(stand_in.requests.swap(0, Ordering::SeqCst), 1);
    let rejected = ask("rejects").await?;
    assert!(matches!(rejected.outcome, Err(AskError::Rejected { status: 400, .. })), "{:?}", rejected.outcome);
    assert_eq!(stand_in.requests.swap(0, Ordering::SeqCst), 1);
    assert!(busy.outcome.is_err_and(|error| error.worth_asking_again_later()) && unpaid.outcome.is_err_and(|error| error.worth_asking_again_later()));
    assert!(rejected.outcome.is_err_and(|error| !error.worth_asking_again_later()));
    let nowhere = document::understand(&asker()?, &endpoint("http://127.0.0.1:9", "/chat/completions", "well"), "konzept.pdf", &words(), &[]).await;
    assert!(matches!(nowhere.outcome, Err(AskError::Unreachable(_))), "{:?}", nowhere.outcome);
    assert_eq!(nowhere.observed.len(), 1);
    Ok(())
}

#[tokio::test]
async fn understand_look_reads_kind_view_and_storey_and_asks_no_box() -> Fallible<()> {
    let (base, _) = stand_in().await?;
    let sheet = page(1, "Grundriss\n1. Obergeschoss", Ink { glyphs: 24, segments: 30_000, ..Ink::default() });
    let asked = look::look(&asker()?, &endpoint(&base, "/decisions", "sees-a-plan"), &sheet, &sheet.text(), vec![1, 2, 3]).await;
    let seen = asked.outcome?;
    assert_eq!(
        (seen.kind, seen.view, seen.storey, seen.reading, seen.settled_by),
        (Some(PageKind::Drawing), Some(View::FloorPlan), Some(Storey::Upper1), Reading::Describe, SettledBy::Model)
    );
    assert_eq!(calls(&asked.observed).map(|call| (call.input_tokens, call.cost_usd)).collect::<Vec<_>>(), vec![(1649, Some(COST_PER_DECISION))]);
    assert!(asked.observed.first().is_some_and(|observation| observation.input.contains("[image, 3 bytes, sha256:") && !observation.input.contains("base64")));
    let scan = page(2, "", Ink { pictures: 1, ..Ink::default() });
    let scanned = look::look(&asker()?, &endpoint(&base, "/decisions", "sees-text"), &scan, "", vec![1]).await.outcome?;
    assert_eq!((scanned.kind, scanned.reading), (Some(PageKind::Text), Reading::Transcribe));
    let layered = page(3, &"Die Baubeschreibung nennt alle Bauteile des Hauses. ".repeat(8), Ink { glyphs: 400, pictures: 1, ..Ink::default() });
    let kept = look::look(&asker()?, &endpoint(&base, "/decisions", "sees-text"), &layered, &layered.text(), vec![1]).await.outcome?;
    assert_eq!(kept.reading, Reading::None);
    Ok(())
}

#[tokio::test]
async fn understand_transcribes_describes_and_reads_a_notice() -> Fallible<()> {
    let (base, _) = stand_in().await?;
    let (asker, chat) = (asker()?, endpoint(&base, "/chat/completions", "well"));
    let transcript = transcribe::transcribe(&asker, &chat, vec![9; 10]).await.outcome?;
    assert_eq!(transcript.as_deref(), Some("# Baubeschreibung\n\nDas Gebäude hat drei Geschosse."));
    let sheet = page(1, &"Mensa 86,4 m² Gruppenraum Flur Küche Lager Technik WC Garderobe ".repeat(5), Ink { glyphs: 300, segments: 30_000, ..Ink::default() });
    let seen = describe::describe(&asker, &chat, &sheet, true, vec![9; 10]).await.outcome?;
    assert!(seen.regions.first().is_some_and(|region| region.annotations.iter().all(|line| line.contains("Mensa")) && !region.annotations.is_empty()));
    let record = document::permit(&asker, &chat, &words()).await.outcome?.ok_or("no record")?;
    assert_eq!((record.authority.as_deref(), record.issued_on, record.requirements.len()), (Some("Bauamt"), None, 1));
    Ok(())
}

#[tokio::test]
async fn understand_relates_by_title_block_before_it_asks() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let (asker, chat) = (asker()?, endpoint(&base, "/chat/completions", "well"));
    let version = |file_name: &str, number: Option<&str>, index: Option<&str>| Version {
        file_name: file_name.to_owned(),
        document_type: Some(DocumentType::SitePlan),
        tags: Vec::new(),
        summary: "Lageplan des Grundstücks.".to_owned(),
        title_block: Some(TitleBlock { document_number: number.map(str::to_owned), revision: index.map(str::to_owned), ..TitleBlock::default() }),
        sheets: Vec::new(),
        start_of_text: String::new(),
    };
    let older = relate::relate(&asker, &chat, &version("neu.pdf", Some("L-01"), Some("A")), &[version("Lageplan_alt.pdf", Some("L-01"), Some("B"))]).await;
    assert_eq!((older.outcome, stand_in.requests.load(Ordering::SeqCst)), (Ok(None), 0));
    let newer = relate::relate(&asker, &chat, &version("neu.pdf", Some("L-01"), Some("C")), &[version("Lageplan_alt.pdf", Some("L-01"), Some("B"))])
        .await
        .outcome?
        .ok_or("no relation")?;
    assert_eq!((newer.basis, newer.confidence, newer.change_summary().as_str()), (Basis::TitleBlock, 1.0, "- Stellplätze von 12 auf 14 erhöht"));
    let judged = relate::relate(&asker, &chat, &version("neu.pdf", None, None), &[version("Lageplan_alt.pdf", None, None), version("Schnitt.pdf", None, None)])
        .await
        .outcome?;
    assert_eq!(judged.map(|relation| (relation.of, relation.basis)), Some(("Lageplan_alt.pdf".to_owned(), Basis::Judged)));
    assert_eq!(stand_in.requests.load(Ordering::SeqCst), 2);
    Ok(())
}

fn two_plans() -> Fallible<(Arc<reader::Pdf>, Vec<Page>)> {
    let pdf = Arc::new(reader::Pdf::open(pdf_of(&[("Grundriss EG", 2000), ("Grundriss OG", 2000)]))?);
    let read: Vec<Page> = pdf.pages().into_iter().flatten().collect();
    Ok((pdf, read))
}

fn reading_plans(base: &str, decides: &str, sees: &str, at_once: usize) -> Fallible<Understander> {
    let mut models = Models::openrouter(STAND_IN_KEY);
    models.decision = endpoint(base, "/decisions", decides);
    models.vision = endpoint(base, "/chat/completions", sees);
    models.transcription = models.vision.clone();
    let limits = Limits { at_once, slow_down: Duration::from_millis(1), ..Limits::default() };
    Ok(Understander { asker: asker()?, models, limits })
}

#[tokio::test]
async fn understand_describes_a_page_as_soon_as_its_own_look_returns_and_draws_it_once() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let (pdf, read) = two_plans()?;
    let told = Mutex::new(Vec::new());
    let tell = |page: &service::understanding::PageRead| told.lock().iter_mut().for_each(|told| told.push((page.page, page.depiction.is_some())));
    let understander = reading_plans(&base, "slow-second", "well", 2)?;
    let read = understander.pages_told(Pictures::Pdf(pdf), &read, Vec::new(), &tell).await;
    assert_eq!(read.stopped, None);
    assert!(read.pages.iter().all(|page| page.depiction.is_some()), "{:?}", read.pages);
    let (described, slow_look) = (stand_in.first("chat asked"), stand_in.first("slow decision answered"));
    assert!(described.zip(slow_look).is_some_and(|(described, slow_look)| described < slow_look), "one page waits for no other page's look");
    assert_eq!(read.drawn, 2, "a page that is looked at and then described is drawn once");
    let told = told.into_inner().unwrap_or_default();
    assert_eq!(told.iter().filter(|(_, described)| *described).count(), 2, "every described page is told as it is read: {told:?}");
    Ok(())
}

#[tokio::test]
async fn understand_slows_a_file_down_when_the_provider_is_busy_and_still_reads_every_page() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let (pdf, read) = two_plans()?;
    let understander = reading_plans(&base, "sees-a-plan", "busy-thrice", 1)?;
    let read = understander.pages(Pictures::Pdf(pdf), &read, Vec::new()).await;
    assert_eq!(read.stopped, None, "a busy answer for one page stops no page");
    assert!(read.pages.iter().all(|page| page.depiction.is_some()), "{:?}", read.pages);
    assert_eq!(stand_in.chats.load(Ordering::SeqCst), 5, "three busy answers, then each page once");
    Ok(())
}

#[tokio::test]
async fn understand_stops_a_file_when_the_provider_wants_payment_and_keeps_what_the_rule_settled() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let bytes = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/understand-two-pages.pdf"))?;
    let pdf = Arc::new(reader::Pdf::open(bytes)?);
    let read: Vec<Page> = pdf.pages().into_iter().flatten().collect();
    assert_eq!(read.len(), 2);
    let mut models = Models::openrouter(STAND_IN_KEY);
    models.decision = endpoint(&base, "/decisions", "unpaid");
    models.vision = endpoint(&base, "/chat/completions", "well");
    models.transcription = models.vision.clone();
    let mut understander = Understander { asker: asker()?, models, limits: Limits { at_once: 1, ..Limits::default() } };
    let (answered, mut heard) = tokio::sync::mpsc::unbounded_channel();
    let unpaid = understander.pages_told(Pictures::Pdf(Arc::clone(&pdf)), &read, Vec::new(), &|page| drop(answered.send(page.clone()))).await;
    assert!(matches!(unpaid.stopped, Some(AskError::RefusedPayment(_))), "{:?}", unpaid.stopped);
    assert_eq!(unpaid.pages.iter().map(|page| page.look.map(|look| look.settled_by)).collect::<Vec<_>>(), vec![Some(SettledBy::Rule), None]);
    assert_eq!(stand_in.requests.swap(0, Ordering::SeqCst), 1);
    understander.models.decision.model = "sees-a-plan".to_owned();
    assert!(heard.try_recv().is_err(), "a page nobody answered is not kept");
    let resumed = understander.pages_told(Pictures::Pdf(pdf), &read, unpaid.pages, &|page| drop(answered.send(page.clone()))).await;
    let kept: Vec<(u32, bool, bool)> =
        std::iter::from_fn(|| heard.try_recv().ok()).map(|page| (page.page, page.look.is_some(), page.depiction.is_some())).collect();
    assert_eq!(kept, vec![(2, true, false), (2, true, true)], "each answer is handed on as it comes, to be kept before the next");
    assert_eq!(resumed.stopped, None);
    assert_eq!(resumed.pages.iter().map(|page| page.look.map(|look| look.reading)).collect::<Vec<_>>(), vec![Some(Reading::None), Some(Reading::Describe)]);
    assert!(resumed.pages.get(1).is_some_and(|page| page.depiction.is_some()));
    assert_eq!(stand_in.requests.load(Ordering::SeqCst), 2);
    Ok(())
}

#[tokio::test]
async fn understand_routes_a_page_by_rule_where_no_decision_model_is_there() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let bytes = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/understand-two-pages.pdf"))?;
    let pdf = Arc::new(reader::Pdf::open(bytes)?);
    let scan = page(1, "", Ink { pictures: 1, picture_cover: 1.0, ..Ink::default() });
    let sheet = page(2, "Grundriss", Ink { glyphs: 9, segments: 30_000, ..Ink::default() });
    let mut models = Models::openrouter(STAND_IN_KEY);
    models.decides = false;
    models.decision = endpoint(&base, "/decisions", "sees-text");
    models.vision = endpoint(&base, "/chat/completions", "well");
    models.transcription = models.vision.clone();
    let understander = Understander { asker: asker()?, models, limits: Limits::default() };
    let (answered, _heard) = tokio::sync::mpsc::unbounded_channel();
    let read = understander.pages_told(Pictures::Pdf(pdf), &[scan, sheet], Vec::new(), &|page| drop(answered.send(page.clone()))).await;
    assert_eq!(read.stopped, None);
    assert_eq!(
        read.pages.iter().map(|page| page.look.map(|look| (look.settled_by, look.reading))).collect::<Vec<_>>(),
        vec![Some((SettledBy::Rule, Reading::Transcribe)), Some((SettledBy::Rule, Reading::Describe))]
    );
    assert_eq!(read.pages.first().and_then(|page| page.transcript.as_deref()), Some("# Baubeschreibung\n\nDas Gebäude hat drei Geschosse."));
    assert!(read.pages.get(1).is_some_and(|page| page.depiction.is_some() && page.transcript.is_none()));
    assert_eq!(stand_in.requests.load(Ordering::SeqCst), 2, "the page is transcribed, the sheet described, and no decision is asked");
    Ok(())
}

#[test]
fn understand_reads_a_transcript_as_a_page_with_headings_and_tables() -> Fallible<()> {
    let transcript = "# Bescheid\n\nDie Baugenehmigung wird erteilt.\n## Auflagen\n| Nr | Auflage |\n|---|---|\n| 1 | Rauchmelder |\n";
    let read = transcribe::as_page(&page(4, "", Ink::default()), transcript);
    assert_eq!(read.number, 4);
    let shown: Vec<String> = read
        .blocks
        .iter()
        .map(|block| match block {
            Block::Text(text) => text.lines.iter().map(|line| format!("{}:{}:{}", line.text, line.size, line.bold)).collect::<Vec<_>>().join("|"),
            Block::Table(table) => format!("{:?}", table.rows),
        })
        .collect();
    assert_eq!(
        shown,
        [
            "Bescheid:16:true",
            "Die Baugenehmigung wird erteilt.:10:false|Auflagen:14:true",
            r#"[[Some("Nr"), Some("Auflage")], [Some("1"), Some("Rauchmelder")]]"#
        ]
    );
    assert!(read.text().contains("Die Baugenehmigung wird erteilt."));
    Ok(())
}

fn sink(host: &str) -> Sink {
    Sink {
        host: host.to_owned(),
        public_key: "pk".to_owned(),
        secret_key: Secret("sk".to_owned()),
        environment: Some("production".to_owned()),
        release: Some("abc123".to_owned()),
        tags: vec!["deployment:dev".to_owned()],
    }
}

async fn traced_reads(base: &str, stand_in: &StandIn, words_stay_out: bool, calls: usize) -> Fallible<(Vec<Vec<Value>>, String)> {
    let (tracer, sending) = Tracer::start(sink(base))?;
    let trace = tracer.open(FileRead { org: Org::parse("org_traced")?, document: DocumentId(Uuid::nil()), file: FileId(Uuid::nil()), words_stay_out });
    let (asker, reads) = (asker()?, endpoint(base, "/chat/completions", "stand-in/reads"));
    let mut words = String::new();
    for _ in 0..calls {
        let transcript = observe::traced(Some(trace.clone()), transcribe::transcribe(&asker, &reads, vec![9; 10])).await;
        words = transcript.outcome?.ok_or("a transcript")?;
    }
    trace.close("searchable");
    drop((trace, tracer));
    sending.await?;
    let posts = std::mem::take(&mut *stand_in.traced.lock().map_err(|_| "the stand-in broke")?);
    let chunks = posts.iter().map(|post| post.get("batch").and_then(Value::as_array).cloned().ok_or("a batch")).collect::<Result<_, _>>()?;
    Ok((chunks, words))
}

#[tokio::test]
async fn understand_traces_every_model_call_and_no_word_of_a_licensed_file() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let (chunks, words) = traced_reads(&base, &stand_in, false, 1).await?;
    let events: Vec<&Value> = chunks.iter().flatten().collect();
    let kinds: Vec<&str> = events.iter().filter_map(|event| event.get("type").and_then(Value::as_str)).collect();
    assert_eq!(kinds, ["trace-create", "score-create", "generation-create", "trace-create"]);
    let body = |nth: usize| events.get(nth).and_then(|event| event.get("body")).ok_or("an event");
    let (opened, placed, call, closed) = (body(0)?, body(1)?, body(2)?, body(3)?);
    assert_eq!(placed.get("traceId"), opened.get("id"));
    assert_eq!(
        (placed.get("name"), placed.get("value"), placed.get("dataType")),
        (Some(&json!("processing-location-compliant")), Some(&json!(0)), Some(&json!("BOOLEAN")))
    );
    assert_eq!(placed.pointer("/metadata/item"), Some(&json!("unknown:unknown")));
    assert_eq!(opened.get("name"), Some(&json!("file-read")));
    assert_eq!(opened.get("environment"), Some(&json!("production")));
    assert_eq!(opened.get("release"), Some(&json!("abc123")));
    assert_eq!(opened.pointer("/metadata/organization_id"), Some(&json!("org_traced")));
    assert_eq!((closed.get("id"), closed.get("timestamp")), (opened.get("id"), opened.get("timestamp")));
    assert_eq!(closed.pointer("/metadata/model_calls"), Some(&json!(1)));
    assert_eq!(closed.pointer("/metadata/outcome"), Some(&json!("searchable")));
    assert_eq!(call.get("traceId"), opened.get("id"));
    assert_eq!(call.get("name"), Some(&json!("file.transcribe")));
    assert_eq!(call.get("level"), Some(&json!("DEFAULT")));
    assert!(call.pointer("/usageDetails/total").and_then(Value::as_u64).is_some_and(|tokens| tokens > 0));
    assert!(call.pointer("/metadata/provider_generation_id").is_some_and(|id| !id.is_null()));
    assert_eq!(call.pointer("/metadata/organization_id"), Some(&json!("org_traced")));
    assert_eq!(call.pointer("/metadata/processing_location"), Some(&json!("unknown")));
    assert_eq!(call.pointer("/metadata/processing_location_compliant"), Some(&json!(false)));
    assert_eq!(call.get("output"), Some(&json!(words)));
    let (licensed, words) = traced_reads(&base, &stand_in, true, 1).await?;
    assert!(!json!(licensed).to_string().contains(&words));
    Ok(())
}

#[tokio::test]
async fn understand_sends_the_trace_of_a_long_read_in_parts() -> Fallible<()> {
    let (base, stand_in) = stand_in().await?;
    let calls = MOST_EVENTS + 10;
    let (chunks, _) = traced_reads(&base, &stand_in, true, calls).await?;
    assert!(chunks.len() > 1, "a read of {calls} calls is sent in more than one part");
    assert!(chunks.iter().all(|chunk| chunk.len() <= MOST_EVENTS));
    assert_eq!(chunks.iter().map(Vec::len).sum::<usize>(), calls + 3, "the trace, each call, one score for the one endpoint, and the outcome");
    Ok(())
}
