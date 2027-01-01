using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace PanelSetup
{
    /// <summary>
    /// A house at dusk. Behind each window that lights up, as far as the installation is, somebody is at home and goes
    /// on with the evening.
    /// </summary>
    internal sealed class Evening : FrameworkElement
    {
        public const int Moments = 48;

        public static readonly DependencyProperty LitProperty = Drawn(nameof(Lit));
        public static readonly DependencyProperty MomentProperty = Drawn(nameof(Moment));

        private const double Ground = 500, Bay = 74.96, Storey = 68.345, FirstBay = 60.08, Shimmer = 10;
        private const int AlreadyHome = 2, Bays = 4;
        private static readonly Rect Whole = new Rect(0, 0, 420, 580), House = new Rect(57, 21.5, 306, 478.5);

        /// <summary>Counted from the bottom left: who carries the boxes in is there first, the child who waves comes last.</summary>
        private static readonly int[] Homes = { 1, 18, 23, 8, 26, 13, 7, 20, 10, 19, 0, 21, 6, 12, 27, 5, 22, 15, 16, 2, 25, 11, 4, 17, 3, 14, 24, 9 };

        private readonly ImageSource dark = Load("dark"), lit = Load("lit");
        private IReadOnlyList<ImageSource> life;

        public Evening(bool lives)
        {
            life = new[] { Load("life-00") };
            RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.HighQuality);
            if (lives) Loaded += async (_, _) => life = await Task.Run(() => Enumerable.Range(0, Moments).Select(one => Load($"life-{one:00}")).ToArray());
        }

        /// <summary>From 0, when hardly anyone is home, to 1, when every window is lit.</summary>
        public double Lit
        {
            get => (double)GetValue(LitProperty);
            set => SetValue(LitProperty, value);
        }

        /// <summary>Where the evening is in its round, which ends as it begins.</summary>
        public double Moment
        {
            get => (double)GetValue(MomentProperty);
            set => SetValue(MomentProperty, value);
        }

        protected override void OnRender(DrawingContext drawing)
        {
            drawing.DrawImage(dark, Whole);
            ImageSource now = life[(int)Moment % life.Count];
            var awake = new GeometryGroup();
            for (int i = 0; i < Homes.Length; i++)
            {
                double light = Math.Max(0, Math.Min(1, Lit * (Homes.Length - AlreadyHome) - i + AlreadyHome));
                if (light <= 0) continue;
                int bay = Homes[i] % Bays, storey = Homes[i] / Bays;
                var room = new RectangleGeometry(new Rect(FirstBay + bay * Bay, Ground - (storey + 1) * Storey, Bay, Storey));
                if (storey == 0) Reflect(drawing, bay, light);
                if (light >= 1) awake.Children.Add(room);
                else Show(drawing, now, room, light);
            }
            Show(drawing, now, awake, 1);
        }

        private static void Show(DrawingContext drawing, ImageSource now, Geometry where, double light)
        {
            drawing.PushClip(where);
            drawing.PushOpacity(light);
            drawing.DrawImage(now, House);
            drawing.Pop();
            drawing.Pop();
        }

        private void Reflect(DrawingContext drawing, int bay, double light)
        {
            double from = FirstBay + bay * Bay - Shimmer, width = Bay + 2 * Shimmer, edge = Shimmer / width;
            var water = new Rect(from, Ground, width, Whole.Bottom - Ground);
            var fade = new LinearGradientBrush { MappingMode = BrushMappingMode.Absolute, StartPoint = new Point(from, 0), EndPoint = new Point(from + width, 0) };
            fade.GradientStops.Add(new GradientStop(Colors.Transparent, 0));
            fade.GradientStops.Add(new GradientStop(Colors.Black, edge));
            fade.GradientStops.Add(new GradientStop(Colors.Black, 1 - edge));
            fade.GradientStops.Add(new GradientStop(Colors.Transparent, 1));
            drawing.PushClip(new RectangleGeometry(water));
            drawing.PushOpacity(light);
            drawing.PushOpacityMask(fade);
            drawing.DrawImage(lit, Whole);
            drawing.Pop();
            drawing.Pop();
            drawing.Pop();
        }

        private static DependencyProperty Drawn(string name) => DependencyProperty.Register(
            name, typeof(double), typeof(Evening), new FrameworkPropertyMetadata(0.0, FrameworkPropertyMetadataOptions.AffectsRender));

        private static ImageSource Load(string name)
        {
            var picture = new BitmapImage();
            picture.BeginInit();
            picture.CacheOption = BitmapCacheOption.OnLoad;
            picture.UriSource = new Uri($"pack://application:,,,/art/evening/{name}.jpg");
            picture.EndInit();
            picture.Freeze();
            return picture;
        }
    }
}
