import type { HostEvent, HostRequest, HostResponse } from "../shared/protocol";
import { installPolyfills } from "../util/polyfills";
import { handlers } from "./handlers";
import { prepareUi } from "./ui-files";
import { errorMessage } from "../util/error";

installPolyfills();

const uxp = require("uxp");

interface WebViewElement extends HTMLElement {
  src: string;
  postMessage(message: HostResponse | HostEvent): void;
}

const webview = document.getElementById("ui") as WebViewElement;

async function respond(request: HostRequest): Promise<HostResponse> {
  try {
    const handler = handlers[request.method] as (params: unknown) => unknown;
    const result = await handler(request.params);
    return { kind: "response", id: request.id, ok: true, result: result ?? null };
  } catch (error) {
    return { kind: "response", id: request.id, ok: false, error: errorMessage(error) };
  }
}

window.addEventListener("message", (event: MessageEvent) => {
  const request = event.data as HostRequest | null;
  if (!request || request.kind !== "request") return;
  void respond(request).then((response) => webview.postMessage(response));
});

uxp.entrypoints.setup({
  panels: {
    main: {
      show() {
        webview.postMessage({ kind: "event", name: "panel_shown" });
      },
    },
  },
});

void prepareUi()
  .catch((error: unknown) => {
    console.error("EXPRESSIVE could not prepare the panel files; attachment previews are unavailable.", error);
    return "plugin:/ui/index.html";
  })
  .then((url) => {
    webview.src = url;
  });
