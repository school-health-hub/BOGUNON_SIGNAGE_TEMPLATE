import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';

const projectId = 'demo-signage-example';
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
  throw new Error('Expected a local Firestore Emulator');
}
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const test = await initializeTestEnvironment({ projectId, firestore: { rules } });
try {
  await test.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'admins/approved'), { active: true, verifiedEmail: 'admin@example.test' });
    await setDoc(doc(db, 'admins/disabled'), { active: false, verifiedEmail: 'admin@example.test' });
    for (const path of ['devices/example', 'devices/example/dispatches/example', 'schoolSettings/display', 'signageTransfers/example', 'devicePairings/example', 'devicePairingCodes/123456', 'devicePairingLimits/example']) {
      await setDoc(doc(db, path), { fixture: true });
    }
  });
  const claims = { email: 'admin@example.test', email_verified: true, firebase: { sign_in_provider: 'google.com' } };
  const approved = test.authenticatedContext('approved', claims).firestore();
  assert.equal((await assertSucceeds(getDoc(doc(approved, 'admins/approved')))).data().active, true);
  for (const [uid, token] of [
    ['unapproved', claims], ['disabled', claims],
    ['approved', { ...claims, email_verified: false }],
    ['approved', { ...claims, email: 'other@example.test' }],
    ['approved', { ...claims, firebase: { sign_in_provider: 'password' } }],
  ]) {
    const db = test.authenticatedContext(uid, token).firestore();
    await assertFails(getDoc(doc(db, 'admins', 'approved')));
    if (uid === 'disabled') await assertFails(getDoc(doc(db, 'admins', 'disabled')));
  }
  await assertFails(getDoc(doc(test.unauthenticatedContext().firestore(), 'admins/approved')));
  await assertFails(getDocs(collection(approved, 'admins')));
  await assertFails(setDoc(doc(approved, 'admins/approved'), { active: false }));
  for (const path of ['devices/example', 'devices/example/dispatches/example', 'schoolSettings/display', 'signageTransfers/example', 'devicePairings/example', 'devicePairingCodes/123456', 'devicePairingLimits/example']) {
    await assertFails(getDoc(doc(approved, path)));
    await assertFails(setDoc(doc(approved, path), { active: true }));
  }
  const second = await initializeTestEnvironment({ projectId: 'demo-signage-second', firestore: { rules } });
  try {
    const other = second.authenticatedContext('approved', claims).firestore();
    await assertFails(getDoc(doc(other, 'admins/approved')));
    await assertFails(setDoc(doc(other, 'admins/approved'), { active: true, verifiedEmail: claims.email }));
  } finally { await second.cleanup(); }
  console.log('PASS: Firestore Emulator administrator and server-only collection rules');
} finally {
  await test.clearFirestore();
  await test.cleanup();
}
