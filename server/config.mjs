export function firebaseConfig(env = process.env) {
  const config = JSON.parse(env.FIREBASE_WEB_CONFIG || 'null');
  if (!config || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(config.projectId) ||
      config.authDomain !== config.projectId + '.firebaseapp.com' ||
      typeof config.apiKey !== 'string' || !config.apiKey ||
      typeof config.appId !== 'string' || !config.appId) throw new Error('Firebase web configuration is invalid');
  const { projectId, authDomain, apiKey, appId } = config;
  return { projectId, authDomain, apiKey, appId };
}
