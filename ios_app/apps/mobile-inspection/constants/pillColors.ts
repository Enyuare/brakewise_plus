import type { PillColor } from "@brakewise/shared";

export const PILL_BG: Record<PillColor, string> = {
  green: "bg-score-good",
  yellow: "bg-score-fair",
  red: "bg-score-poor",
  gray: "bg-score-na",
};

export const PILL_BORDER: Record<PillColor, string> = {
  green: "border-score-good",
  yellow: "border-score-fair",
  red: "border-score-poor",
  gray: "border-score-na",
};
