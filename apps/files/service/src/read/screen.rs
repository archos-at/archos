use crate::api::wire;
use screening::{Detector, Found, Reason, Verdict};

pub use screening::{Checked, PageText, Rules, Unusable, releases, verdict};

impl screening::Policy for wire::Policy {
    fn content_terms(&self) -> &[String] {
        &self.content_terms
    }

    fn detectors(&self) -> Vec<Detector> {
        self.detectors.iter().copied().map(Detector::from).collect()
    }
}

impl From<wire::Detector> for Detector {
    fn from(detector: wire::Detector) -> Self {
        match detector {
            wire::Detector::Iban => Self::Iban,
            wire::Detector::AtSvnr => Self::AtSvnr,
            wire::Detector::CreditCard => Self::CreditCard,
            wire::Detector::DeSvnr => Self::DeSvnr,
            wire::Detector::DeTaxId => Self::DeTaxId,
        }
    }
}

impl From<Found> for wire::Found {
    fn from(found: Found) -> Self {
        match found {
            Found::Term => Self::Term,
            Found::Iban => Self::Iban,
            Found::AtSvnr => Self::AtSvnr,
            Found::CreditCard => Self::CreditCard,
            Found::DeSvnr => Self::DeSvnr,
            Found::DeTaxId => Self::DeTaxId,
        }
    }
}

impl From<Checked> for wire::Checked {
    fn from(checked: Checked) -> Self {
        match checked {
            Checked::Full => Self::Full,
            Checked::Partial => Self::Partial,
        }
    }
}

impl From<Reason> for wire::Reason {
    fn from(reason: Reason) -> Self {
        let Reason { kind, term, count, pages, pages_truncated, sample } = reason;
        Self { kind: kind.into(), term, count, pages, pages_truncated, sample }
    }
}

impl From<Verdict> for wire::Verdict {
    fn from(verdict: Verdict) -> Self {
        let Verdict { sha256, reasons, checked, omitted, after_transcription } = verdict;
        Self { sha256, reasons: reasons.into_iter().map(wire::Reason::from).collect(), checked: checked.into(), omitted, after_transcription }
    }
}
