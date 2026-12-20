// Constants that do NOT depend on environment variables, so they can be used
// by schemas and the OpenAPI build without a .env file.
export const passwordPolicy = Object.freeze({ minLength: 8, maxLength: 128 });

export const REFRESH_COOKIE_NAME = 'pt_refresh';
