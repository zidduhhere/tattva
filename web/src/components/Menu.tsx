import { type ReactNode, useEffect, useRef, useState } from "react";

export type Item = { label: string; pick: () => void; disabled?: boolean; note?: string; on?: boolean };

/** A button that opens a short list of actions. */
export function Menu({ label, face, items }: { label: string; face: ReactNode; items: Item[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!box.current!.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    window.addEventListener("pointerdown", outside, true);
    // Only the student's own Tab counts as leaving. The page may move the focus itself, as when marking finishes.
    const tab = (event: KeyboardEvent) => { if (event.key === "Tab" && !box.current!.contains(document.activeElement)) setOpen(false); };
    window.addEventListener("keyup", tab);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keyup", tab);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div ref={box} className="menu">
      <button ref={button} className="plain" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{face}</button>
      {open && (
        <ul className="menu-list">
          {items.map(({ label: name, pick, disabled, note, on }) => (
            <li key={name}><button disabled={disabled} aria-pressed={on} onClick={() => { setOpen(false); pick(); }}>{name}{note && <small>{note}</small>}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
