const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const requiredConfigKeys = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
] as const;

export function getFirebaseConfigurationError(): string | null {
  const missing = requiredConfigKeys.filter((key) => {
    const value = import.meta.env[key]?.trim();
    return !value || value.toLowerCase().startsWith("replace_with");
  });
  return missing.length
    ? `Firebase is not configured. Set ${missing.join(", ")} in frontend/.env.local.`
    : null;
}

export async function getFirebaseAuth() {
  const configurationError = getFirebaseConfigurationError();
  if (configurationError) {
    throw new Error(configurationError);
  }
  const [{ getApps, initializeApp }, { getAuth }] = await Promise.all([
    import("@firebase/app"),
    import("@firebase/auth"),
  ]);
  const app = getApps()[0] ?? initializeApp(firebaseConfig);
  return getAuth(app);
}

export async function signOutFirebaseUser() {
  const [{ getApps }, { getAuth, signOut }] = await Promise.all([
    import("@firebase/app"),
    import("@firebase/auth"),
  ]);
  const app = getApps()[0];
  if (app) {
    await signOut(getAuth(app));
  }
}
