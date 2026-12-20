// HTTP-level checks that need no database: validation, error shape,
// operator-injection rejection, missing auth, Swagger, security headers.
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const app = createApp();

describe('HTTP layer (no DB)', () => {
  it('rejects invalid register input with VALIDATION_ERROR and never echoes the password', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['body.email', 'body.password']));
    expect(JSON.stringify(res.body)).not.toContain('short');
  });

  it('rejects unknown keys', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'a@b.com', password: 'long-enough-pw', isAdmin: true });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('body');
  });

  it('rejects Mongo operator injection in login', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: { $gt: '' }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns INVALID_JSON for a malformed body', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('requires a Bearer token on /me', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    const bad = await request(app).get('/api/auth/me').set('Authorization', 'Bearer garbage');
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_TOKEN');
  });

  it('refresh without a cookie returns REFRESH_TOKEN_MISSING', async () => {
    const res = await request(app).post('/api/auth/refresh');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('REFRESH_TOKEN_MISSING');
  });

  it('logout without a cookie is idempotent (204)', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(204);
  });

  it('unknown routes use the same error shape', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: expect.objectContaining({ code: 'ROUTE_NOT_FOUND', requestId: expect.any(String) }),
    });
  });

  it('serves Swagger UI and the OpenAPI JSON with a bearer scheme', async () => {
    const ui = await request(app).get('/api/docs/');
    expect(ui.status).toBe(200);
    expect(ui.text).toContain('swagger-ui');
    const spec = await request(app).get('/api/docs.json');
    expect(spec.status).toBe(200);
    expect(spec.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
    expect(Object.keys(spec.body.paths)).toEqual(
      expect.arrayContaining(['/api/auth/login', '/api/auth/refresh', '/api/auth/me']),
    );
  });

  it('serves a Swagger init script that is valid JavaScript (no leaked Zod objects)', async () => {
    const res = await request(app).get('/api/docs/swagger-ui-init.js');
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('[native code]');
    // Compiles without running it; throws SyntaxError if the spec embeds functions.
    expect(() => new Function(res.text)).not.toThrow();
  });

  it('OpenAPI spec contains only plain OpenAPI, never Zod internals', async () => {
    const { buildOpenApiDocument } = await import('../../src/config/swagger.js');
    const findLeaks = (node, path = '$', out = []) => {
      if (typeof node === 'function') out.push(path);
      else if (node && typeof node === 'object') {
        if ('_zod' in node || 'def' in node) out.push(path);
        for (const [k, v] of Object.entries(node)) findLeaks(v, `${path}.${k}`, out);
      }
      return out;
    };
    expect(findLeaks(buildOpenApiDocument())).toEqual([]);
  });

  it('every OpenAPI "pattern" is a flag-free regex that Swagger UI can use', async () => {
    const { buildOpenApiDocument } = await import('../../src/config/swagger.js');
    const patterns = [];
    const walk = (node) => {
      if (node && typeof node === 'object') {
        if (typeof node.pattern === 'string') patterns.push(node.pattern);
        Object.values(node).forEach(walk);
      }
    };
    walk(buildOpenApiDocument());
    expect(patterns.length).toBeGreaterThan(0);
    for (const p of patterns) {
      expect(p, `pattern leaked regex flags: ${p}`).not.toMatch(/\/[dgimsuvy]*$/);
      expect(() => new RegExp(p)).not.toThrow();
    }
  });

  it('the documented id pattern accepts real ObjectIds (any case) and rejects bad ones', async () => {
    const { buildOpenApiDocument } = await import('../../src/config/swagger.js');
    const doc = buildOpenApiDocument();
    const idParam = doc.paths['/api/applications/{id}'].get.parameters.find((p) => p.name === 'id');
    const re = new RegExp(idParam.schema.pattern);
    expect(re.test('6b27e24363f9b3b5e4a7c6ea')).toBe(true);
    expect(re.test('6B27E24363F9B3B5E4A7C6EA')).toBe(true);
    expect(re.test('not-an-id')).toBe(false);
    expect(re.test('6b27e24363f9b3b5e4a7c6e')).toBe(false); // 23 chars
  });

  it('sets Helmet headers and CORS for the allowed origin only', async () => {
    const ok = await request(app).get('/api/docs.json').set('Origin', 'http://localhost:3000');
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const evil = await request(app).get('/api/docs.json').set('Origin', 'http://evil.test');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('health reports db down when not connected', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.db).toBe('down');
  });
});