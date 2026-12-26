import { type ReactNode, useEffect, useState } from "react";
import { press } from "../commands";
import { goTo } from "../route";
import { toggleTyping, useTyping } from "./Dock";
import { Icon } from "./Icon";
import { type Item, Menu } from "./Menu";

type Props = { title?: string; aside?: ReactNode; undo?: { back: boolean; forward: boolean | null }; more?: Item[] };

const PLACES: Item[] = [
  { label: "All topics", pick: () => press("navigate_back", {}) },
  { label: "Quadratic equations", pick: () => goTo("/quadratics") },
  { label: "Explore nature of roots", pick: () => goTo("/explore/root_nature") },
];

export function TopBar({ title, aside, undo, more = [] }: Props) {
  const typing = useTyping();
  const [scrolled, setScrolled] = useState(window.scrollY > 24);
  useEffect(() => {
    const look = () => setScrolled(window.scrollY > 24);
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, []);
  return (
    <header className="top-bar">
      <a href="/" className="wordmark" onClick={(event) => { event.preventDefault(); press("navigate_back", {}); }}>
        <svg viewBox="0 0 142 280" aria-hidden="true"><path d="M0 138 142 0v159L0 280z" /></svg>tattva
      </a>
      {title ? <Menu label={`${title}. Go somewhere else`} face={<>{title} <Icon name="down" /></>} items={PLACES} /> : <span />}
      <div className={scrolled ? "top-right is-afloat" : "top-right"}>
        {aside}
        {undo && <button className="plain" aria-label="Undo" title="Undo" disabled={!undo.back} onClick={() => press("undo", {})}><Icon name="undo" /></button>}
        {undo && undo.forward !== null
          && <button className="plain" aria-label="Redo" title="Redo" disabled={!undo.forward} onClick={() => press("redo", {})}><Icon name="redo" /></button>}
        <Menu label="More" face={<Icon name="more" />}
          items={[...more, { label: typing ? "Put the text box away" : "Type a request", pick: toggleTyping }]} />
      </div>
    </header>
  );
}
