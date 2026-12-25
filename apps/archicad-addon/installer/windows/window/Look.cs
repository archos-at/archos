using System;
using System.Windows;
using System.Windows.Media;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>The colours of the design system (packages/brand/tokens.json), in the light or dark that Windows is set to.</summary>
    internal sealed class Look
    {
        private readonly bool? forced;

        public Look(bool? dark = null)
        {
            forced = dark;
        }

        public void Dress(FrameworkElement window)
        {
            if (forced == null && SystemParameters.HighContrast)
            {
                Wear(window, SystemColors.WindowColor, SystemColors.ControlColor, SystemColors.WindowTextColor, SystemColors.WindowTextColor, SystemColors.HighlightColor, SystemColors.WindowTextColor);
                return;
            }
            if (forced ?? IsDark())
                Wear(window, Of("#0F0E0D"), Of("#1A1918"), Of("#F5F4F2"), Of("#A6A39E"), Of("#DAD8D5"), Of("#2C2A27"));
            else
                Wear(window, Of("#FAFAF9"), Of("#F2F1F0"), Of("#0F0E0D"), Of("#5E5B57"), Of("#2E2C29"), Of("#E7E5E3"));
        }

        public void FollowSystem(Window window)
        {
            UserPreferenceChangedEventHandler changed = (_, _) => window.Dispatcher.BeginInvoke(new Action(() => Dress(window)));
            SystemEvents.UserPreferenceChanged += changed;
            window.Closed += (_, _) => SystemEvents.UserPreferenceChanged -= changed;
        }

        private static bool IsDark()
        {
            using (RegistryKey? key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                return key?.GetValue("AppsUseLightTheme") is int light && light == 0;
        }

        private static void Wear(FrameworkElement window, Color surface, Color sunken, Color ink, Color muted, Color inkHover, Color hairline)
        {
            window.Resources["Surface"] = Brush(surface);
            window.Resources["Sunken"] = Brush(sunken);
            window.Resources["Ink"] = Brush(ink);
            window.Resources["Muted"] = Brush(muted);
            window.Resources["InkHover"] = Brush(inkHover);
            window.Resources["Hairline"] = Brush(hairline);
        }

        private static Color Of(string value) => (Color)ColorConverter.ConvertFromString(value);

        private static SolidColorBrush Brush(Color color)
        {
            var brush = new SolidColorBrush(color);
            brush.Freeze();
            return brush;
        }
    }
}
