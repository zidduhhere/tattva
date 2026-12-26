import type { ReactNode } from "react";
import { Dock } from "./Dock";
import { Title } from "./Hand";
import { PlainPage } from "./Page";
import { TopBar } from "./TopBar";

/** A page with only a short message on it. */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <TopBar title="Quadratic equations" />
      <PlainPage className="notice">
        <h1 className="hand-title"><Title>{title}</Title></h1>
        {children}
      </PlainPage>
      <Dock />
    </>
  );
}
