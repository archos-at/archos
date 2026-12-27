using System;
using System.Linq;
using System.Text.RegularExpressions;

namespace PanelSetup
{
    /// <summary>A version of dotted numbers, such as 0.1.0.148; a missing part counts as 0, so 0.1 and 0.1.0 are the same.</summary>
    internal sealed class DottedVersion : IComparable<DottedVersion>
    {
        private static readonly Regex Form = new Regex(@"^[0-9]{1,9}(\.[0-9]{1,9}){0,7}$", RegexOptions.CultureInvariant);
        private readonly int[] parts;

        private DottedVersion(string text)
        {
            Text = text;
            parts = text.Split('.').Select(int.Parse).ToArray();
        }

        public string Text { get; }

        public static DottedVersion? Parse(string? text) => text != null && Form.IsMatch(text) ? new DottedVersion(text) : null;

        public bool IsLaterThan(DottedVersion other) => CompareTo(other) > 0;

        public int CompareTo(DottedVersion? other)
        {
            if (other == null) return 1;
            for (int index = 0; index < Math.Max(parts.Length, other.parts.Length); index++)
            {
                int mine = index < parts.Length ? parts[index] : 0;
                int theirs = index < other.parts.Length ? other.parts[index] : 0;
                if (mine != theirs) return mine.CompareTo(theirs);
            }
            return 0;
        }

        public override string ToString() => Text;
    }
}
