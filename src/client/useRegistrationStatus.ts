import { useEffect, useState } from "react";
import type { RegistrationStatus } from "../shared/types";
import { api } from "./api";

/** Read the public registration policy once per page. */
export function useRegistrationStatus(): RegistrationStatus | null {
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    api<{ registration: RegistrationStatus }>("/api/auth/config")
      .then((result) => {
        if (!cancelled) setStatus(result.registration);
      })
      .catch(() => {
        // The sign-in or join form will surface a server error if needed.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return status;
}
