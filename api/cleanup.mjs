import { createHash, timingSafeEqual } from 'node:crypto';
import { getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createRuntime } from '../server/runtime.mjs';

const hash = (text) => createHash('sha256').update(text).digest();

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (request.method !== 'GET' || !secret ||
      !timingSafeEqual(hash(request.headers.authorization || ''), hash('Bearer ' + secret))) {
    response.writeHead(401).end();
    return;
  }
  try {
    if (!getApps().length) createRuntime();
    const db = getFirestore();
    const cutoff = Date.now();
    for (const name of ['signageTransfers', 'devicePairings', 'devicePairingCodes', 'devicePairingLimits', 'deviceCodes']) {
      const collection = db.collection(name);
      while (true) {
        const expired = await collection.where('expiresAt', '<=', cutoff).limit(200).select().get();
        if (expired.empty) break;
        if (name === 'signageTransfers' || name === 'deviceCodes') {
          const batch = db.batch();
          for (const { ref } of expired.docs) batch.delete(ref);
          await batch.commit();
          continue;
        }
        // Pairing records use reusable keys and could have been renewed.
        await db.runTransaction(async (tx) => {
          const snapshots = await Promise.all(expired.docs.map(({ ref }) => tx.get(ref)));
          snapshots.forEach((snapshot, index) => {
            if (snapshot.data()?.expiresAt <= cutoff) tx.delete(expired.docs[index].ref);
          });
        });
      }
    }
    response.writeHead(204).end();
  } catch {
    response.writeHead(503).end();
  }
}
