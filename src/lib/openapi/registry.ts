import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';

export const openApiRegistry = new OpenAPIRegistry();

openApiRegistry.registerComponent('securitySchemes', 'sessionAuth', {
  type: 'apiKey',
  in: 'cookie',
  name: 'better-auth.session_token',
  description: 'Session cookie issued by Better Auth after OAuth login',
});

openApiRegistry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'API Key',
  description: 'Bearer token for APISIX-proxied API routes',
});

openApiRegistry.registerComponent('securitySchemes', 'explorerToken', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: "An access token Authentik issued to the Cosmos Explorer's own OAuth2 client (RS256), sent by the explorer's server",
});
