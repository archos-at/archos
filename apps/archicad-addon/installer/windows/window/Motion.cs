using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace PanelSetup
{
    /// <summary>
    /// The movements the cards in the add-on's window make too: arrive, settle, follow, press and progress. Each starts
    /// where things stand now, so the next one takes over at once, and no work ever waits for one.
    /// </summary>
    internal sealed class Motion
    {
        private const int PressTime = 100, SettleTime = 180, ArriveTime = 240, FollowTime = 240, ProgressTime = 450, StaggerTime = 60;
        private const int UnveilTime = 800;
        private const double Rise = 7, Unveiling = 1.03;
        private static readonly KeySpline Out = new KeySpline(0.23, 1, 0.32, 1);
        private static readonly KeySpline Travel = new KeySpline(0.32, 0.72, 0, 1);
        private static readonly KeySpline Unveil = new KeySpline(0.25, 1, 0.5, 1);
        private static readonly TimeSpan Crossing = TimeSpan.FromSeconds(1.6);

        /// <param name="moves">False when Windows is set to show no animations: everything then stands where it ends.</param>
        public Motion(bool moves)
        {
            Moves = moves;
        }

        public bool Moves { get; }

        /// <summary>Something new comes to rest; the next of a few follows the first by a beat.</summary>
        public void Arrive(FrameworkElement element, int beat = 0)
        {
            TimeSpan begin = TimeSpan.FromMilliseconds(beat * StaggerTime);
            Animate(element, UIElement.OpacityProperty, 0, 1, ArriveTime, Out, begin);
            Animate(Shift(element), TranslateTransform.YProperty, Rise, 0, ArriveTime, Out, begin);
        }

        /// <summary>The same thing in another state.</summary>
        public void Settle(FrameworkElement element, double from = 0.35) => Animate(element, UIElement.OpacityProperty, from, 1, SettleTime, Out);

        /// <summary>What was covered by this comes out from under it.</summary>
        public void Leave(FrameworkElement element) => Animate(element, UIElement.OpacityProperty, 1, 0, FollowTime, Out);

        /// <summary>What stands beside a change glides to its new place.</summary>
        public void Follow(FrameworkElement element, double distance) =>
            Animate(Shift(element), TranslateTransform.YProperty, distance, 0, FollowTime, Travel);

        public void Press(ScaleTransform give, bool down)
        {
            foreach (DependencyProperty side in new[] { ScaleTransform.ScaleXProperty, ScaleTransform.ScaleYProperty })
                Animate(give, side, null, down && Moves ? 0.985 : 1, PressTime, Out);
        }

        /// <summary>It sets off quickly, so that under many small steps what is seen stays close to what is done.</summary>
        public void Progress(DependencyObject element, DependencyProperty property, double to, bool fromHere = true) =>
            Animate(element, property, null, to, fromHere ? ProgressTime : 0, Out);

        public void Light(DependencyObject element, DependencyProperty property, double to) => Animate(element, property, null, to, UnveilTime, Unveil);

        /// <summary>The picture is uncovered once, when the window opens, and then rests.</summary>
        public void Uncover(ScaleTransform picture)
        {
            Animate(picture, ScaleTransform.ScaleXProperty, Unveiling, 1, UnveilTime, Unveil);
            Animate(picture, ScaleTransform.ScaleYProperty, Unveiling, 1, UnveilTime, Unveil);
        }

        /// <summary>A light crosses the track again and again, only while the computer itself is at work.</summary>
        public void Cross(TranslateTransform light, double from, double to, bool crosses)
        {
            if (!crosses || !Moves) light.BeginAnimation(TranslateTransform.XProperty, null);
            else if (!light.HasAnimatedProperties)
                light.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(from, to, Crossing) { RepeatBehavior = RepeatBehavior.Forever });
        }

        private static TranslateTransform Shift(FrameworkElement element)
        {
            if (element.RenderTransform is TranslateTransform { IsFrozen: false } there) return there;
            var shift = new TranslateTransform();
            element.RenderTransform = shift;
            return shift;
        }

        private void Animate(DependencyObject element, DependencyProperty property, double? from, double to, int milliseconds, KeySpline ease, TimeSpan begin = default)
        {
            var target = (IAnimatable)element;
            if (!Moves || milliseconds == 0)
            {
                target.BeginAnimation(property, null);
                element.SetValue(property, to);
                return;
            }
            var way = new DoubleAnimationUsingKeyFrames();
            if (from != null)
            {
                way.KeyFrames.Add(new DiscreteDoubleKeyFrame(from.Value, KeyTime.FromTimeSpan(TimeSpan.Zero)));
                way.KeyFrames.Add(new DiscreteDoubleKeyFrame(from.Value, KeyTime.FromTimeSpan(begin)));
            }
            way.KeyFrames.Add(new SplineDoubleKeyFrame(to, KeyTime.FromTimeSpan(begin + TimeSpan.FromMilliseconds(milliseconds)), ease));
            target.BeginAnimation(property, way);
        }
    }
}
