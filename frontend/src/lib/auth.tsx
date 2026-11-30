import { useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { apiGet } from "@/lib/api";
import { AuthContext, type AuthContextValue } from "@/lib/authContext";
import type { Account } from "@/lib/types";

const SESSION_QUERY_KEY = ["auth", "me"] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const sessionQuery = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: () => apiGet<Account>("/auth/me"),
    retry: false,
    staleTime: 60_000,
  });
  const value = useMemo<AuthContextValue>(
    () => ({
      user: sessionQuery.data ?? null,
      loading: sessionQuery.isLoading,
      setUser: (user) => {
        queryClient.setQueryData(SESSION_QUERY_KEY, user ?? undefined);
      },
    }),
    [queryClient, sessionQuery.data, sessionQuery.isLoading],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
