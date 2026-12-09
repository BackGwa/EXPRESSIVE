import { createRoot } from "react-dom/client";
import { Controller } from "./controller";
import { App } from "./ui/App";
import { ControllerContext } from "./ui/store";

const controller = new Controller();

createRoot(document.getElementById("root")!).render(
  <ControllerContext.Provider value={controller}>
    <App />
  </ControllerContext.Provider>,
);

void controller.init();
