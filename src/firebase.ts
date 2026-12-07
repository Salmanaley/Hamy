import {initializeApp} from 'firebase/app';
import {
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

export function cleanAuthUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code)
      : '';
  const msg = err instanceof Error ? err.message : '';

  if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
    return 'Username & Password sign-in is not yet enabled in Firebase Console. Enable Email/Password (Authentication > Sign-in method) or continue with Google.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This username is already taken. Please choose another one.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid username or password. Please check and try again.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'For security, please sign out and sign back in before changing your password.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return msg || 'Sign-in failed. Please try again.';
}

export async function registerUsernameAlias(user: User, username: string): Promise<void> {
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/auth/register-alias', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({username}),
    });
    if (!res.ok && res.status === 409) {
      const errBody = (await res.json().catch(() => ({}))) as {error?: string};
      throw new Error(errBody.error || 'This username is already taken by another user.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('taken')) {
      throw err;
    }
  }
}

export async function signInWithUsernamePassword(
  rawUsername: string,
  password: string,
): Promise<User> {
  const cleanUser = cleanAuthUsername(rawUsername);
  if (cleanUser.length < 3) {
    throw new Error('Please enter a valid username.');
  }
  if (!password) {
    throw new Error('Please enter your password.');
  }

  let loginEmail = `${cleanUser}@users.hamy.app`;
  try {
    const resp = await fetch(`/api/auth/resolve?username=${encodeURIComponent(cleanUser)}`);
    if (resp.ok) {
      const data = (await resp.json()) as {loginEmail?: string};
      if (data.loginEmail) {
        loginEmail = data.loginEmail;
      }
    }
  } catch {
    // Fallback to syntheticEmail
  }

  const cred = await signInWithEmailAndPassword(auth, loginEmail, password);
  return cred.user;
}

export async function changeOrSetPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in to your account first.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  if (hasPasswordProvider) {
    if (!currentPassword) {
      throw new Error('Please enter your current password.');
    }
    const cred = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPassword);
  } else {
    const cred = EmailAuthProvider.credential(user.email, newPassword);
    await linkWithCredential(user, cred);
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
