export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function getCsrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("aikodx_csrf="));
  return match ? decodeURIComponent(match.split("=")[1]) : undefined;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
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

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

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
