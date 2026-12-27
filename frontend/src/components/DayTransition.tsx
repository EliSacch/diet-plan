import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useState,
  ViewTransition,
  type ViewTransitionInstance,
} from "react";

import { prefersReducedMotion } from "../utils/motion";

type DayTransitionProps = {
  value: string | number;
  children: ReactNode;
};

type Direction = "none" | "forward" | "back";

function slideOut(instance: ViewTransitionInstance) {
  const dir = document.documentElement.dataset.dayDir;
  if (dir !== "forward" && dir !== "back") {
    return;
  }
  for (const animation of instance.old.getAnimations()) {
    animation.cancel();
  }
  if (prefersReducedMotion()) {
    return;
  }
  const animation = instance.old.animate(
    [
      { opacity: 1, transform: "translateX(0)" },
      {
        opacity: 0,
        transform: dir === "forward" ? "translateX(-12px)" : "translateX(12px)",
      },
    ],
    { duration: 160, easing: "ease-in", fill: "both" },
  );
  return () => animation.cancel();
}

/** Fades and slides the meals when the date or weekday changes. The picker stays still. */
export default function DayTransition({ value, children }: DayTransitionProps) {
  const [motion, setMotion] = useState<{ value: string | number; dir: Direction }>({
    value,
    dir: "none",
  });

  if (value !== motion.value) {
    setMotion({ value, dir: value > motion.value ? "forward" : "back" });
  }

  useLayoutEffect(() => {
    if (motion.dir === "none") {
      return;
    }
    document.documentElement.dataset.dayDir = motion.dir;
  }, [motion.dir]);

  useEffect(() => {
    return () => {
      delete document.documentElement.dataset.dayDir;
    };
  }, []);

  return (
    <ViewTransition
      key={value}
      enter={motion.dir === "none" ? "none" : `day-enter-${motion.dir}`}
      exit="day-exit"
      default="none"
      onExit={slideOut}
    >
      <div className="day-transition">{children}</div>
    </ViewTransition>
  );
}
