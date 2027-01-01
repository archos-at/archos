using System;
using System.Collections.Generic;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace PanelSetup
{
    /// <summary>Draws every moment of the window to a file: Pictures FOLDER.</summary>
    internal static class Pictures
    {
        private const int Scale = 2;

        [STAThread]
        public static int Main(string[] arguments)
        {
            var application = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            var misfits = new List<string>();
            foreach (bool dark in new[] { false, true })
                foreach (bool german in new[] { true, false })
                {
                    string folder = Path.Combine(arguments[0], german ? "de" : "en", dark ? "dark" : "light");
                    Directory.CreateDirectory(folder);
                    Texts texts = german ? Texts.German : Texts.English;
                    foreach (KeyValuePair<string, Screen> one in Moments(texts))
                        foreach (bool unfolded in one.Value.Rows.Count > 0 ? new[] { false, true } : new[] { false })
                        {
                            string file = Path.Combine(folder, one.Key + (unfolded ? "-details" : "") + ".png");
                            string? misfit = Draw(texts, dark, one.Value, unfolded, file);
                            if (misfit != null) misfits.Add(file + ": " + misfit);
                        }
                }
            application.Shutdown();
            File.WriteAllLines(Path.Combine(arguments[0], "misfits.txt"), misfits);
            return misfits.Count == 0 ? 0 : 1;
        }

        private static IEnumerable<KeyValuePair<string, Screen>> Moments(Texts texts)
        {
            Archicad[] one = { new Archicad(30, "", "") };
            Archicad[] several = { new Archicad(30, "", ""), new Archicad(29, "", ""), new Archicad(27, "", "") };
            KeyValuePair<string, Screen> Moment(string name, Screen screen) => new KeyValuePair<string, Screen>(name, screen);
            yield return Moment("00-looking", Screen.Looking(texts));
            yield return Moment("01-found", Screen.Ready(texts, one, false, true));
            yield return Moment("02-windows-asks", Screen.Asking(texts));
            yield return Moment("03-installing", Screen.Working(texts, false, 0.62));
            yield return Moment("04-done", Screen.Done(texts, 30));
            yield return Moment("05-starting", Screen.Starting(texts, 30));
            yield return Moment("10-archicad-open", Screen.Open(texts, false, true));
            yield return Moment("11-no-archicad", Screen.None(texts));
            yield return Moment("12-archicad-too-old", Screen.TooOld(texts, 24));
            yield return Moment("13-archicad-too-new", Screen.TooNew(texts, 31));
            yield return Moment("14-older-tapir", Screen.Ready(texts, one, true, false));
            yield return Moment("15-newer-tapir", Screen.Trouble(texts, new Result(Outcome.UnsuitableTapir)));
            yield return Moment("16-no-rights", Screen.Trouble(texts, new Result(Outcome.NoRights)));
            yield return Moment("17-file-in-use", Screen.Trouble(texts, new Result(Outcome.FileLocked)));
            yield return Moment("18-disk-full", Screen.Trouble(texts, new Result(Outcome.DiskFull, "C: 180")));
            yield return Moment("19-interrupted", Screen.Interrupted(texts));
            yield return Moment("20-damaged-download", Screen.Trouble(texts, new Result(Outcome.Damaged)));
            yield return Moment("21-already-running", Screen.Trouble(texts, new Result(Outcome.AlreadyRunning)));
            yield return Moment("22-failed", Screen.Trouble(texts, new Result(Outcome.Failed)));
            yield return Moment("30-several", Screen.Ready(texts, several, false, true));
            yield return Moment("31-update", Screen.Update(texts, one, false));
            yield return Moment("32-repair", Screen.Repair(texts));
            yield return Moment("33-newer-installed", Screen.Newer(texts, 30));
            yield return Moment("34-installed-demo", Screen.InstalledDemo(texts, 30));
            yield return Moment("35-tapir-there", Screen.Ready(texts, one, false, false));
            yield return Moment("40-remove", Screen.AskRemove(texts));
            yield return Moment("41-remove-archicad-open", Screen.Open(texts, true, true));
            yield return Moment("42-removing", Screen.Working(texts, true, 0.5));
            yield return Moment("43-removed", Screen.Removed(texts));
        }

        private static string? Draw(Texts texts, bool dark, Screen screen, bool unfolded, string file)
        {
            var window = new SetupWindow(texts, new Look(dark), still: true);
            window.Show(screen, screen.Track == Track.Measured ? 0.62 : 0);
            var stage = (FrameworkElement)window.Content;
            var size = new Size(stage.Width, stage.Height);
            stage.Measure(size);
            stage.Arrange(new Rect(size));
            if (unfolded) window.Unfold(true);
            stage.Measure(size);
            stage.Arrange(new Rect(size));
            stage.UpdateLayout();
            var picture = new RenderTargetBitmap((int)size.Width * Scale, (int)size.Height * Scale, 96 * Scale, 96 * Scale, PixelFormats.Pbgra32);
            picture.Render(stage);
            var encoder = new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(picture));
            using (FileStream stream = File.Create(file)) encoder.Save(stream);
            string? misfit = window.Misfit();
            window.Close();
            return misfit;
        }
    }
}
