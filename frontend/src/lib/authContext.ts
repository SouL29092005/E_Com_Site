import { createContext, useContext } from "react";

import type { Account } from "@/lib/types";

export interface AuthContextValue {
  user: Account | null;
  loading: boolean;
  setUser: (user: Account | null) => void;
}

export const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  setUser: () => undefined,
});

export function useAuth() {
  return useContext(AuthContext);
}
