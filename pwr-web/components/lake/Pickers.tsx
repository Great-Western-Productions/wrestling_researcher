"use client";

// Typeahead pickers for the /lake/<id> review form (Kaneo WBK-377). Both read
// suggestions from /lake/search. The promotion picker posts `territory_id`
// (blank when nothing is picked) and `promotion` (the text as typed). The
// wrestler picker posts one `wrestler` value per chip: `w:<id>` for a curated
// wrestler, `n:<name>` for a name typed with no pick, which the server saves
// as a pending wrestler unless it matches one curated wrestler.

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { encodeWrestlerPick } from "@/lake/picks";
import { hitsFor, type Loaded } from "@/lake/suggestions";

type Hit = { id: number; label: string; detail: string | null };

function useSuggestions(type: "wrestler" | "territory", q: string, open: boolean): Hit[] {
  // Each result set keeps the query it answers; hitsFor drops it as soon as
  // the field holds other text, so stale hits are never shown or picked.
  const [loaded, setLoaded] = useState<Loaded<Hit>>(null);
  useEffect(() => {
    const s = q.trim();
    if (!open || !s) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/lake/search?t=${type}&q=${encodeURIComponent(s)}`, {
          signal: ctrl.signal,
        });
        if (res.ok) setLoaded({ q: s, hits: await res.json() });
      } catch {
        // Aborted by the next keystroke, or offline: no hits for this text.
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [type, q, open]);
  return open ? hitsFor(loaded, q) : [];
}

/** One list row; `hit` is null for the wrestler picker's "add as a new name" row. */
type Option = { key: string; hit: Hit | null; text: string; detail: string | null };

function Listbox({
  id,
  options,
  active,
  onPick,
  onHover,
}: {
  id: string;
  options: Option[];
  active: number;
  onPick: (o: Option) => void;
  onHover: (i: number) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div id={id} role="listbox" className="picker-list">
      {options.map((o, i) => (
        <div
          key={o.key}
          id={`${id}-${i}`}
          role="option"
          tabIndex={-1}
          aria-selected={i === active}
          className={i === active ? "active" : undefined}
          // mousedown, so the input's blur does not close the list first
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(o);
          }}
          onMouseEnter={() => onHover(i)}
        >
          {o.hit ? o.text : <em>{o.text}</em>}
          {o.detail && <span className="dim small"> {o.detail}</span>}
        </div>
      ))}
    </div>
  );
}

function moveActive(e: KeyboardEvent, active: number, count: number, set: (n: number) => void) {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    set(count === 0 ? -1 : (active + 1) % count);
    return true;
  }
  if (e.key === "ArrowUp") {
    e.preventDefault();
    set(count === 0 ? -1 : (active - 1 + count) % count);
    return true;
  }
  return false;
}

export function PromotionPicker({ initial }: { initial: { id: number | null; text: string } }) {
  const uid = useId();
  const [text, setText] = useState(initial.text);
  const [id, setId] = useState<number | null>(initial.id);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const hits = useSuggestions("territory", text, open);
  const options: Option[] = hits.map((h) => ({
    key: `t${h.id}`,
    hit: h,
    text: h.label,
    detail: h.detail,
  }));

  function pick(o: Option) {
    if (!o.hit) return;
    setId(o.hit.id);
    setText(o.hit.label);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="picker-field">
      <label htmlFor={`${uid}-input`}>Promotion</label>
      <div className="picker">
        <input type="hidden" name="territory_id" value={id ?? ""} />
        <input
          id={`${uid}-input`}
          type="text"
          name="promotion"
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={`${uid}-list`}
          aria-activedescendant={active >= 0 ? `${uid}-list-${active}` : undefined}
          autoComplete="off"
          placeholder="Start typing a promotion"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setId(null);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (moveActive(e, active, options.length, setActive)) return;
            if (e.key === "Enter" && open && options.length > 0) {
              e.preventDefault();
              pick(options[Math.max(active, 0)]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {open && (
          <Listbox
            id={`${uid}-list`}
            options={options}
            active={active}
            onPick={pick}
            onHover={setActive}
          />
        )}
      </div>
      <span className="dim small picker-note">
        {id !== null
          ? "Linked to the territory."
          : text.trim()
            ? "Not linked: pick one from the list, or it is kept as text only."
            : " "}
      </span>
    </div>
  );
}

export type WrestlerChip = { wrestlerId: number | null; name: string };

export function WrestlersPicker({ initial }: { initial: WrestlerChip[] }) {
  const uid = useId();
  const [chips, setChips] = useState<WrestlerChip[]>(initial);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits = useSuggestions("wrestler", text, open);

  const chosen = new Set(chips.filter((c) => c.wrestlerId !== null).map((c) => c.wrestlerId));
  const typed = text.trim().replace(/\s+/g, " ");
  const options: Option[] = hits
    .filter((h) => !chosen.has(h.id))
    .map((h) => ({ key: `w${h.id}`, hit: h, text: h.label, detail: h.detail }));
  const exact = hits.some((h) => h.label.toLowerCase() === typed.toLowerCase());
  if (typed && !exact) {
    options.push({
      key: "new",
      hit: null,
      text: `Add "${typed}" as a new name`,
      detail: "saved as a pending wrestler",
    });
  }

  function add(chip: WrestlerChip) {
    setChips((cs) =>
      cs.some((c) =>
        chip.wrestlerId !== null
          ? c.wrestlerId === chip.wrestlerId
          : c.wrestlerId === null && c.name.toLowerCase() === chip.name.toLowerCase(),
      )
        ? cs
        : [...cs, chip],
    );
    setText("");
    setActive(-1);
    inputRef.current?.focus();
  }

  function pick(o: Option) {
    if (o.hit) add({ wrestlerId: o.hit.id, name: o.hit.label });
    else if (typed) add({ wrestlerId: null, name: typed });
  }

  return (
    <div className="picker-field">
      <label htmlFor={`${uid}-input`}>Wrestlers</label>
      <div className="picker picker-chips">
        {chips.map((c, i) => (
          <span
            key={c.wrestlerId !== null ? `w${c.wrestlerId}` : `n${c.name}`}
            className={c.wrestlerId === null ? "chip chip-pending" : "chip"}
            title={
              c.wrestlerId === null ? "Not in the wrestlers list; saved as pending" : undefined
            }
          >
            <input
              type="hidden"
              name="wrestler"
              value={encodeWrestlerPick(
                c.wrestlerId !== null ? { wrestlerId: c.wrestlerId } : { name: c.name },
              )}
            />
            {c.name}
            {c.wrestlerId === null && <span className="chip-tag">pending</span>}
            <button
              type="button"
              aria-label={`Remove ${c.name}`}
              onClick={() => setChips((cs) => cs.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={`${uid}-input`}
          type="text"
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={`${uid}-list`}
          aria-activedescendant={active >= 0 ? `${uid}-list-${active}` : undefined}
          autoComplete="off"
          placeholder={chips.length === 0 ? "Start typing a wrestler" : "Add another"}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (moveActive(e, active, options.length, setActive)) return;
            if (e.key === "Enter") {
              // Enter picks; it never submits the review from this field.
              e.preventDefault();
              if (active >= 0 && options[active]) pick(options[active]);
              else if (options.length > 0 && options[0].hit) pick(options[0]);
              else if (typed) add({ wrestlerId: null, name: typed });
            } else if (e.key === "Backspace" && text === "" && chips.length > 0) {
              setChips((cs) => cs.slice(0, -1));
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {open && (
          <Listbox
            id={`${uid}-list`}
            options={options}
            active={active}
            onPick={pick}
            onHover={setActive}
          />
        )}
      </div>
    </div>
  );
}
