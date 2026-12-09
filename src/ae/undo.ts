import { ae } from "./host";

export async function inUndoGroup<T>(name: string, work: () => T | Promise<T>): Promise<T> {
  ae.app.beginUndoGroup(name);
  try {
    return await work();
  } finally {
    ae.app.endUndoGroup();
  }
}
