import { createRoot } from "react-dom/client";
import { Controller } from "./controller";
import { App } from "./ui/App";
import { ControllerContext } from "./ui/store";

const controller = new Controller();

for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (event) => {
    const onTextBox = event.target instanceof Element && event.target.closest("textarea, input") !== null;
    if (event.dataTransfer?.types.includes("Files") && !onTextBox) event.preventDefault();
  });
}

createRoot(document.getElementById("root")!).render(
  <ControllerContext.Provider value={controller}>
    <App />
  </ControllerContext.Provider>,
);

void controller.init();
