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

export function Gallery({ items, label, id, className }: GalleryProps) {
  const n = items.length;
  const [cur, setCur] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  function go(index: number) {
    const el = track.current;
    if (!el) return;
    const slides = Array.from(el.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
    const [first] = slides;
    const slide = slides[(index + n) % n];
    if (first && slide) el.scrollTo({ left: slide.offsetLeft - first.offsetLeft });
  }

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const slides = Array.from(el.children);
    const inView = new IntersectionObserver(
      (entries) => {
        const shown = entries.find((entry) => entry.isIntersecting);
        if (shown) setCur(slides.indexOf(shown.target));
      },
      { root: el, threshold: 0.6 },
    );
    slides.forEach((slide) => inView.observe(slide));
    return () => inView.disconnect();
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
