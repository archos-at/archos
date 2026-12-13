use crate::cgroup::Cgroup;
use std::fs;

const RESERVED_SHARE: u64 = 4;
const HIGH_WATER_EIGHTHS: u64 = 7;
const LEAST_WORK: u64 = 256 << 20;
const UNKNOWN_LIMIT: u64 = 2 << 30;
const KIB: u64 = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Budget {
    pub limit: u64,
    pub files: u64,
    pub work: u64,
    pub high_water: u64,
}

impl Budget {
    pub fn within(limit: u64, files: u64) -> Self {
        let reserved = limit / RESERVED_SHARE;
        let work = limit.saturating_sub(files).saturating_sub(reserved).max(LEAST_WORK);
        Self { limit, files, work, high_water: limit / 8 * HIGH_WATER_EIGHTHS }
    }

    pub fn of(cgroup: &Cgroup, files: u64) -> Self {
        Self::within(cgroup.limit().or_else(installed).unwrap_or(UNKNOWN_LIMIT), files)
    }
}

fn installed() -> Option<u64> {
    let meminfo = fs::read_to_string("/proc/meminfo").ok()?;
    let total = meminfo.lines().find_map(|line| line.strip_prefix("MemTotal:"))?;
    total.trim().trim_end_matches("kB").trim().parse::<u64>().ok().map(|kib| kib * KIB)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIB: u64 = 1 << 20;

    #[test]
    fn a_pod_of_two_gibibytes_gives_work_what_files_and_the_reserve_leave() {
        let budget = Budget::within(2048 * MIB, 512 * MIB);
        assert_eq!(budget, Budget { limit: 2048 * MIB, files: 512 * MIB, work: 1024 * MIB, high_water: 1792 * MIB });
    }

    #[test]
    fn work_keeps_a_least_room_however_small_the_pod() {
        assert_eq!(Budget::within(512 * MIB, 512 * MIB).work, LEAST_WORK);
    }

    #[test]
    fn a_process_outside_any_limit_is_budgeted_by_the_memory_installed() {
        let budget = Budget::of(&Cgroup::at("/nowhere"), 0);
        assert!(budget.limit >= LEAST_WORK, "{budget:?}");
        assert!(budget.work <= budget.limit, "{budget:?}");
    }
}
