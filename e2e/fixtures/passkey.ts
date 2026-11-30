// Chromium's virtual authenticator over CDP — A-126's technique
// (tests/auth/browser.ts), on the product's own pages. A passkey cannot be
// typed, so the authenticator is the only way a test holds one (A-170); its
// credential is exported to e2e/.auth/ so a later local run signs in with it.
import type { BrowserContext, CDPSession, Page } from "@playwright/test";

/** A WebAuthn credential as CDP's `WebAuthn.getCredentials` answers it and `WebAuthn.addCredential` takes it. */
export interface SavedCredential {
  credentialId: string;
  isResidentCredential: boolean;
  rpId?: string;
  privateKey: string;
  userHandle?: string;
  signCount: number;
}

export interface Authenticator {
  page: Page;
  credentials(): Promise<SavedCredential[]>;
  add(credential: SavedCredential): Promise<void>;
}

/** A page in `context` with a platform authenticator that holds resident keys and verifies the user without a prompt. */
export async function withAuthenticator(context: BrowserContext): Promise<Authenticator> {
  const page = await context.newPage();
  const cdp: CDPSession = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    page,
    credentials: async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials as SavedCredential[],
    add: async (credential) => {
      await cdp.send("WebAuthn.addCredential", { authenticatorId, credential });
    },
  };
}
