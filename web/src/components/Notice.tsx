import type { ReactNode } from "react";
import { Dock } from "./Dock";
import { Title } from "./Hand";
import type { Item } from "./Menu";
import { PlainPage } from "./Page";
import { TopBar } from "./TopBar";

type Props = { title: string; children: ReactNode; waiting?: string; more?: Item[] };

/** A page with only a short message on it. */
export function Notice({ title, children, waiting, more }: Props) {
  return (
    <>
      <TopBar title="Quadratic equations" more={more} />
      <PlainPage className="notice">
        <h1 className="hand-title"><Title>{title}</Title></h1>
        {children}
      </PlainPage>
      <Dock waiting={waiting} />
    </>
  );
}
