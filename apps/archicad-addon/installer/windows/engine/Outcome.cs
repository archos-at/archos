using System;

namespace PanelSetup
{
    internal enum Outcome
    {
        Done,
        UnsuitableTapir,
        ArchicadOpen,
        NoArchicad,
        BadAddress,
        AlreadyRunning,
        NoRights,
        FileLocked,
        DiskFull,
        Damaged,
        Failed,
        Cancelled,
    }

    internal sealed class Result
    {
        public Result(Outcome outcome, string detail = "")
        {
            Outcome = outcome;
            Detail = detail;
        }

        public Outcome Outcome { get; }

        /// <summary>For a full disk: the drive and the megabytes to free, as "C: 240"; for a failure: where it failed, as "IOException at Disk.MoveFolder".</summary>
        public string Detail { get; }

        public int ExitCode(bool removing)
        {
            switch (Outcome)
            {
                case Outcome.Done: return 0;
                case Outcome.ArchicadOpen when removing: return 1;
                case Outcome.ArchicadOpen:
                case Outcome.NoArchicad:
                case Outcome.BadAddress:
                case Outcome.AlreadyRunning: return 7;
                case Outcome.NoRights: return 5;
                case Outcome.FileLocked: return 6;
                case Outcome.DiskFull: return 9;
                case Outcome.UnsuitableTapir: return 20;
                default: return 4;
            }
        }
    }

    internal sealed class Stop : Exception
    {
        public Stop(Outcome outcome, string detail = "") : base(outcome + " " + detail)
        {
            Result = new Result(outcome, detail);
        }

        public Result Result { get; }
    }
}
