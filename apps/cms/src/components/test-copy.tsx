/** On a CMS whose posts nobody reads (`CMS_WRITE_AT` names the one they do), the way to the right one, on every page. */
export function TestCopy() {
  const address = process.env.CMS_WRITE_AT?.trim();
  if (!address) return null;
  return (
    <p className="test-copy" role="note">
      This is a test copy. Write your posts at <a href={address}>{new URL(address).host}</a>.
    </p>
  );
}
