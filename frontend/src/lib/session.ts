// Session boundary: auth is an httpOnly cookie the backend owns; the frontend's one
// duty is wiping the react-query cache so one account's data never renders for the next.
import { queryClient } from "./queryClient";
import { apiPost } from "./api";
import { signOutFirebaseUser } from "./firebase";
import type { Account } from "./types";

// Call after every successful login/signup.
export function beginSession(user: Account): void {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== "auth",
  });
  queryClient.setQueryData(["auth", "me"], user);
}

// Call from every sign-out control; the hard redirect resets all in-memory state.
export async function endSession(redirectTo: string = "/login"): Promise<void> {
  try {
    await apiPost("/auth/logout");
  } finally {
    try {
      await signOutFirebaseUser();
    } finally {
      queryClient.clear();
      window.location.assign(redirectTo);
    }
  }
}
