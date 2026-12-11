import { handler } from './handler.mjs';
Deno.serve((req: Request) => handler(req, {
  env: (name: string) => Deno.env.get(name),
  log: (stage: string) => console.warn('[iptv-login] sync_v3_' + stage),
}));
