using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.Win32;

namespace PanelSetup
{
    internal enum Updates
    {
        Automatic,
        Notify,
        Off,
    }

    /// <summary>
    /// What the office's IT set for this computer, as contracts/cad-machine-policy.json says, read from the machine's
    /// place only: the updater acts for the whole computer, and a person's own setting is honoured by that person's
    /// connector, which then hands it no offer.
    /// </summary>
    internal sealed class ItPolicy
    {
        private ItPolicy(Updates updates, int delayDays)
        {
            Updates = updates;
            DelayDays = delayDays;
        }

        public Updates Updates { get; }
        public int DelayDays { get; }

        public static ItPolicy Defaults => From(new Dictionary<string, object?>());

        /// <summary>A setting that is missing, of another type or not one of its values counts as its default; a number outside the range as its nearest end.</summary>
        public static ItPolicy From(IReadOnlyDictionary<string, object?> values)
        {
            string updates = values.TryGetValue(Contract.UpdatesSetting, out object? said) && said is string text && Contract.UpdatesValues.Contains(text)
                ? text
                : Contract.UpdatesDefault;
            long days = values.TryGetValue(Contract.UpdateDelayDaysSetting, out object? number) && number is int dword
                ? (uint)dword
                : Contract.UpdateDelayDaysDefault;
            return new ItPolicy(
                (Updates)Enum.Parse(typeof(Updates), updates, true),
                (int)Math.Min(Math.Max(days, Contract.UpdateDelayDaysMinimum), Contract.UpdateDelayDaysMaximum));
        }

        /// <summary>The defaults where IT set nothing or the place cannot be read.</summary>
        public static ItPolicy Read()
        {
            try
            {
                using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (RegistryKey? key = machine.OpenSubKey(Contract.PolicyKey))
                    return From(key?.GetValueNames().ToDictionary(one => one, one => (object?)key.GetValue(one), StringComparer.OrdinalIgnoreCase)
                        ?? new Dictionary<string, object?>());
            }
            catch (Exception error) when (error is System.Security.SecurityException || error is UnauthorizedAccessException || error is System.IO.IOException)
            {
                return Defaults;
            }
        }

        /// <summary>When a version published at <paramref name="published"/> may come to this computer by itself.</summary>
        public DateTime TakenFrom(DateTime published) => published.AddDays(DelayDays);

        /// <summary>Only a delay IT set holds a release back, so a computer whose clock runs late still takes one at once.</summary>
        public bool HoldsBack(DateTime published, DateTime now) => DelayDays > 0 && now < TakenFrom(published);
    }
}
