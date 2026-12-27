using System.Collections.Generic;
using System.Linq;

namespace PanelSetup
{
    internal enum Track
    {
        None,
        Running,
        Measured,
    }

    /// <summary>One moment of the window: a title, a sentence and at most one button.</summary>
    internal sealed class Screen
    {
        private Screen(string title, string body, string button = "", Track track = Track.None, double light = 0.45, string note = "")
        {
            Title = title;
            Body = body;
            Button = button;
            Track = track;
            Light = light;
            Note = note;
        }

        public string Title { get; }
        public string Body { get; }
        public string Button { get; }

        /// <summary>The small print under the sentence: what goes where, and where it is removed again.</summary>
        public string Note { get; }
        public Track Track { get; }

        /// <summary>How much of the day has come up in the picture, from 0 to 1. It rises with the work.</summary>
        public double Light { get; }

        public static Screen Looking(Texts texts) => new Screen(texts.Looking, "", track: Track.Running);

        public static Screen Ready(Texts texts, IReadOnlyList<Archicad> archicads, bool oldTapir, bool bringsTapir) =>
            new Screen(string.Format(texts.Found, Name(texts, archicads)), oldTapir ? texts.FoundOldTapir : Facts.OnlyInDemoMode ? NamingStartMenuEntry(texts.FoundDemoBody, archicads[0].Version) : texts.FoundBody, texts.Install,
                note: WhatGoesWhere(texts, archicads, bringsTapir && !oldTapir));

        public static Screen Update(Texts texts, IReadOnlyList<Archicad> archicads, bool oldTapir) =>
            new Screen(string.Format(texts.Found, Name(texts, archicads)), oldTapir ? texts.FoundOldTapir : texts.UpdateBody, texts.Update);

        public static Screen Interrupted(Texts texts) => new Screen(texts.Interrupted, texts.InterruptedBody, texts.Continue);
        public static Screen Repair(Texts texts) => new Screen(texts.RepairTitle, texts.RepairBody, texts.Repair);
        public static Screen InstalledDemo(Texts texts, int archicad) => new Screen(texts.RepairTitle, NamingStartMenuEntry(texts.InstalledDemoBody, archicad), OpenButton(texts, archicad), light: 1);
        public static Screen Newer(Texts texts, int archicad) => new Screen(texts.NewerTitle, texts.NewerBody, OpenButton(texts, archicad), light: 1);
        public static Screen Asking(Texts texts) => new Screen(texts.AskingTitle, texts.AskingBody, track: Track.Running);
        public static Screen Working(Texts texts, bool removing, double share) =>
            new Screen(removing ? texts.Removing : texts.Working, removing ? texts.RemovingBody : texts.WorkingBody, "", Track.Measured, removing ? 0.45 * (1 - share) : 0.45 + 0.55 * share);

        public static Screen Open(Texts texts, bool removing, bool canShow) =>
            new Screen(texts.Open, removing ? texts.RemoveOpenBody : texts.OpenBody, canShow ? texts.ShowArchicad : "", Track.Running);

        public static Screen None(Texts texts) => new Screen(texts.None, texts.NoneBody, texts.LookAgain, light: 0.25);
        public static Screen TooOld(Texts texts, int version) =>
            new Screen(string.Format(texts.TooOld, "Archicad " + version), string.Format(texts.TooOldBody, "", Facts.FirstArchicad), texts.Close, light: 0.25);

        public static Screen TooNew(Texts texts, int version) => new Screen(string.Format(texts.TooNew, "Archicad " + version), texts.TooNewBody, texts.OpenWorkspace);

        public static Screen Done(Texts texts, int archicad) =>
            new Screen(texts.Done, Facts.OnlyInDemoMode ? NamingStartMenuEntry(texts.DoneDemoBody, archicad) : texts.DoneBody, OpenButton(texts, archicad), light: 1);
        public static Screen Starting(Texts texts, int archicad) => new Screen(string.Format(texts.Starting, "Archicad " + archicad), texts.StartingBody, track: Track.Running, light: 1);
        public static Screen AskRemove(Texts texts) => new Screen(texts.AskRemove, texts.AskRemoveBody, texts.Remove);
        public static Screen Removed(Texts texts) => new Screen(texts.Removed, texts.RemovedBody, texts.Close, light: 0.25);

        /// <summary>What the person sees when the work ended without success.</summary>
        public static Screen Trouble(Texts texts, Result result)
        {
            const double dim = 0.25;
            switch (result.Outcome)
            {
                case Outcome.UnsuitableTapir: return new Screen(texts.NewTapir, texts.NewTapirBody, texts.OpenWorkspace);
                case Outcome.NoArchicad: return None(texts);
                case Outcome.NoRights: return new Screen(texts.NoRights, texts.NoRightsBody, texts.Again, light: dim);
                case Outcome.FileLocked: return new Screen(texts.Locked, texts.LockedBody, texts.Again, light: dim);
                case Outcome.DiskFull:
                    string[] parts = (result.Detail + " ").Split(' ');
                    return parts[1].Length > 0
                        ? new Screen(texts.Full, string.Format(texts.FullBody, parts[0], parts[1]), texts.Again, light: dim)
                        : new Screen(texts.Full, texts.FailedBody, texts.Again, light: dim);
                case Outcome.Damaged: return new Screen(texts.Damaged, texts.DamagedBody, texts.OpenWorkspace, light: dim);
                case Outcome.AlreadyRunning: return new Screen(texts.Busy, texts.BusyBody, texts.Again, light: dim);
                case Outcome.BadAddress: return new Screen(texts.BadAddress, texts.BadAddressBody, texts.Close, light: dim);
                default: return new Screen(texts.Failed, texts.FailedBody, texts.Again, light: dim);
            }
        }

        private static string WhatGoesWhere(Texts texts, IReadOnlyList<Archicad> archicads, bool withTapir) =>
            string.Format(withTapir ? texts.BringsWithTapir : texts.Brings, Name(texts, archicads)) + " " + (withTapir ? texts.WhereToRemoveWithTapir : texts.WhereToRemove) +
            (ItPolicy.Read().Updates == Updates.Automatic ? " " + texts.UpdatesByThemselves : "");

        /// <summary>A sentence about the entry that opens this Archicad in its demo mode, with the name the start menu shows for it.</summary>
        private static string NamingStartMenuEntry(string sentence, int archicad) => string.Format(sentence, DemoShortcut.Name(archicad));

        private static string OpenButton(Texts texts, int archicad) => string.Format(Facts.OnlyInDemoMode ? texts.OpenArchicadDemo : texts.OpenArchicad, "Archicad " + archicad);

        private static string Name(Texts texts, IReadOnlyList<Archicad> archicads)
        {
            string[] versions = archicads.Select(one => one.Version).Distinct().OrderBy(one => one).Select(one => one.ToString()).ToArray();
            string last = versions[versions.Length - 1];
            return "Archicad " + (versions.Length == 1 ? last : string.Join(", ", versions.Take(versions.Length - 1)) + " " + texts.And + " " + last);
        }
    }
}
