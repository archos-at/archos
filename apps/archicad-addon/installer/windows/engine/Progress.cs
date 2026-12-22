using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;

namespace PanelSetup
{
    /// <summary>How the work tells whoever started it how far it is, and whether it may wait for a person.</summary>
    internal abstract class Progress
    {
        public abstract void Report(double share);

        /// <summary>False when nobody is there to close Archicad.</summary>
        public abstract bool WaitUntilClosed(IReadOnlyList<Archicad> archicads);

        protected static bool AnyOpen(IEnumerable<Archicad> archicads)
        {
            Archicad? open = archicads.FirstOrDefault(one => one.IsOpen());
            if (open != null) Log.Write("Archicad is open: " + open.Folder);
            return open != null;
        }
    }

    internal sealed class NoProgress : Progress
    {
        public override void Report(double share)
        {
        }

        public override bool WaitUntilClosed(IReadOnlyList<Archicad> archicads) => !AnyOpen(archicads);
    }

    internal sealed class ProgressForWindow : Progress
    {
        private readonly Action<string> say;
        private readonly Func<bool> isWatched;
        private int last = -1;

        public ProgressForWindow(Action<string> say, Func<bool> isWatched)
        {
            this.say = say;
            this.isWatched = isWatched;
        }

        public override void Report(double share)
        {
            int percent = (int)(share * 100);
            if (percent == last) return;
            last = percent;
            say("progress " + percent);
        }

        public override bool WaitUntilClosed(IReadOnlyList<Archicad> archicads)
        {
            while (AnyOpen(archicads))
            {
                say("waiting");
                for (int waited = 0; waited < 1000; waited += 100)
                {
                    if (!isWatched()) throw new Stop(Outcome.Cancelled);
                    Thread.Sleep(100);
                }
            }
            say("working");
            return true;
        }
    }
}
