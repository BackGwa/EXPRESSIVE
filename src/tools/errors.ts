export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
  }
}

export interface ToolErrorPayload {
  code: string;
  message: string;
  hint?: string;
}

export function toErrorPayload(error: unknown): ToolErrorPayload {
  if (error instanceof ToolError) {
    return { code: error.code, message: error.message, ...(error.hint ? { hint: error.hint } : {}) };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: "after_effects_error", message };
}
