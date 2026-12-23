using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace PanelSetup
{
    internal partial class SetupWindow : Window
    {
        private const double WordmarkSize = 0.26;
        private readonly bool moves;
        private Screen? current;

        public SetupWindow(Texts texts, Look look, bool still = false)
        {
            moves = !still && SystemParameters.ClientAreaAnimation;
            InitializeComponent();
            look.Dress(this);
            Title = Facts.Title;
            Wordmark.Data = ReadWordmark();
            Speak(texts);
            MouseLeftButtonDown += (_, press) =>
            {
                if (press.ButtonState == MouseButtonState.Pressed) DragMove();
            };
            FitSmallDisplay();
            Night.Opacity = 1;
            if (moves) Drifting();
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

        public void Speak(Texts texts)
        {
            Named(Leave, texts.Close);
            Named(ToTaskbar, texts.Minimize);
            Line.SetValue(AutomationProperties.NameProperty, texts.Progress);
        }

        public static void LetOtherComeForward() => AllowSetForegroundWindow(-1);

        public void Show(Screen screen, double share = 0)
        {
            bool sameWords = current != null && current.Title == screen.Title && current.Body == screen.Body && current.Note == screen.Note;
            bool sameButton = current != null && current.Button == screen.Button;
            current = screen;
            if (!sameWords)
            {
                Heading.Text = screen.Title;
                Body.Text = screen.Body;
                Note.Text = screen.Note;
                Note.Visibility = screen.Note.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
                Enter(Words, 10);
            }
            if (!sameButton)
            {
                Action.Content = screen.Button;
                Action.Visibility = screen.Button.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
                if (screen.Button.Length > 0)
                {
                    Enter(Action, 0);
                    Action.Focus();
                }
            }
            // The button takes the line's place; while Archicad is open both matter, so the line moves above it.
            bool both = screen.Button.Length > 0 && screen.Track != Track.None;
            Line.Visibility = screen.Track == Track.None ? Visibility.Collapsed : Visibility.Visible;
            Line.VerticalAlignment = both ? VerticalAlignment.Top : VerticalAlignment.Center;
            Line.Margin = both ? new Thickness(0, -18, 0, 0) : new Thickness();
            Running(screen.Track == Track.Running);
            Move(Reached, WidthProperty, screen.Track == Track.Measured ? share * Column : 0, screen.Track == Track.Measured ? 350 : 0);
            Move(Night, OpacityProperty, 0.68 * (1 - screen.Light), 900);
            TaskbarItemInfo ??= new System.Windows.Shell.TaskbarItemInfo();
            TaskbarItemInfo.ProgressState = screen.Track == Track.Measured ? System.Windows.Shell.TaskbarItemProgressState.Normal
                : screen.Track == Track.Running ? System.Windows.Shell.TaskbarItemProgressState.Indeterminate
                : System.Windows.Shell.TaskbarItemProgressState.None;
            TaskbarItemInfo.ProgressValue = share;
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

        private double Column => Stage.Width - 420 - 112;

        private void Pressed(object sender, RoutedEventArgs e) => Chosen?.Invoke();

        private void Minimized(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

        private void Dismissed(object sender, RoutedEventArgs e) => Close();

        private static void Named(Button button, string name)
        {
            button.ToolTip = name;
            AutomationProperties.SetName(button, name);
        }

        private void Enter(FrameworkElement element, double rise)
        {
            if (!moves) return;
            var settle = new CubicEase { EasingMode = EasingMode.EaseOut };
            element.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(320)) { EasingFunction = settle });
            if (rise == 0) return;
            var shift = new TranslateTransform();
            element.RenderTransform = shift;
            shift.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(rise, 0, TimeSpan.FromMilliseconds(480)) { EasingFunction = settle });
        }

        private void Move(FrameworkElement element, DependencyProperty property, double to, int milliseconds)
        {
            if (moves && milliseconds > 0)
            {
                element.BeginAnimation(property, new DoubleAnimation(to, TimeSpan.FromMilliseconds(milliseconds)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
                return;
            }
            element.BeginAnimation(property, null);
            element.SetValue(property, to);
        }

        private void Running(bool runs)
        {
            Runner.Visibility = runs ? Visibility.Visible : Visibility.Collapsed;
            if (!runs || !moves)
            {
                RunnerShift.BeginAnimation(TranslateTransform.XProperty, null);
                RunnerShift.X = moves ? -Runner.Width : 0;
                Runner.Width = moves ? 110 : Column;
                Runner.Opacity = moves ? 1 : 0.4;
            }
            else if (!RunnerShift.HasAnimatedProperties)
            {
                RunnerShift.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-Runner.Width, Column, TimeSpan.FromSeconds(1.8))
                {
                    RepeatBehavior = RepeatBehavior.Forever,
                    EasingFunction = new CubicEase { EasingMode = EasingMode.EaseInOut },
                });
            }
        }

        private void Drifting()
        {
            var closer = new DoubleAnimation(1, 1.06, TimeSpan.FromSeconds(40)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut } };
            Drift.BeginAnimation(ScaleTransform.ScaleXProperty, closer);
            Drift.BeginAnimation(ScaleTransform.ScaleYProperty, closer);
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
