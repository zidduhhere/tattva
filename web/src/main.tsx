import "@fontsource/hanken-grotesk/400.css";
import "@fontsource/lexend/400.css";
import "@fontsource/hanken-grotesk/500.css";
import "@fontsource/kalam/300.css";
import "katex/dist/katex.min.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);
