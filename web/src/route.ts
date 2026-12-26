import { useSyncExternalStore } from "react";

const listen = (changed: () => void) => {
  window.addEventListener("popstate", changed);
  return () => window.removeEventListener("popstate", changed);
};

export const usePath = () => useSyncExternalStore(listen, () => window.location.pathname);

export function goTo(path: string, instead = false) {
  window.history[instead ? "replaceState" : "pushState"](null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}
