const PATHS = {
  // the tools are drawn upright and turned to the angle they are held at
  pen: "M12 22.5 7.3 11.2 9.6 5.4h4.8l2.3 5.8zM9.6 5.4V2.6a1 1 0 0 1 1-1h2.8a1 1 0 0 1 1 1v2.8M12 22.5v-9M13.3 12.1a1.3 1.3 0 1 0-2.6 0 1.3 1.3 0 0 0 2.6 0z",
  highlighter: "M8 4.2 12.8 1a1 1 0 0 1 1.6.4l1.6 2.8v9.6l-1.7 2.4H9.7L8 13.8zM9.7 16.2h4.6v3H9.7zM10.4 19.2h3.2v2.2l-3.2 1.3z",
  eraser: "M9 2.5h6a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM7 14.6h10",
  undo: "M8.5 5 4 9.5 8.5 14M4.5 9.5H15a5 5 0 0 1 0 10h-3",
  redo: "M15.5 5 20 9.5 15.5 14M19.5 9.5H9a5 5 0 0 0 0 10h3",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  down: "M6 9.5l6 6 6-6",
  person: "M12 21.2a9.2 9.2 0 1 0 0-18.4 9.2 9.2 0 0 0 0 18.4zM12 13a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM5.8 18.6c1-2.4 3.4-3.6 6.2-3.6s5.2 1.2 6.2 3.6",
  microphone: "M12 3a2.6 2.6 0 0 0-2.6 2.6v5.6a2.6 2.6 0 0 0 5.2 0V5.6A2.6 2.6 0 0 0 12 3zM6.4 11a5.6 5.6 0 0 0 11.2 0M12 16.6V21",
  muted: "M12 3a2.6 2.6 0 0 0-2.6 2.6v5.6a2.6 2.6 0 0 0 5.2 0V5.6A2.6 2.6 0 0 0 12 3zM6.4 11a5.6 5.6 0 0 0 11.2 0M12 16.6V21M4.5 4l15 16",
  eye: "M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12zM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z",
  voice: "M4 10.5v3M8 7v10M12 4.5v15M16 7v10M20 10.5v3",
};

const HELD = ["pen", "highlighter", "eraser"];

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth={name === "more" ? 2.8 : 1.6} strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} transform={HELD.includes(name) ? "rotate(45 12 12)" : undefined} /></svg>
  );
}
