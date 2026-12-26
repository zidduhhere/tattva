import { useState } from "react";

const KEY = "tattva.learner";
export const LEARNERS = { arjun: "Arjun", guest: "Guest" } as const;

export const currentLearner = () => localStorage.getItem(KEY) ?? "arjun";

/** Both learners are fictional. There are no accounts in the prototype. */
export function useLearner() {
  const [learner, setLearner] = useState(currentLearner);
  const choose = (id: string) => {
    localStorage.setItem(KEY, id);
    setLearner(id);
  };
  return [learner, choose] as const;
}
