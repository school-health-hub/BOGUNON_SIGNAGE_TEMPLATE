import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createApi } from './api.mjs';
import { firebaseConfig } from './config.mjs';

export function createRuntime(env = process.env) {
  const { projectId } = firebaseConfig(env);
  const emulator = projectId.startsWith('demo-') && !env.VERCEL;
  if (!emulator && (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST)) {
    throw new Error('Emulator routing is unavailable in production');
  }
  let credential = applicationDefault();
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    if (account.project_id !== projectId) throw new Error('Firebase projects do not match');
    credential = cert(account);
  } else if (!emulator) {
    throw new Error('Firebase service account is required');
  }
  const app = initializeApp({ projectId, credential });
  return createApi({ db: getFirestore(app), auth: getAuth(app), origins: new Set() });
}
