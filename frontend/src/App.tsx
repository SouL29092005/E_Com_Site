import type { ReactNode } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/lib/auth";
import { useAuth } from "@/lib/authContext";
import AccountPage from "@/pages/AccountPage";
import AuthPage from "@/pages/AuthPage";
import Home from "@/pages/Home";
import SellerDashboard from "@/pages/SellerDashboard";
import type { Account } from "@/lib/types";

function ProtectedRoute({ role, children }: { role: Account["role"]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <main className="grid min-h-svh place-items-center bg-[#F9F8F5] font-mono text-xs uppercase tracking-[0.14em] text-[#8C8479]">Opening your studio…</main>;
  }
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?role=${role}&next=${encodeURIComponent(next)}`} replace />;
  }
  if (user.role !== role) {
    return <Navigate to={user.role === "seller" ? "/seller" : "/account"} replace />;
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/checkout" element={<Home />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/signup" element={<AuthPage />} />
        <Route path="/account" element={<ProtectedRoute role="buyer"><AccountPage /></ProtectedRoute>} />
        <Route path="/seller" element={<ProtectedRoute role="seller"><SellerDashboard /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster richColors />
    </AuthProvider>
  );
}
