// Aura Player 1.0.3 — cole TODO este arquivo no index.ts da função iptv-login.
// A chave administrativa e IPTV_IDENTITY_SECRET ficam somente nos Secrets.
type Credentials = {server: string; username: string; password: string};
type ApiResult = {status: number; body: any};
type Dependencies = {env: (name: string) => string | undefined; api?: (url: string, init: RequestInit) => Promise<ApiResult>; log?: (stage: string) => void};

export function normalizeServer(value: unknown) {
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
export function readCredentials(body: any) {
  if (!body || typeof body !== 'object') throw new Error('invalid_request');
  const server = normalizeServer(body.server);
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = body.password;
  if (!username || username.length > 256 || typeof password !== 'string' || !password || password.length > 1024) throw new Error('invalid_request');
  return {server, username, password};
}
export async function identityDigest(secret: string, server: string, username: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(JSON.stringify([server, username])));
  return Array.from(new Uint8Array(signature), (b: number) => b.toString(16).padStart(2, '0')).join('');
}


const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json', 'Cache-Control': 'no-store',
};
function reply(status: number, code: string, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({code, ...extra}), {status, headers});
}
// Identity is a credential-bound sync vault, NOT proof of a valid IPTV subscription.
// Domain separation prevents reuse of an old v2 identity or of the rate-limit key.
export async function deriveIdentity(secret: string, c: Credentials) {
  const id = await identityDigest(secret, 'aura-sync-identity-v3', JSON.stringify([c.server, c.username, c.password]));
  const password = await identityDigest(secret, 'aura-sync-password-v3', id);
  return {email: id + '@sync-v3.aura.invalid', password: 'Au3!' + password};
}
export async function jsonApi(url: string, init: RequestInit): Promise<ApiResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {...init, redirect:'error', signal:controller.signal});
    const reader = res.body?.getReader();
    if (!reader) throw new Error('empty_response');
    let bytes = 0; const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const {done, value} = await reader.read(); if (done) break;
        bytes += value.length; if (bytes > 65536) throw new Error('response_too_large');
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    const all = new Uint8Array(bytes); let offset = 0;
    for (const c of chunks) { all.set(c, offset); offset += c.length; }
    return {status:res.status, body:JSON.parse(new TextDecoder().decode(all))};
  } finally { clearTimeout(timer); }
}
async function readBody(req: Request): Promise<Credentials> {
  const reader = req.body?.getReader(); if (!reader) throw new Error('invalid_request');
  const decoder = new TextDecoder(); let text = '', bytes = 0;
  try {
    while (true) {
      const {done, value} = await reader.read(); if (done) break;
      bytes += value.length; if (bytes > 8192) throw new Error('request_too_large');
      text += decoder.decode(value, {stream:true});
    }
    text += decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
  return readCredentials(JSON.parse(text));
}
export async function handler(req: Request, dependencies: Dependencies) {
  if (req.method === 'OPTIONS') return new Response(null, {status:204, headers});
  if (req.method !== 'POST') return reply(405, 'method_not_allowed');
  const env = dependencies.env, api = dependencies.api || jsonApi;
  const base = env('SUPABASE_URL'), service = env('SUPABASE_SERVICE_ROLE_KEY'), secret = env('IPTV_IDENTITY_SECRET');
  if (!base || !service || !secret || secret.length < 32) return reply(503, 'setup_required');
  // Never use an address supplied in the request as an outbound destination.
  let project;
  try { project = new URL(base); if (project.protocol !== 'https:' || project.username || project.password || project.pathname !== '/') throw new Error(); }
  catch { return reply(503, 'setup_required'); }
  const root = project.origin;
  const adminHeaders = {apikey:service, Authorization:'Bearer ' + service, 'Content-Type':'application/json'};
  let c;
  try { c = await readBody(req); }
  catch (error) { const oversized = error instanceof Error && error.message === 'request_too_large'; return reply(oversized ? 413 : 400, oversized ? 'request_too_large' : 'invalid_request'); }
  let stage = 'budget';
  try {
    // Budget is per server + username, NOT password, so guesses share a limit.
    const accountKey = await identityDigest(secret, c.server, c.username);
    const budget = await api(root + '/rest/v1/rpc/aura_login_budget_v2', {method:'POST', headers:adminHeaders, body:JSON.stringify({p_key:accountKey})});
    if (budget.status !== 200) throw new Error('budget');
    if (budget.body !== true) return reply(429, 'try_later');
    const identity = await deriveIdentity(secret, c);
    const token = () => api(root + '/auth/v1/token?grant_type=password', {method:'POST', headers:adminHeaders, body:JSON.stringify(identity)});
    stage = 'auth';
    let result = await token();
    if (result.status === 429) return reply(429, 'try_later');
    if (result.status === 400 && result.body?.error_code === 'invalid_credentials') {
      stage = 'provision_budget';
      const allowed = await api(root + '/rest/v1/rpc/aura_provision_budget_v3', {method:'POST', headers:adminHeaders, body:JSON.stringify({p_key:accountKey})});
      if (allowed.status !== 200) throw new Error('provision_budget');
      if (allowed.body !== true) return reply(429, 'provision_limited');
      stage = 'create';
      const created = await api(root + '/auth/v1/admin/users', {method:'POST', headers:adminHeaders,
        body:JSON.stringify({...identity, email_confirm:true, app_metadata:{aura_sync_version:3}})});
      if (created.status === 429) return reply(429, 'try_later');
      // Concurrent first login on two TVs may create the same identity twice.
      // Only an explicit duplicate is retried; no reset of existing passwords.
      if (![200, 201].includes(created.status) && !(['email_exists','user_already_exists'].includes((created.body?.error_code || created.body?.code)))) throw new Error('create');
      stage = 'auth'; result = await token();
    }
    if (result.status === 429) return reply(429, 'try_later');
    const s = result.body;
    if (result.status !== 200 || !s?.access_token || !s.refresh_token || !s.user?.id || s.user.email !== identity.email) throw new Error('auth');
    return new Response(JSON.stringify({access_token:s.access_token, refresh_token:s.refresh_token,
      expires_in:s.expires_in, token_type:'bearer', identity_version:3, user:{id:s.user.id}}), {status:200, headers});
  } catch {
    // Only a fixed stage label is logged. No request, URL, credentials or tokens.
    if (dependencies.log) dependencies.log(stage);
    return reply(503, 'login_unavailable', {diagnostic:'sync_v3_' + stage});
  }
}

Deno.serve((req: Request) => handler(req, {
  env: (name: string) => Deno.env.get(name),
  log: (stage: string) => console.warn('[iptv-login] sync_v3_' + stage),
}));
