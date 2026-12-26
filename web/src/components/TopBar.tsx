import { type ReactNode, useEffect, useRef } from "react";
import { press, useReport } from "../commands";
import { goTo } from "../route";
import { toggleTyping, useTyping } from "./Dock";
import { Icon } from "./Icon";
import { type Item, Menu } from "./Menu";

type Undo = { back: boolean; forward: boolean; onBack?: () => void; onForward?: () => void };
type Props = { title?: string; aside?: ReactNode; undo?: Undo; more?: Item[] };

const PLACES: Item[] = [
  { label: "All topics", pick: () => press("navigate_back", {}) },
  { label: "Quadratic equations", pick: () => goTo("/quadratics") },
  { label: "Explore nature of roots", pick: () => goTo("/explore/root_nature") },
];

export function TopBar({ title, aside, undo, more = [] }: Props) {
  const typing = useTyping();
  const { understood } = useReport();
  const back = undo?.onBack ?? (() => press("undo", {})), forward = undo?.onForward ?? (() => press("redo", {}));
  // The header scrolls away, so undo is on the keyboard too. Inside a text box the browser's own undo applies.
  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = (event) => {
    if (event.key.toLowerCase() !== "z" || !(event.metaKey || event.ctrlKey) || (event.target as Element).closest?.("input, textarea")) return;
    event.preventDefault();
    if (event.shiftKey ? undo?.forward : undo?.back) (event.shiftKey ? forward : back)();
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <header className="top-bar">
      <a href="/" className="wordmark" onClick={(event) => { event.preventDefault(); press("navigate_back", {}); }}>
        <svg viewBox="0 0 142 280" aria-hidden="true"><path d="M0 138 142 0v159L0 280z" /></svg>tattva
      </a>
      {title ? <Menu label={`${title}. Go somewhere else`} face={<>{title} <Icon name="down" /></>} items={PLACES} /> : <span />}
      <div className="top-right">
        {aside}
        {undo && <button className="plain" aria-label="Undo" title="Undo" disabled={!undo.back} onClick={back}><Icon name="undo" /></button>}
        {undo && <button className="plain" aria-label="Redo" title="Redo" disabled={!undo.forward} onClick={forward}><Icon name="redo" /></button>}
        <Menu label="More" face={<Icon name="more" />}
          items={[...more, { label: typing ? "Put the text box away" : "Type a request", pick: toggleTyping, note: understood && `Last time: ${understood.charAt(0).toLowerCase()}${understood.slice(1)}` }]} />
      </div>
    </header>
  );
}
