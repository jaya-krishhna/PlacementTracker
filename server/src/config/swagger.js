// Builds the OpenAPI document from the registry. Each module's *.openapi.js
// file registers its paths; add new modules to the imports below.
// This file must not import env or the database (scripts/build-openapi.js uses it).
import { OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi';
import { registry } from '../common/openapi/registry.js';
import '../modules/health/health.openapi.js';
import '../modules/auth/auth.openapi.js';
import '../modules/applications/application.openapi.js';
import '../modules/dashboard/dashboard.openapi.js';
import '../modules/gmail/gmail.openapi.js';
import '../modules/senders/sender.openapi.js';
import '../modules/emails/email.openapi.js';

let cached;

export function buildOpenApiDocument() {
  cached ??= new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'Placement Tracker API',
      version: '0.4.0',
      description:
        'Log in with POST /api/auth/login, copy `accessToken`, ' +
        'click **Authorize** and paste it. The refresh cookie is handled by the browser.',
    },
    servers: [{ url: '/' }],
    tags: [{ name: 'Health' }, { name: 'Auth' }, { name: 'Applications' }, { name: 'Dashboard' }, { name: 'Gmail' }, { name: 'Senders' }, { name: 'Emails' }],
  });
  return cached;
}