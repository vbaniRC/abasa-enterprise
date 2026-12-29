"use client";

import { createContext, useContext, type ReactNode } from "react";

import {
  COACH_TERMINOLOGY_DEFAULT,
  resolveCoachTerminology,
  type CoachTerminologyCopy,
  type CoachTerminologyKey,
} from "@/app/dashboard/coaches/_lib/coach-terminology";

const CoachTerminologyContext = createContext<CoachTerminologyCopy>(
  resolveCoachTerminology(COACH_TERMINOLOGY_DEFAULT, "en")
);

export function CoachTerminologyProvider({
  terminology,
  children,
}: {
  terminology: CoachTerminologyKey;
  children: ReactNode;
}) {
  return (
    <CoachTerminologyContext.Provider
      value={resolveCoachTerminology(terminology, "en")}
    >
      {children}
    </CoachTerminologyContext.Provider>
  );
}

export function useCoachTerminology(): CoachTerminologyCopy {
  return useContext(CoachTerminologyContext);
}
