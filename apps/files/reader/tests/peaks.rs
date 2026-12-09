use hayro::hayro_interpret::InterpreterSettings;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{PixmapSettings, RenderCache, RenderSettings};
use reader::{Pdf, Raster};
use testing::bulk::{self, Failure, LOOK_LONG_SIDE, READ_LONG_SIDE};
use testing::pdf::{Sheet, document, jpeg};

#[global_allocator]
static HEAP: dhat::Alloc = dhat::Alloc;

const MIB: u64 = 1 << 20;
const A0: (f32, f32) = (2384.0, 3370.0);
const PICTURE: (u32, u32) = (9_900, 14_000);
const CONTENT_PAGES: usize = 40;
const CONTENT_SEGMENTS: usize = 60_000;

#[derive(Debug)]
struct Case {
    name: &'static str,
    before: Option<u64>,
    after: u64,
    estimate: u64,
    smaller: bool,
}

fn peak<T>(work: impl FnOnce() -> Result<T, Failure>) -> Result<u64, Failure> {
    let profiler = dhat::Profiler::builder().testing().trim_backtraces(Some(4)).build();
    let done = work();
    let peak = u64::try_from(dhat::HeapStats::get().max_bytes)?;
    drop(profiler);
    done.map(|_| peak)
}

fn drawn_today(bytes: &[u8]) -> Result<Vec<u8>, Failure> {
    let parsed = hayro::hayro_syntax::Pdf::new(bytes.to_vec()).map_err(|error| format!("{error:?}"))?;
    let page = parsed.pages().first().ok_or("the PDF has no page")?;
    let (width, height) = page.render_dimensions();
    let scale = READ_LONG_SIDE as f32 / width.max(height);
    let settings = PixmapSettings { x_scale: scale, y_scale: scale, bg_color: WHITE };
    let drawn = hayro::render(page, &RenderCache::new(), &InterpreterSettings::default(), &RenderSettings::default(), &settings);
    Ok(drawn.data_as_u8_slice().as_chunks::<4>().0.iter().flat_map(|[red, green, blue, _]| [*red, *green, *blue]).collect())
}

fn page_case(name: &'static str, sheet: Sheet, smaller: bool) -> Result<Case, Failure> {
    let bytes = document(&[sheet])?;
    let pdf = Pdf::open(bytes.clone())?;
    let footprint = pdf.footprint(1)?;
    let before = peak(|| drawn_today(&bytes))?;
    let after = peak(|| Ok(pdf.render_measured(1, &footprint, None, READ_LONG_SIDE)?))?;
    let looked = peak(|| Ok(pdf.render_measured(1, &footprint, None, READ_LONG_SIDE)?.fitted(LOOK_LONG_SIDE)))?;
    let estimate = footprint.drawing(READ_LONG_SIDE);
    let looking = estimate + Raster::fitting_bytes(READ_LONG_SIDE, LOOK_LONG_SIDE);
    eprintln!("{name}: drawn in {} bands; with its look {} MiB of {} MiB measured", footprint.bands(READ_LONG_SIDE), looked / MIB, looking / MIB);
    assert!(looked <= looking, "{name}: drawing and shrinking for a look held {looked} bytes, more than the {looking} measured");
    Ok(Case { name, before: Some(before), after, estimate, smaller })
}

fn picture_case() -> Result<Case, Failure> {
    let bytes = jpeg(PICTURE.0, PICTURE.1, true)?;
    let before = peak(|| Ok(Raster::decode(&bytes)?.fitted(READ_LONG_SIDE).jpeg(85)?))?;
    let after = peak(|| Ok(Raster::decode_fitted(&bytes, None, READ_LONG_SIDE)?.jpeg(85)?))?;
    let estimate = Raster::drawing_bytes(&bytes, None, READ_LONG_SIDE)?;
    Ok(Case { name: "a JPEG photo of an A0 sheet, 9,900 × 14,000 px", before: Some(before), after, estimate, smaller: true })
}

fn reading_case() -> Result<Case, Failure> {
    let sheets = vec![Sheet::lines(CONTENT_SEGMENTS, A0); CONTENT_PAGES];
    let pdf = Pdf::open(document(&sheets)?)?;
    let after = peak(|| Ok(pdf.pages().len()))?;
    Ok(Case { name: "the text of 40 sheets of 60,000 lines each", before: None, after, estimate: pdf.reading_bytes(), smaller: false })
}

#[test]
fn drawing_the_worst_pages_holds_no_more_than_was_measured_before_they_were_drawn() -> Result<(), Failure> {
    let cases = [
        page_case("an A0 colour scan, 9,900 × 14,000 px", bulk::colour_scan()?, false)?,
        page_case("an A0 1-bit scan, 9,933 × 14,043 px", bulk::bilevel_scan()?, false)?,
        page_case("an A0 CAD sheet of 300,000 line segments", bulk::cad_drawing(), true)?,
        picture_case()?,
        reading_case()?,
    ];
    eprintln!("| case | peak heap today | peak heap now | measured beforehand |");
    eprintln!("|---|---|---|---|");
    for case in &cases {
        let before = case.before.map_or_else(|| "same path".to_owned(), |before| format!("{} MiB", before / MIB));
        eprintln!("| {} | {before} | {} MiB | {} MiB |", case.name, case.after / MIB, case.estimate / MIB);
    }
    for case in &cases {
        assert!(case.after <= case.estimate, "{case:?}: drawing held more than its footprint");
        assert!(!case.smaller || case.before.is_some_and(|before| case.after < before), "{case:?}: drawing holds no less than it did");
    }
    Ok(())
}
