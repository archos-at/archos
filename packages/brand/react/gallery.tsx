'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { joinClasses } from './join-classes';

export interface GalleryItem {
  title: ReactNode;
  text?: ReactNode;
  media?: ReactNode;
}

export interface GalleryProps {
  items: GalleryItem[];
  label?: string;
  id?: string;
  className?: string;
}

function slideStarts(track: HTMLElement): number[] {
  const slides = Array.from(track.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
  return slides.map((slide) => slide.offsetLeft - (slides[0]?.offsetLeft ?? 0));
}

export function Gallery({ items, label, id, className }: GalleryProps) {
  const n = items.length;
  const [cur, setCur] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const asked = useRef(false);

  function go(index: number) {
    const el = track.current;
    if (!el) return;
    const next = (index + n) % n;
    const left = slideStarts(el)[next];
    if (left === undefined) return;
    asked.current = true;
    setCur(next);
    el.scrollTo({ left });
  }

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let resting: ReturnType<typeof setTimeout> | undefined;
    const markNearest = () => {
      const away = slideStarts(el).map((start) => Math.abs(start - el.scrollLeft));
      setCur(Math.max(0, away.indexOf(Math.min(...away))));
    };
    const onScroll = () => {
      if (!asked.current) markNearest();
      clearTimeout(resting);
      resting = setTimeout(() => {
        asked.current = false;
        markNearest();
      }, 120);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(resting);
      el.removeEventListener('scroll', onScroll);
    };
  }, [n]);

  return (
    <section
      className={joinClasses('ui-gallery', className)}
      id={id}
      aria-roledescription="Karussell"
      aria-label={label}
    >
      <div className="ui-gallery-track" role="group" aria-label={label} tabIndex={0} ref={track}>
        {items.map((item, i) => (
          <div
            key={i}
            className="ui-gallery-card"
            role="group"
            aria-roledescription="Folie"
            aria-label={`${i + 1} von ${n}`}
          >
            {item.media ? <div className="ui-gallery-media">{item.media}</div> : null}
            <p className="ui-gallery-text heading-2">
              {item.title}
              {item.text ? ' ' : null}
              {item.text ? <span>{item.text}</span> : null}
            </p>
          </div>
        ))}
      </div>
      {n > 1 ? (
        <div className="ui-gallery-ctl">
          <button type="button" className="ui-gallery-btn" aria-label="Vorherige Folie" onClick={() => go(cur - 1)}>
            ←
          </button>
          <div className="ui-gallery-dots">
            {items.map((_, i) => (
              <button
                key={i}
                type="button"
                className="ui-gallery-dot"
                aria-label={`Folie ${i + 1}`}
                aria-current={i === cur ? 'true' : 'false'}
                onClick={() => go(i)}
              >
                <span />
              </button>
            ))}
          </div>
          <button type="button" className="ui-gallery-btn" aria-label="Nächste Folie" onClick={() => go(cur + 1)}>
            →
          </button>
        </div>
      ) : null}
    </section>
  );
}
