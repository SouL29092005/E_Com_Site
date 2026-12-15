import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, LockKeyhole, ShoppingBag, Store } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/authContext";
import { ApiError, apiPost } from "@/lib/api";
import { getFirebaseAuth, getFirebaseConfigurationError } from "@/lib/firebase";
import { beginSession } from "@/lib/session";
import type { Account } from "@/lib/types";

type AccountRole = "buyer" | "seller";

function isFirebaseError(error: unknown): error is Error & { code: string } {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("auth/")
  );
}

function getApiDetail(error: unknown): string | null {
  if (
    error instanceof ApiError &&
    error.body &&
    typeof error.body === "object" &&
    "detail" in error.body
  ) {
    return String(error.body.detail);
  }
  return null;
}

function getErrorMessage(error: unknown) {
  const apiDetail = getApiDetail(error);
  if (apiDetail) {
    return apiDetail;
  }
  if (isFirebaseError(error)) {
    if (error.code === "auth/invalid-credential") {
      return "Email or password is incorrect. Check your details and try again.";
    }
    if (error.code === "auth/too-many-requests") {
      return "Too many attempts. Please wait a moment before trying again.";
    }
    if (error.code === "auth/weak-password") {
      return "Choose a stronger password with at least 8 characters.";
    }
    if (error.code === "auth/invalid-email") {
      return "Enter a valid email address.";
    }
    return error.message;
  }
  if (error instanceof Error && error.message.startsWith("Firebase is not configured.")) {
    return error.message;
  }
  if (error instanceof Error && error.message.startsWith("We sent a verification email")) {
    return error.message;
  }
  return "We could not connect to your account. Please try again.";
}

export default function AuthPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const isSignup = location.pathname === "/signup";
  const initialRole = searchParams.get("role") === "seller" ? "seller" : "buyer";
  const [role, setRole] = useState<AccountRole>(initialRole);
  const [displayName, setDisplayName] = useState("");
  const [storeName, setStoreName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");
  const firebaseConfigurationError = getFirebaseConfigurationError();
  const requestedPath = searchParams.get("next");
  const nextPath =
    requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
      ? requestedPath
      : role === "seller" ? "/seller" : "/account";
  const mutation = useMutation({
    mutationFn: async () => {
      const [
        auth,
        {
          createUserWithEmailAndPassword,
          sendEmailVerification,
          signInWithEmailAndPassword,
          updateProfile,
        },
      ] = await Promise.all([getFirebaseAuth(), import("@firebase/auth")]);
      let firebaseUser;
      if (isSignup) {
        try {
          const credential = await createUserWithEmailAndPassword(auth, email, password);
          await updateProfile(credential.user, { displayName });
          firebaseUser = credential.user;
        } catch (error) {
          if (!isFirebaseError(error) || error.code !== "auth/email-already-in-use") {
            throw error;
          }
          firebaseUser = (await signInWithEmailAndPassword(auth, email, password)).user;
        }
      } else {
        firebaseUser = (await signInWithEmailAndPassword(auth, email, password)).user;
      }
      try {
        return await apiPost<Account>("/auth/firebase/session", {
          id_token: await firebaseUser.getIdToken(),
          role,
          ...(isSignup ? {
            display_name: displayName,
            ...(role === "seller" ? { store_name: storeName } : {}),
          } : {}),
        });
      } catch (error) {
        if (
          getApiDetail(error) === "Verify your Firebase email before linking this account" &&
          !firebaseUser.emailVerified
        ) {
          await sendEmailVerification(firebaseUser);
          throw new Error(
            `We sent a verification email to ${firebaseUser.email ?? email}. Verify it, then sign in again to link your existing account.`,
          );
        }
        throw error;
      }
    },
    onSuccess: (user) => {
      beginSession(user);
      setUser(user);
      navigate(nextPath, { replace: true });
    },
    onError: (error) => setFormError(getErrorMessage(error)),
  });

  const changeMode = () => {
    const params = new URLSearchParams({ role, next: nextPath });
    navigate(`${isSignup ? "/login" : "/signup"}?${params.toString()}`);
  };

  return (
    <main className="paper-grain min-h-svh bg-[#F9F8F5] px-5 py-8 text-[#1A1917] sm:px-8 sm:py-12" data-testid="account-access-page">
      <div className="mx-auto max-w-6xl">
        <Link to="/" className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B655B] transition-colors hover:text-[#C85A32]">
          <ArrowLeft className="h-4 w-4" /> Back to the collection
        </Link>
        <div className="mt-8 grid overflow-hidden border border-[#E8E5DC] bg-[#FBFBF9] shadow-sm lg:min-h-[650px] lg:grid-cols-[1.05fr_0.95fr]">
          <section className="relative hidden min-h-[560px] overflow-hidden bg-[#1A1917] p-12 text-[#F9F8F5] lg:flex lg:flex-col lg:justify-between">
            <img
              src="https://images.unsplash.com/photo-1643569556871-91ec60671ed7?auto=format&fit=crop&w=1200&q=85"
              alt="Handmade sculptural ceramic vessel"
              className="absolute inset-0 h-full w-full object-cover opacity-45"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#1A1917]/95 via-[#1A1917]/35 to-[#1A1917]/20" />
            <Link to="/" className="relative z-10 font-display text-2xl tracking-[0.08em]">ATELIER KIN</Link>
            <div className="relative z-10 max-w-md">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#E8A17E]">A slower kind of marketplace</p>
              <h1 className="mt-5 font-display text-5xl leading-tight">Objects made<br /><em>to be kept.</em></h1>
              <p className="mt-5 max-w-sm text-sm leading-7 text-white/75">Shop independent studios or bring your own considered work to a community that values craft.</p>
            </div>
          </section>

          <section className="flex items-center px-6 py-10 sm:px-12 lg:px-14">
            <div className="mx-auto w-full max-w-md">
              <Link to="/" className="font-display text-xl tracking-[0.08em] lg:hidden">ATELIER KIN</Link>
              <p className="mt-8 font-mono text-[10px] uppercase tracking-[0.2em] text-[#C85A32]">
                {isSignup ? "Join the studio" : "Welcome back"}
              </p>
              <h2 className="mt-3 font-display text-4xl leading-tight">
                {isSignup ? "Make room for good things." : "Your studio awaits."}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#6B655B]">
                {isSignup ? "Choose how you would like to take part in the Atelier Kin community." : "Sign in to pick up where you left off."}
              </p>

              <div className="mt-8 grid grid-cols-2 border border-[#D8D3C7] p-1" aria-label="Account type">
                {(["buyer", "seller"] as const).map((accountRole) => {
                  const selected = role === accountRole;
                  const Icon = accountRole === "buyer" ? ShoppingBag : Store;
                  return (
                    <button
                      type="button"
                      key={accountRole}
                      onClick={() => setRole(accountRole)}
                      aria-pressed={selected}
                      className={`flex h-12 items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${selected ? "bg-[#1A1917] text-white" : "text-[#6B655B] hover:bg-[#F3F1EC]"}`}
                    >
                      <Icon className="h-4 w-4" /> {accountRole === "buyer" ? "Shop & buy" : "Sell with us"}
                    </button>
                  );
                })}
              </div>

              {role === "seller" && (
                <p className="mt-4 border-l-2 border-[#C85A32] bg-[#F3F1EC] px-4 py-3 text-xs leading-relaxed text-[#59534B]">
                  Seller access includes your product studio, stock management, paid orders, and fulfillment updates.
                </p>
              )}

              <form
                className="mt-7 space-y-4"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  setFormError("");
                  mutation.mutate();
                }}
                data-testid="account-access-form"
              >
                {isSignup && (
                  <label className="block space-y-2 text-xs text-[#59534B]">
                    {role === "seller" ? "Your name" : "Full name"}
                    <Input required minLength={2} maxLength={120} autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Mina Ito" data-testid="account-name-input" />
                  </label>
                )}
                {isSignup && role === "seller" && (
                  <label className="block space-y-2 text-xs text-[#59534B]">
                    Studio or shop name
                    <Input required minLength={2} maxLength={120} autoComplete="organization" value={storeName} onChange={(event) => setStoreName(event.target.value)} placeholder="Quiet Form Studio" data-testid="account-store-input" />
                  </label>
                )}
                <label className="block space-y-2 text-xs text-[#59534B]">
                  Email address
                  <Input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" data-testid="account-email-input" />
                </label>
                <label className="block space-y-2 text-xs text-[#59534B]">
                  Password
                  <Input required type="password" minLength={isSignup ? 8 : 1} maxLength={128} autoComplete={isSignup ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isSignup ? "At least 8 characters" : "Your password"} data-testid="account-password-input" />
                </label>
                {firebaseConfigurationError && <p role="alert" className="border border-[#E9C0AE] bg-[#FCF1EB] px-4 py-3 text-xs leading-relaxed text-[#9F4728]" data-testid="firebase-config-error">{firebaseConfigurationError}</p>}
                {formError && <p role="alert" className="border border-[#E9C0AE] bg-[#FCF1EB] px-4 py-3 text-sm text-[#9F4728]" data-testid="account-form-error">{formError}</p>}
                <Button type="submit" disabled={mutation.isPending || Boolean(firebaseConfigurationError)} className="mt-2 h-12 w-full rounded-none bg-[#C85A32] font-mono text-[10px] uppercase tracking-[0.16em] text-white hover:bg-[#B34C26]" data-testid="account-submit-button">
                  {mutation.isPending ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
                  {mutation.isPending ? <LockKeyhole className="ml-2 h-4 w-4" /> : <ArrowRight className="ml-2 h-4 w-4" />}
                </Button>
              </form>

              <p className="mt-6 text-center text-sm text-[#6B655B]">
                {isSignup ? "Already have an account?" : "New to Atelier Kin?"}{" "}
                <button type="button" onClick={changeMode} className="font-semibold text-[#C85A32] underline underline-offset-4" data-testid="account-mode-toggle">
                  {isSignup ? "Sign in" : "Create one"}
                </button>
              </p>
              <p className="mt-7 text-center font-mono text-[9px] uppercase tracking-[0.12em] text-[#8C8479]">Private, secure, and made for real studios</p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
