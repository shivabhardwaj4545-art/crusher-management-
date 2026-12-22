export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function getCsrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("aikodx_csrf="));
  return match ? decodeURIComponent(match.split("=")[1]) : undefined;
}

let inFlightRefresh: Promise<boolean> | null = null;

/**
 * Renews the short-lived access cookie using the 7-day refresh cookie.
 * Concurrent callers share one request because refresh tokens rotate on use.
 */
export async function refreshSessionOnce(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      const headers = new Headers();
      const csrf = getCsrfToken();
      if (csrf) {
        headers.set("X-CSRF-Token", csrf);
      }
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers,
        credentials: "include",
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

function buildRequestHeaders(
  method: string,
  options: RequestInit
): Headers {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) {
      headers.set("X-CSRF-Token", csrf);
    }
  }
  return headers;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();

  let res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: buildRequestHeaders(method, options),
    credentials: "include",
  });

  const canAttemptRefresh =
    res.status === 401 &&
    !path.startsWith("/api/v1/auth/login") &&
    !path.startsWith("/api/v1/auth/refresh");

  if (canAttemptRefresh) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      res = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: buildRequestHeaders(method, options),
        credentials: "include",
      });
    }
  }

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.message === "string") errMsg = body.message;
      else if (Array.isArray(body?.message))
        errMsg = body.message.join(", ");
      else if (typeof body?.message?.message === "string")
        errMsg = body.message.message;
      else if (Array.isArray(body?.message?.message))
        errMsg = body.message.message.join(", ");
    } catch {
      // Ignore parse error
    }
    throw new Error(errMsg);
  }

  return res.json() as Promise<T>;
}
