import { always, eventually, now } from "@antithesishq/bombadil";
import { actions, extract, weighted } from "@antithesishq/bombadil/browser";
import { isAction } from "@antithesishq/bombadil/actions";
import {
  back,
  clicks,
  inputs,
  reload,
  scroll,
  waitOnce,
} from "@antithesishq/bombadil/browser/defaults/actions";

export {
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

const path = extract((state) => state.window.location.pathname);

export const staysSignedIn = always(
  () => !/^\/(auth|user_management)(\/|$)/.test(path.current),
);

const errorToasts = extract((state) =>
  Array.from(
    state.document.querySelectorAll('[data-sonner-toast][data-type="error"]'),
  ).map((toast) => (toast.textContent ?? "").trim().slice(0, 300)),
);

export const noErrorToasts = always(() => errorToasts.current.length === 0);

const busy = extract(
  (state) => state.document.querySelectorAll('[aria-busy="true"]').length > 0,
);

export const loadingSettles = always(
  now(() => busy.current).implies(
    eventually(() => !busy.current).within(60, "seconds"),
  ),
);

const visibleTexts = extract((state) => {
  const texts: string[] = [];
  const walker = state.document.createTreeWalker(
    state.document.body,
    NodeFilter.SHOW_TEXT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? "").trim();
    const parent = node.parentElement;
    if (
      text &&
      parent &&
      !["SCRIPT", "STYLE", "CODE", "PRE", "TEXTAREA"].includes(parent.tagName) &&
      !parent.isContentEditable &&
      parent.getClientRects().length > 0
    ) {
      texts.push(text.slice(0, 200));
    }
  }
  return texts;
});

const TRANSLATION_KEY = /^[a-z][A-Za-z0-9]+(\.[a-z][A-Za-z0-9]+){1,3}$/;

export const noRawTranslationKeys = always(() =>
  visibleTexts.current.every(
    (text) => !(TRANSLATION_KEY.test(text) && /[A-Z]/.test(text)),
  ),
);

const LEAKED_VALUE = /\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/;

export const noLeakedJsValues = always(() =>
  visibleTexts.current.every((text) => !LEAKED_VALUE.test(text)),
);

const pageOverflow = extract(
  (state) =>
    state.document.documentElement.scrollWidth - state.window.innerWidth,
);

export const noHorizontalPageScroll = always(() => pageOverflow.current <= 1);

const blank = extract(
  (state) => (state.document.body?.innerText ?? "").trim().length === 0,
);

export const blankPageRecovers = always(
  now(() => blank.current).implies(
    eventually(() => !blank.current).within(15, "seconds"),
  ),
);

const lastAction = extract((state) => state.lastAction);

const reloadAfterWaiting = actions(() =>
  lastAction.current === "Wait" ? ["Reload"] : [],
);

const ENDS_THE_SESSION =
  /sign out|log out|abmelden|leave (the )?(office|organi[sz]ation)|verlassen|delete (my )?account|konto löschen/i;
const NEXT_DEV_TOOLS = /^(Route ?(Dynamic|Static|Info)|Preferences|Issues|Turbopack|Bundler)/;

type Fingerprint = {
  text_content?: string;
  accessible_name?: string;
  test_id?: string;
};

function endsTheRun(fingerprint: Fingerprint | undefined): boolean {
  if (!fingerprint) return false;
  const label = [
    fingerprint.text_content,
    fingerprint.accessible_name,
    fingerprint.test_id,
  ]
    .filter((part) => typeof part === "string")
    .join(" ");
  return (
    ENDS_THE_SESSION.test(label) ||
    NEXT_DEV_TOOLS.test(fingerprint.text_content ?? "")
  );
}

// Bombadil reads the page, then clicks a point from that reading; a menu or the
// command palette still moving in between puts "Sign out" under the point. So
// every session ender is made inert the moment it enters the page.
const disarmedSessionEnders = extract((state) => {
  const page = state.window as Window & { __disarmSessionEnders?: MutationObserver };
  const disarm = (): number => {
    let count = 0;
    for (const element of Array.from(
      state.document.querySelectorAll(
        'a, button, [role="menuitem"], [role="option"]',
      ),
    )) {
      const label = `${element.textContent ?? ""} ${element.getAttribute("aria-label") ?? ""}`;
      if (ENDS_THE_SESSION.test(label)) {
        element.setAttribute("inert", "");
        count += 1;
      }
    }
    return count;
  };
  if (!page.__disarmSessionEnders && state.document.body) {
    page.__disarmSessionEnders = new MutationObserver(disarm);
    page.__disarmSessionEnders.observe(state.document.body, {
      childList: true,
      subtree: true,
    });
  }
  return disarm();
});

const sessionSafeClicks = clicks.filter(
  (action) =>
    !isAction(action, "Click") ||
    !endsTheRun((action.Click as { fingerprint?: Fingerprint }).fingerprint),
);

export const explorationActions = weighted([
  [100, sessionSafeClicks],
  [60, inputs],
  [20, scroll],
  [10, waitOnce],
  [5, back],
  [2, reload],
  [1, reloadAfterWaiting],
]);
