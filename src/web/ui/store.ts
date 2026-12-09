import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { AgentState } from "../../agent/agent";
import type { AppState, Controller } from "../controller";
import { translator, type Translate } from "../../i18n";

export const ControllerContext = createContext<Controller | null>(null);

export function useController(): Controller {
  const controller = useContext(ControllerContext);
  if (!controller) throw new Error("ControllerContext is missing.");
  return controller;
}

export function useAppState(): AppState {
  const controller = useController();
  return useSyncExternalStore(controller.subscribe, controller.getState);
}

export function useAgentState(): AgentState {
  const controller = useController();
  return useSyncExternalStore(controller.agent.subscribe, controller.agent.getState);
}

export function useT(): Translate {
  const controller = useController();
  const language = useSyncExternalStore(controller.subscribe, () => controller.getState().language);
  return useMemo(() => translator(language), [language]);
}
