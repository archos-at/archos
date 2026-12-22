# AuthKit branding (WorkOS hosted sign-in)

## Steps (Production)

1. From the repository root, render the file and check it is current:
   `node packages/brand/authkit/build.mjs` (prints `dist/authkit.css: <n> bytes`).
   `git status` must show no change to `packages/brand/dist/authkit.css`; if it
   does, the committed copy was stale: commit it first.
2. Open the WorkOS dashboard, select the **Production** environment, then
   **Branding** (Authentication, AuthKit) and the **Custom CSS** field for the
   global stylesheet.
3. Replace its content with the whole of `packages/brand/dist/authkit.css`
   and save.
4. In the same Branding screen make sure the layout is **TwoColumn** with the
   content panel on the right and the custom HTML
   `<div class="panel-photo"></div>` (the stylesheet draws the photo into it).
5. Open the Production sign-in page in a private window at 1440 and 390 pixels
   wide, light and dark: the form column on the left and the photo on the right
   at 1440, one centred column at 390, black primary button, no coloured
   accents.
6. Record the date and who did it in the release note's `operators` section.

## What to know

- The values in the file are the tokens' literals. After a token change,
  `node packages/brand/build-tokens.mjs`, update `authkit.css` by hand, rerun
  `build.mjs` and repeat the steps above in every environment.
