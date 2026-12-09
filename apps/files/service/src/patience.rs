use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Patience(f64);

impl Patience {
    pub const FULL: Self = Self(1.0);

    #[must_use]
    pub fn share(of_full: f64) -> Option<Self> {
        (of_full.is_finite() && of_full > 0.0 && of_full <= 1.0).then_some(Self(of_full))
    }

    #[must_use]
    pub fn waited(self, full: Duration) -> Duration {
        full.mul_f64(self.0)
    }

    #[must_use]
    pub fn seconds(self, full: f64) -> f64 {
        full * self.0
    }
}

impl Default for Patience {
    fn default() -> Self {
        Self::FULL
    }
}
