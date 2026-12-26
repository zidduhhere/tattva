const PER_LETTER_MS = 34;
const LONGEST_MS = 2200;

const count = (text: string) => text.replace(/\s/g, "").length;

/** Tattva's handwriting. The pen moves along at one speed, word after word, so long texts are written faster. */
export function Hand({ children, from = 0, of = count(children) }: { children: string; from?: number; of?: number }) {
  const speed = Math.min(PER_LETTER_MS, LONGEST_MS / of);
  let written = from;
  return <>{children.split(/([ \n]+)/).map((word, index) => {
    if (!word.trim()) return word;
    const starts = written;
    written += word.length;
    const style = { animationDelay: `${Math.round(starts * speed)}ms`, animationDuration: `${Math.round(word.length * speed + 60)}ms` };
    return <span key={index} className="word" style={style}>{word}</span>;
  })}</>;
}

/** An equation inside a sentence stays on one line. */
const whole = (text: string) => text.replace(/ (?=[+−=] )|(?<=[+−=]) /g, "\u00a0");

type Title = { children: string; under?: number; twice?: boolean };

/** A handwritten title with its last words underlined. */
export function Title({ children, under = 2, twice = false }: Title) {
  const words = whole(children).split(" ");
  const start = words.slice(0, -under).join(" "), end = words.slice(-under).join(" ");
  const of = count(children);
  const done = Math.round(of * Math.min(PER_LETTER_MS, LONGEST_MS / of));
  return (
    <>{start && <><Hand of={of}>{start}</Hand>{" "}</>}
      <span className="underlined"><Hand from={count(start)} of={of}>{end}</Hand>
        <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
          <path style={{ animationDelay: `${done}ms` }} d="M0 8C22 3.5 60 1.5 100 4.5" vectorEffect="non-scaling-stroke" />
          {twice && <path style={{ animationDelay: `${done + 250}ms` }} d="M4 12.5C26 8 62 6 97 8.5" vectorEffect="non-scaling-stroke" />}
        </svg>
      </span></>
  );
}
