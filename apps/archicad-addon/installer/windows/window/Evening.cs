using System;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace PanelSetup
{
    /// <summary>A house at dusk. Its windows light up one after another, as far as the installation is.</summary>
    internal sealed class Evening : FrameworkElement
    {
        public static readonly DependencyProperty LitProperty = DependencyProperty.Register(
            nameof(Lit), typeof(double), typeof(Evening), new FrameworkPropertyMetadata(0.0, FrameworkPropertyMetadataOptions.AffectsRender));

        private const int Moments = 14;
        private readonly ImageSource[] moments = Enumerable.Range(0, Moments).Select(Load).ToArray();

        public Evening()
        {
            RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.HighQuality);
        }

        /// <summary>From 0, when hardly anyone is home, to 1, when every window is lit.</summary>
        public double Lit
        {
            get => (double)GetValue(LitProperty);
            set => SetValue(LitProperty, value);
        }

        protected override void OnRender(DrawingContext drawing)
        {
            var all = new Rect(RenderSize);
            double at = Math.Max(0, Math.Min(1, Lit)) * (Moments - 1);
            int now = (int)at;
            drawing.DrawImage(moments[now], all);
            if (at <= now) return;
            drawing.PushOpacity(at - now);
            drawing.DrawImage(moments[now + 1], all);
            drawing.Pop();
        }

        private static ImageSource Load(int moment)
        {
            var picture = new BitmapImage();
            picture.BeginInit();
            picture.CacheOption = BitmapCacheOption.OnLoad;
            picture.UriSource = new Uri($"pack://application:,,,/art/evening-{moment}.jpg");
            picture.EndInit();
            picture.Freeze();
            return picture;
        }
    }
}
