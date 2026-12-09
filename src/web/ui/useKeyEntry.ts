import { useState } from "react";
import { useController } from "./store";

export function useKeyEntry(onSaved?: () => void) {
  const controller = useController();
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (value: string) => {
    setKey(value);
    setError(null);
  };

  const save = async () => {
    const value = key.trim();
    if (!value || checking) return;
    setChecking(true);
    setError(null);
    const failure = await controller.saveVerifiedApiKey(value);
    setChecking(false);
    setError(failure);
    if (!failure) onSaved?.();
  };

  return { key, change, checking, error, save };
}
