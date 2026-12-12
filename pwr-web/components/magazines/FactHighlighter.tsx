"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveFactAction } from "@/lib/actions/magazines";
import { quoteOf, type Range, segments, snapRange, utf16ToCp } from "@/lib/lake/facts";
import type { MagazinePage } from "@/lib/lake/magazines";

type Props = {
  objectId: number;
  page: number;
  text: string;
  words: MagazinePage["words"];
  /** Facts read from this OCR layer, to highlight. */
  facts: (Range & { id: number })[];
};

/**
 * The page's OCR text with its saved facts highlighted. Selecting text offers a
 * note box and Save; the selection is widened to whole words first.
 */
export function FactHighlighter({ objectId, page, text, words, facts }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Range | null>(null);

  const onSelect = useCallback(() => {
    const el = box.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const r = sel.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return;
    const before = document.createRange();
    before.selectNodeContents(el);
    before.setEnd(r.startContainer, r.startOffset);
    const s16 = before.toString().length;
    const e16 = s16 + r.toString().length;
    const range = snapRange(words, utf16ToCp(text, s16), utf16ToCp(text, e16));
    if (range) setPicked(range);
  }, [text, words]);

  // On the document, so a drag that ends outside the text still counts.
  useEffect(() => {
    document.addEventListener("mouseup", onSelect);
    document.addEventListener("keyup", onSelect);
    return () => {
      document.removeEventListener("mouseup", onSelect);
      document.removeEventListener("keyup", onSelect);
    };
  }, [onSelect]);

  const quote = picked ? quoteOf(text, picked.start, picked.end) : "";

  return (
    <>
      {picked && (
        <form action={saveFactAction.bind(null, objectId, page)} className="fact-form">
          <p className="fact-quote">{quote}</p>
          <input type="hidden" name="start" value={picked.start} />
          <input type="hidden" name="end" value={picked.end} />
          <input type="hidden" name="quote" value={quote} />
          <label>
            Note
            <textarea name="note" rows={3} />
          </label>
          <div className="fact-buttons">
            <button type="submit">Save fact</button>
            <button type="button" className="secondary" onClick={() => setPicked(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div ref={box} className="ocr-text">
        {segments(text, facts).map((s, i) =>
          s.ids.length > 0 ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
            <mark key={i} className="fact-mark" title={`Fact ${s.ids.join(", ")}`}>
              {s.text}
            </mark>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
            <span key={i}>{s.text}</span>
          ),
        )}
      </div>
    </>
  );
}
