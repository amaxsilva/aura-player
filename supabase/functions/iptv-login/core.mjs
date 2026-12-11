export function normalizeServer(value) {
  if (typeof value !== 'string' || value.length > 1000) throw new Error('invalid_server');
  let raw = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) throw new Error('invalid_server');
  if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw;
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('invalid_server');
  u.search = ''; u.hash = '';
  u.pathname = u.pathname.replace(/\/(player_api|get|xmltv)\.php$/i, '').replace(/\/+$/, '');
  return u.origin + (u.pathname === '/' ? '' : u.pathname);
}
export function readCredentials(body) {
  if (!body || typeof body !== 'object') throw new Error('invalid_request');
  const server = normalizeServer(body.server);
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = body.password;
  if (!username || username.length > 256 || typeof password !== 'string' || !password || password.length > 1024) throw new Error('invalid_request');
  return {server, username, password};
}
export async function identityDigest(secret, server, username) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(JSON.stringify([server, username])));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, '0')).join('');
}
