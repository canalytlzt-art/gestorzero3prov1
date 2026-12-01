/**
 * SOMENTE PRÉVIA LOCAL (VITE_ZERO3_DEMO=1, `vite serve`): substitui @clerk/react por um
 * usuário fictício já autenticado, para visualizar o Gestor sem chaves Clerk.
 * Nunca entra no build de produção (alias aplicado apenas no servidor de prévia).
 */
import type { ReactNode } from 'react';

const demoUser = {
  id: 'demo-user',
  firstName: 'Demo',
  lastName: 'Zero3',
  fullName: 'Usuário Demo',
  primaryEmailAddress: { emailAddress: 'demo@exemplo.invalid' },
  emailAddresses: [{ emailAddress: 'demo@exemplo.invalid' }],
};

export function ClerkProvider({ children }: { children?: ReactNode; [key: string]: unknown }) {
  return <>{children}</>;
}

export function Show({ when, children }: { when: unknown; children?: ReactNode }) {
  return when === 'signed-in' ? <>{children}</> : null;
}

function Unavailable({ label }: { label: string }) {
  return <p style={{ padding: 24, textAlign: 'center' }}>{label} indisponível na prévia local (sem Clerk).</p>;
}
export const SignIn = (_: Record<string, unknown>) => <Unavailable label="Login" />;
export const SignUp = (_: Record<string, unknown>) => <Unavailable label="Cadastro" />;

export function useUser() {
  return { isLoaded: true, isSignedIn: true, user: demoUser };
}

export function useAuth() {
  return { isLoaded: true, isSignedIn: true, userId: demoUser.id, getToken: async () => null };
}

export function useClerk() {
  return {
    signOut: async (opts?: { redirectUrl?: string }) => {
      window.location.assign(opts?.redirectUrl || '/');
    },
    addListener: (callback: (state: { user: typeof demoUser }) => void) => {
      callback({ user: demoUser });
      return () => undefined;
    },
  };
}
