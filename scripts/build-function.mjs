import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
let s=await readFile(new URL('supabase/functions/iptv-login/core.mjs',root),'utf8');
s+='\n'+(await readFile(new URL('supabase/functions/iptv-login/handler.mjs',root),'utf8')).replace("import { readCredentials, identityDigest } from './core.mjs';\n",'');
s+='\n'+(await readFile(new URL('supabase/functions/iptv-login/index.ts',root),'utf8')).replace("import { handler } from './handler.mjs';\n",'');
const changes=[
 ['normalizeServer(value)', 'normalizeServer(value: unknown)'],
 ['readCredentials(body)', 'readCredentials(body: any)'],
 ['identityDigest(secret, server, username)', 'identityDigest(secret: string, server: string, username: string)'],
 ['reply(status, code, extra = {})', 'reply(status: number, code: string, extra: Record<string, unknown> = {})'],
 ['deriveIdentity(secret, c)', 'deriveIdentity(secret: string, c: Credentials)'],
 ['jsonApi(url, init)', 'jsonApi(url: string, init: RequestInit): Promise<ApiResult>'],
 ['const chunks = [];', 'const chunks: Uint8Array[] = [];'],
 ['readBody(req)', 'readBody(req: Request): Promise<Credentials>'],
 ['handler(req, dependencies)', 'handler(req: Request, dependencies: Dependencies)'],
 ['b => b.toString', '(b: number) => b.toString'],
];
for(const [a,b] of changes) {if(!s.includes(a))throw Error('Missing build anchor: '+a);s=s.replace(a,b);}
const types=`// Aura Player 1.0.3 — cole TODO este arquivo no index.ts da função iptv-login.\n// A chave administrativa e IPTV_IDENTITY_SECRET ficam somente nos Secrets.\ntype Credentials = {server: string; username: string; password: string};\ntype ApiResult = {status: number; body: any};\ntype Dependencies = {env: (name: string) => string | undefined; api?: (url: string, init: RequestInit) => Promise<ApiResult>; log?: (stage: string) => void};\n\n`;
await writeFile(new URL('FUNCAO_PARA_COLAR.ts',root),types+s);
