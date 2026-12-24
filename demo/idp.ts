import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const issuer = 'http://127.0.0.1:4201';
const clientId = 'demo-alpha';
const redirectURI = 'http://127.0.0.1:4101/auth/callback';
const {publicKey, privateKey} = await generateKeyPair('RS256');
const jwk = {...await exportJWK(publicKey), kid: 'local-demo-key', alg: 'RS256', use: 'sig'};
type Account = {sub: string; username: string; salt: string; passwordHash: Buffer; role: 'member'};
type AuthRequest = {state: string; nonce: string; codeChallenge: string; expires: number};
const accounts = new Map<string, Account>();
const authRequests = new Map<string, AuthRequest>();
const codes = new Map<string, AuthRequest & {account: Account}>();
const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store'}); res.end(JSON.stringify(body)); };
const redirect = (res: ServerResponse, location: string) => { res.writeHead(302, {location, 'cache-control': 'no-store'}); res.end(); };
async function bodyParams(req: IncomingMessage): Promise<URLSearchParams> {
  let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 10_000) throw new Error('Body too large'); }
  return new URLSearchParams(body);
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', issuer);
  try {
    if (url.pathname === '/health' && req.method === 'GET') return json(res, 200, {issuer});
    if (url.pathname === '/.well-known/openid-configuration' && req.method === 'GET') return json(res, 200, {issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, response_types_supported: ['code'], grant_types_supported: ['authorization_code'], code_challenge_methods_supported: ['S256'], id_token_signing_alg_values_supported: ['RS256']});
    if (url.pathname === '/jwks' && req.method === 'GET') return json(res, 200, {keys: [jwk]});
    if (url.pathname === '/authorize' && req.method === 'GET') {
      if (url.searchParams.get('client_id') !== clientId || url.searchParams.get('redirect_uri') !== redirectURI || url.searchParams.get('response_type') !== 'code' || url.searchParams.get('code_challenge_method') !== 'S256') return json(res, 400, {error: 'invalid_request'});
      const state = url.searchParams.get('state') ?? ''; const nonce = url.searchParams.get('nonce') ?? ''; const codeChallenge = url.searchParams.get('code_challenge') ?? '';
      if (!/^[A-Za-z0-9_-]{20,}$/.test(state) || !/^[A-Za-z0-9_-]{20,}$/.test(nonce) || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) return json(res, 400, {error: 'invalid_request'});
      const requestId = randomBytes(24).toString('base64url');
      authRequests.set(requestId, {state, nonce, codeChallenge, expires: Date.now() + 120_000});
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
      res.end(`<!doctype html><html lang="en"><title>Demo identity provider</title><h1>Demo identity provider</h1><form action="/authenticate" method="post"><input type="hidden" name="requestId" value="${requestId}"><label for="username">Email</label><input id="username" name="username" type="email" required><label for="password">Password</label><input id="password" name="password" type="password" required><button name="mode" value="register">Register</button><button name="mode" value="login">Sign in</button></form></html>`);
      return;
    }
    if (url.pathname === '/authenticate' && req.method === 'POST') {
      const form = await bodyParams(req); const requestId = form.get('requestId') ?? '';
      const auth = authRequests.get(requestId); authRequests.delete(requestId);
      if (!auth || auth.expires < Date.now()) return json(res, 400, {error: 'expired_request'});
      const username = (form.get('username') ?? '').trim().toLowerCase(); const password = form.get('password') ?? '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username) || password.length < 12 || password.length > 200) return json(res, 400, {error: 'invalid_credentials'});
      let account = accounts.get(username);
      if (form.get('mode') === 'register') {
        if (account) return json(res, 409, {error: 'account_exists'});
        const salt = randomBytes(16).toString('hex');
        account = {sub: randomBytes(16).toString('hex'), username, salt, passwordHash: scryptSync(password, salt, 32), role: 'member'};
        accounts.set(username, account);
      } else if (form.get('mode') === 'login') {
        if (!account || !timingSafeEqual(account.passwordHash, scryptSync(password, account.salt, 32))) return json(res, 401, {error: 'invalid_credentials'});
      } else return json(res, 400, {error: 'invalid_mode'});
      const code = randomBytes(32).toString('base64url'); codes.set(code, {...auth, account});
      const callback = new URL(redirectURI); callback.searchParams.set('code', code); callback.searchParams.set('state', auth.state);
      return redirect(res, callback.toString());
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const form = await bodyParams(req); const code = form.get('code') ?? ''; const entry = codes.get(code); codes.delete(code);
      if (!entry || entry.expires < Date.now() || form.get('grant_type') !== 'authorization_code' || form.get('client_id') !== clientId || form.get('redirect_uri') !== redirectURI) return json(res, 400, {error: 'invalid_grant'});
      const verifier = form.get('code_verifier') ?? '';
      if (createHash('sha256').update(verifier).digest('base64url') !== entry.codeChallenge) return json(res, 400, {error: 'invalid_grant'});
      const idToken = await new SignJWT({preferred_username: entry.account.username, role: entry.account.role, nonce: entry.nonce})
        .setProtectedHeader({alg: 'RS256', kid: 'local-demo-key'}).setIssuer(issuer).setAudience(clientId).setSubject(entry.account.sub).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return json(res, 200, {token_type: 'Bearer', id_token: idToken, expires_in: 300});
    }
    return json(res, 404, {error: 'not_found'});
  } catch { return json(res, 400, {error: 'bad_request'}); }
});
server.listen(4201, '127.0.0.1', () => console.log('Demo IdP listening on 4201'));
