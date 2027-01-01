using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shell;

namespace PanelSetup
{
    internal partial class SetupWindow : Window
    {
        private const double WordmarkSize = 0.26;
        private readonly Motion motion;
        private readonly Evening evening;
        private Screen? current;
        private bool unfolded;
        private Texts texts;

        public SetupWindow(Texts texts, Look look, bool still = false)
        {
            motion = new Motion(!still && SystemParameters.ClientAreaAnimation);
            evening = new Evening(motion.Moves);
            this.texts = texts;
            InitializeComponent();
            look.Dress(this);
            Title = Facts.Title;
            Wordmark.Data = ReadWordmark();
            Speak(texts);
            MouseLeftButtonDown += (_, press) =>
            {
                if (press.ButtonState == MouseButtonState.Pressed) DragMove();
            };
            PreviewKeyDown += (_, _) => Action.FocusVisualStyle = (Style)Resources["Focus"];
            FitSmallDisplay();
            Frame.Child = evening;
            motion.Settle(Frame, 0);
            motion.Live(evening, Evening.MomentProperty, Evening.Moments);
            Action.PreviewMouseLeftButtonDown += (_, _) => motion.Press(Give, true);
            Action.PreviewMouseLeftButtonUp += (_, _) => motion.Press(Give, false);
            Action.MouseLeave += (_, _) => motion.Press(Give, false);
        }

        public event Action? Chosen;

        public static int Run(Options options, EventWaitHandle calledForward)
        {
            var application = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
            var look = new Look();
            var window = new SetupWindow(Texts.For(null), look);
            var conversation = new Conversation(window, options);
            look.FollowSystem(window);
            RegisteredWaitHandle waiting = ThreadPool.RegisterWaitForSingleObject(calledForward,
                (_, _) => window.Dispatcher.BeginInvoke(new Action(window.ComeForward)), null, Timeout.Infinite, false);
            window.Loaded += async (_, _) => await conversation.Begin();
            application.Run(window);
            waiting.Unregister(null);
            return conversation.ExitCode;
        }

        public void Speak(Texts spoken)
        {
            texts = spoken;
            Named(Leave, spoken.Close);
            Named(ToTaskbar, spoken.Minimize);
            AutomationProperties.SetName(Way, spoken.Progress);
        }

        public static void LetOtherComeForward() => AllowSetForegroundWindow(-1);

        public void Show(Screen screen, double share = 0)
        {
            Screen? before = current;
            current = screen;
            Say(before, screen);
            Answer(before, screen, share);
            Illuminate(screen);
            TellTaskbar(screen, share);
        }

        /// <summary>Opens the facts in the place of the sentence, or closes them again.</summary>
        public void Unfold(bool open)
        {
            if (current == null || current.Rows.Count == 0) return;
            double stood = RestingTop(Heading);
            unfolded = open;
            Body.Visibility = open ? Visibility.Hidden : Visibility.Visible;
            Rows.Visibility = open ? Visibility.Visible : Visibility.Collapsed;
            More.Content = open ? texts.Less : texts.Details;
            motion.Settle(open ? Rows : Body, 0);
            motion.Follow(Heading, stood - RestingTop(Heading));
        }

        /// <summary>What reaches out of its place or over something else, for the pictures to refuse.</summary>
        public string? Misfit()
        {
            if (RestingTop(Heading) < Wordmark.ActualHeight + 24) return "the words reach the wordmark";
            if (WholeWidth(Note) > LayoutInformation.GetLayoutSlot(Note).Width + 0.5) return "the line at the foot is cut";
            if (Body.ActualHeight > 78 && !unfolded) return "the sentence is longer than three lines";
            return null;
        }

        private static double WholeWidth(TextBlock line)
        {
            var whole = new TextBlock { Text = line.Text, FontSize = line.FontSize, FontFamily = line.FontFamily, FontWeight = line.FontWeight };
            whole.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            return whole.DesiredSize.Width;
        }

        private void Say(Screen? before, Screen screen)
        {
            bool sameTitle = before?.Title == screen.Title;
            if (sameTitle && before!.Body == screen.Body && before.Note == screen.Note) return;
            unfolded = false;
            Heading.Text = screen.Title;
            Body.Text = screen.Body;
            Body.Visibility = Visibility.Visible;
            Note.Text = screen.Note;
            More.Content = texts.Details;
            More.Visibility = screen.Rows.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
            Rows.Visibility = Visibility.Collapsed;
            List(screen);
            if (!sameTitle) motion.Arrive(Heading);
            motion.Arrive(Body, sameTitle ? 0 : 1);
            motion.Settle(Foot, 0);
        }

        private void List(Screen screen)
        {
            Rows.Children.Clear();
            Rows.RowDefinitions.Clear();
            foreach (Fact fact in screen.Rows)
            {
                int row = Rows.RowDefinitions.Count;
                Rows.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                Place(fact.Name, "Muted", row, 0);
                Place(fact.Text, "Ink", row, 1);
            }
        }

        private void Place(string text, string colour, int row, int column)
        {
            var block = new TextBlock { Text = text, FontSize = 14, LineHeight = 20, LineStackingStrategy = LineStackingStrategy.BlockLineHeight, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, row == 0 ? 0 : 10, 0, 0) };
            block.SetResourceReference(TextBlock.ForegroundProperty, colour);
            Grid.SetRow(block, row);
            Grid.SetColumn(block, column);
            Rows.Children.Add(block);
        }

        /// <summary>The button and the track are one shape: pressed, it empties into the track; full, the track is the next button.</summary>
        private void Answer(Screen? before, Screen screen, double share)
        {
            bool offers = screen.Button.Length > 0, offered = before?.Button.Length > 0;
            bool full = before?.Track == Track.Measured && !screen.Failed;
            Way.Tag = screen.Track == Track.Measured ? string.Format(texts.Percent, Math.Round(share * 100)) : offers && full ? "" : screen.Label;
            Way.IsIndeterminate = !offers && screen.Track != Track.Measured;
            bool runs = !offers && screen.Track == Track.Running;
            Runner.Visibility = runs && motion.Moves ? Visibility.Visible : Visibility.Collapsed;
            motion.Cross(RunnerShift, -Runner.Width, 388, runs);
            if (screen.Track == Track.Measured) motion.Progress(Way, RangeBase.ValueProperty, share, before?.Track == Track.Measured);
            else if (offers && full) motion.Progress(Way, RangeBase.ValueProperty, 1);
            else motion.Progress(Way, RangeBase.ValueProperty, 0, false);
            // Under the button the filled track stays, so the last of it runs into the button that covers it.
            Slot.Visibility = !offers || (full && motion.Moves) ? Visibility.Visible : Visibility.Collapsed;
            if (before?.Button == screen.Button) return;
            Action.Content = screen.Button;
            Action.Visibility = offers ? Visibility.Visible : Visibility.Collapsed;
            if (offers)
            {
                AutomationProperties.SetHelpText(Action, (screen.Title + ". " + screen.Body).Trim());
                motion.Settle(Action, offered ? 0.35 : 0);
                Action.Focus();
            }
            else if (offered)
            {
                motion.Leave(Pressed);
            }
        }

        private void Illuminate(Screen screen)
        {
            if (screen.Lit is double lit) motion.Progress(evening, Evening.LitProperty, lit);
        }

        /// <summary>Green while it works, yellow while it waits for the person, red when it could not.</summary>
        private void TellTaskbar(Screen screen, double share)
        {
            TaskbarItemInfo ??= new TaskbarItemInfo();
            TaskbarItemInfo.ProgressState = screen.Failed ? TaskbarItemProgressState.Error
                : screen.Track == Track.Measured ? TaskbarItemProgressState.Normal
                : screen.Track == Track.Running ? TaskbarItemProgressState.Indeterminate
                : screen.Track == Track.Waiting ? TaskbarItemProgressState.Paused
                : TaskbarItemProgressState.None;
            TaskbarItemInfo.ProgressValue = screen.Track == Track.Measured ? share : 1;
        }

        public void ComeForward()
        {
            if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
            Activate();
            Topmost = true;
            Topmost = false;
        }

        protected override void OnSourceInitialized(EventArgs e)
        {
            base.OnSourceInitialized(e);
            int round = 2;
            try
            {
                DwmSetWindowAttribute(new WindowInteropHelper(this).Handle, 33, ref round, sizeof(int));
            }
            catch (DllNotFoundException)
            {
            }
        }

        private void Press(object sender, RoutedEventArgs e) => Chosen?.Invoke();

        private void Unfold(object sender, RoutedEventArgs e) => Unfold(!unfolded);

        private void Minimized(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

        private void Dismissed(object sender, RoutedEventArgs e) => Close();

        private static void Named(Button button, string name)
        {
            button.ToolTip = name;
            AutomationProperties.SetName(button, name);
        }

        /// <summary>Where it will rest, without the movement it is in.</summary>
        private double RestingTop(FrameworkElement element)
        {
            Stage.UpdateLayout();
            double moved = element.RenderTransform is TranslateTransform shift ? shift.Y : 0;
            return element.TransformToAncestor(Column).Transform(new Point()).Y - moved;
        }

        private void FitSmallDisplay()
        {
            Rect area = SystemParameters.WorkArea;
            double fit = Math.Min(1, Math.Min((area.Width - 24) / Width, (area.Height - 24) / Height));
            if (fit <= 0 || fit >= 1) return;
            Stage.LayoutTransform = new ScaleTransform(fit, fit);
            Width *= fit;
            Height *= fit;
        }

        private static Geometry ReadWordmark()
        {
            using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("wordmark.txt")!))
            {
                Geometry outline = Geometry.Parse(reader.ReadToEnd().Trim()).Clone();
                outline.Transform = new ScaleTransform(WordmarkSize, WordmarkSize);
                return outline;
            }
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool AllowSetForegroundWindow(int process);
    }
}
