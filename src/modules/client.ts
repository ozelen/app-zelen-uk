// Client-side registry: optional module panels rendered above the generic module page sections.
import type { ComponentType } from "react";
import FinancePanel from "./finance/Panel";
import FitnessPanel from "./fitness/Panel";
import MomentsPanel from "./moments/Panel";

export const MODULE_PANELS: Partial<Record<string, ComponentType>> = { finance: FinancePanel, fitness: FitnessPanel, moments: MomentsPanel };
