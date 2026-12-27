use crate::geometry::Rect;
use crate::{Block, Table, TextBlock};

type Span = fn(&Rect) -> (f32, f32);

const ACROSS: Span = |rect| (rect.x0, rect.x1);
const DOWN: Span = |rect| (rect.y0, rect.y1);

const MIN_COLUMN_GAP: f32 = 6.0;
const MIN_ROW_GAP: f32 = 1.0;
const MAX_DEPTH: u32 = 64;

pub(crate) fn arrange(text: Vec<TextBlock>, tables: Vec<Table>) -> Vec<Block> {
    let (upright, mut turned): (Vec<TextBlock>, Vec<TextBlock>) = text.into_iter().partition(|block| block.turn == 0);
    let mut flow: Vec<Block> = upright.into_iter().map(Block::Text).chain(tables.into_iter().map(Block::Table)).collect();
    let mut order = Vec::with_capacity(flow.len());
    cut(flow.iter().map(bounds_of).enumerate().collect(), 0, &mut order);
    let mut placed: Vec<Option<Block>> = flow.drain(..).map(Some).collect();
    let mut out: Vec<Block> = order.into_iter().filter_map(|index| placed.get_mut(index).and_then(Option::take)).collect();
    turned.sort_by(|a, b| a.turn.cmp(&b.turn).then(a.bounds.x0.total_cmp(&b.bounds.x0)).then(b.bounds.y1.total_cmp(&a.bounds.y1)));
    out.extend(turned.into_iter().map(Block::Text));
    out
}

fn bounds_of(block: &Block) -> Rect {
    match block {
        Block::Text(text) => text.bounds,
        Block::Table(table) => table.bounds,
    }
}

fn cut(mut members: Vec<(usize, Rect)>, depth: u32, out: &mut Vec<usize>) {
    let split = if members.len() <= 1 || depth >= MAX_DEPTH {
        None
    } else {
        match (widest_gap(&mut members, ACROSS, MIN_COLUMN_GAP), widest_gap(&mut members, DOWN, MIN_ROW_GAP)) {
            (Some((gap, at)), Some((other, _))) if gap > other => Some((ACROSS, at)),
            (_, Some((_, at))) => Some((DOWN, at)),
            (Some((_, at)), None) => Some((ACROSS, at)),
            (None, None) => None,
        }
    };
    let Some((span, at)) = split else {
        members.sort_by(|(_, a), (_, b)| a.y0.total_cmp(&b.y0).then(a.x0.total_cmp(&b.x0)));
        out.extend(members.into_iter().map(|(index, _)| index));
        return;
    };
    members.sort_by(|(_, a), (_, b)| span(a).0.total_cmp(&span(b).0));
    let rest = members.split_off(at);
    cut(members, depth + 1, out);
    cut(rest, depth + 1, out);
}

fn widest_gap(members: &mut [(usize, Rect)], span: Span, least: f32) -> Option<(f32, usize)> {
    members.sort_by(|(_, a), (_, b)| span(a).0.total_cmp(&span(b).0));
    let mut reach = f32::MIN;
    let mut best: Option<(f32, usize)> = None;
    for (index, (_, rect)) in members.iter().enumerate() {
        let (lo, hi) = span(rect);
        let gap = lo - reach;
        if index > 0 && gap >= least && best.is_none_or(|(widest, _)| gap > widest) {
            best = Some((gap, index));
        }
        reach = reach.max(hi);
    }
    best
}
