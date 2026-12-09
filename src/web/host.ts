import type { HostEvent, HostMethod, HostParams, HostRequest, HostResponse, HostResult } from "../shared/protocol";

interface UxpHost {
  postMessage(message: HostRequest): void;
}

const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
const eventListeners = new Set<(event: HostEvent) => void>();
let nextId = 1;

window.addEventListener("message", (event: MessageEvent) => {
  const message = event.data as HostResponse | HostEvent | null;
  if (!message) return;
  if (message.kind === "event") {
    for (const listener of eventListeners) listener(message);
    return;
  }
  if (message.kind !== "response") return;
  const waiting = pending.get(message.id);
  if (!waiting) return;
  pending.delete(message.id);
  if (message.ok) waiting.resolve(message.result);
  else waiting.reject(new Error(message.error));
});

export function callHost<M extends HostMethod>(method: M, ...params: HostParams<M> extends undefined ? [] : [HostParams<M>]): Promise<Awaited<HostResult<M>>> {
  const host = (window as unknown as { uxpHost?: UxpHost }).uxpHost;
  if (!host) return Promise.reject(new Error("The plugin host is not available."));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    host.postMessage({ kind: "request", id, method, params: params[0] ?? null });
  });
}

export function onHostEvent(listener: (event: HostEvent) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}
