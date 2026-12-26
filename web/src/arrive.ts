/** Coming to the topic. A new student starts its journey at once; anyone else is asked, aloud, whether to carry on. */
import { api } from "./api";
import { currentLearner } from "./learner";
import { lesson } from "./lesson";
import { goTo } from "./route";
import { canSpeak, speak } from "./voice";
import { wish } from "./wish";

const HERE = "/quadratics";

export async function arrive() {
  if (!wish.empty) return;                  // they said what they want on the way here, and have been answered
  const learner = currentLearner();
  try {
    const { new: first, next, again } = await api.journey(learner);
    if (location.pathname !== HERE || !wish.empty) return;
    if (first) {
      await lesson.carryOn(learner);
      if (location.pathname === HERE) goTo(`/session/${lesson.state.view!.session_id}`, true);
      return;
    }
    const says = await wish.welcome(next, again);
    if (says && location.pathname === HERE && canSpeak()) speak(says);
  } catch (error) {
    wish.fail((error as Error).message);
  }
}
