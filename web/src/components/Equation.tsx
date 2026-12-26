import katex from "katex";
import { useMemo } from "react";

const READABLE = /^(?:[0-9xykachtD+\-*^()=.,<>\s²−–±]|or|and|so)*$/;

/** Turn what a student types into LaTeX. Anything unexpected is shown as plain text instead. */
function toLatex(text: string): string | null {
  if (!READABLE.test(text)) return null;
  return text
    .replaceAll("²", "^2").replace(/[−–]/g, "-").replaceAll("±", "\\pm ").replaceAll("*", "\\times ")
    .replace(/\s*\b(or|and|so)\b\s*/g, "\\;\\text{$1}\\;").replaceAll(",", ",\\;");
}

export function Equation({ text, large = false }: { text: string; large?: boolean }) {
  const html = useMemo(() => {
    const latex = toLatex(text);
    if (latex === null) return null;
    try {
      return katex.renderToString(latex, { throwOnError: true, output: "htmlAndMathml" });
    } catch {
      return null;
    }
  }, [text]);
  const className = large ? "equation equation-large" : "equation";
  if (html === null) return <span className={className}>{text}</span>;
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
