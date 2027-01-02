/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  /** Local dev/e2e only — e.g. http://localhost:9099. Never set in production. */
  readonly VITE_FIREBASE_AUTH_EMULATOR_URL?: string;
  readonly VITE_API_BASE_URL?: string;
  /**
   * Trusted frontend origin for generated invitation links (D0.1 §7).
   * Set per environment (e.g. https://staging.example.com) so links always
   * land on the intended deployment; unset = current origin (local/preview).
   */
  readonly VITE_PUBLIC_APP_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
