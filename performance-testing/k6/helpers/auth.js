import http from 'k6/http';

export function loginUser(baseUrl, email, password, extraHeaders = {}) {
  const res = http.post(
    `${baseUrl}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json', ...extraHeaders }, tags: { op: 'auth_login' } }
  );
  if (res.status === 200) {
    try {
      const body = res.json();
      return body.token || body.data?.token || null;
    } catch {
      return null;
    }
  }
  console.error(`loginUser failed email=${email} status=${res.status}`);
  return null;
}

export function loginPlatformOwner(baseUrl, email, password) {
  const res = http.post(
    `${baseUrl}/api/platform/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' }, tags: { op: 'platform_login' } }
  );
  if (res.status === 200) {
    try {
      const body = res.json();
      return body.token || body.data?.token || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function buildSessionPool(baseUrl, manifest) {
  const maxAdmins = Math.min(manifest.tenants.length, Number(__ENV.ADMIN_SESSIONS || 10));
  const maxTrainers = Math.min(manifest.trainers.length, Number(__ENV.TRAINER_SESSIONS || 5));
  const maxClients = Math.min(manifest.clients.length, Number(__ENV.CLIENT_SESSIONS || 10));

  const platformToken = loginPlatformOwner(baseUrl, manifest.platformOwner.email, manifest.platformOwner.password);
  const adminSessions = [];
  for (let i = 0; i < maxAdmins; i++) {
    const t = manifest.tenants[i];
    const token = loginUser(baseUrl, t.adminEmail, t.password);
    if (token) adminSessions.push({ ...t, token });
  }
  const trainerSessions = [];
  for (let i = 0; i < maxTrainers; i++) {
    const tr = manifest.trainers[i];
    const token = loginUser(baseUrl, tr.email, tr.password);
    if (token) trainerSessions.push({ ...tr, token });
  }
  const clientSessions = [];
  for (let i = 0; i < maxClients; i++) {
    const cl = manifest.clients[i];
    const token = loginUser(baseUrl, cl.email, cl.password);
    if (token) clientSessions.push({ ...cl, token });
  }
  if (!platformToken || !adminSessions.length || !trainerSessions.length || !clientSessions.length) {
    throw new Error(`Session pool incomplete: platform=${!!platformToken} admin=${adminSessions.length} trainer=${trainerSessions.length} client=${clientSessions.length}`);
  }
  return { platformToken, adminSessions, trainerSessions, clientSessions, devices: manifest.devices };
}
