import { ApiClient, ApiError, createEndpoints } from "@peopleos/api-client";

export const SESSION_EXPIRED_EVENT = "peopleos:session-expired";

const client = new ApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1",
  mode: "web",
  onSessionExpired: () => {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  },
});

export const api = createEndpoints(client);
export { ApiError };

/** Human-readable message for any thrown value, for toasts. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
