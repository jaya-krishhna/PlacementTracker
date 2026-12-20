# Placement Tracker API: Phase 1 (foundation and authentication)

Node 20.6+ (uses `--env-file`), Express 5, Mongoose 9, Zod 4, Vitest.

## 1. Install

```bash
cd server
npm install
```

## 2. Create the dedicated MongoDB user (one time)

Replace `mongo` with your Docker Compose service name. You will be prompted for
the root password, then for the new app user's password.

```bash
docker compose exec -it mongo mongosh -u "$MONGO_ROOT_USER" -p --authenticationDatabase admin --eval '
db.getSiblingDB("placement_tracker").createUser({
  user: "pt_app",
  pwd: passwordPrompt(),
  roles: [
    { role: "readWrite", db: "placement_tracker" },
    { role: "readWrite", db: "placement_tracker_test" }
  ]
})'
```

The second role is only needed if you run the integration tests against Docker
(step 5, option B). Drop it if you don't.

## 3. Configure `.env`

```bash
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # run twice
```

Fill in `MONGODB_URI` (with the pt_app password, URL-encoded), `JWT_ACCESS_SECRET` and
`JWT_REFRESH_SECRET`. The server exits with a list of the bad variable names if anything is wrong.

## 4. Run

```bash
npm run dev      # watch mode
npm start        # plain
npm run build    # generates openapi.json from the Zod schemas (no DB needed)
```

- Health: http://localhost:8080/health
- Swagger UI: http://localhost:8080/api/docs
- OpenAPI JSON: http://localhost:8080/api/docs.json

## 5. Tests

```bash
npm test
```

- `tests/unit`: env, password hashing, token issue/verify, plus HTTP-level checks (no DB).
- `tests/integration/auth.flow.test.js`: the full flow against a real MongoDB.
  - **Option A (default):** an in-memory MongoDB. The first run downloads a mongod binary (~100 MB).
  - **Option B:** your Docker MongoDB, using a separate test DB that is **dropped** afterwards:
    ```bash
    MONGO_TEST_URI="mongodb://pt_app:<pw>@127.0.0.1:27017/placement_tracker_test?authSource=placement_tracker" npm test
    ```

## 6. Verify the definition of done in Swagger

1. `POST /api/auth/register` with `{ "email": "you@example.com", "password": "correct-horse-battery" }` returns **201**.
2. `POST /api/auth/login` with the same body returns **200** with `accessToken`. The browser stores the `pt_refresh` cookie (DevTools, Application tab, Cookies: HttpOnly, SameSite=Strict, Path=/api/auth).
3. Click **Authorize**, paste the `accessToken` (without "Bearer"), then `GET /api/auth/me` returns **200**.
4. `POST /api/auth/refresh` returns **200** with a new access token. The cookie value changes.
5. Old token rejected: in DevTools, copy the cookie value *before* step 4, then run
   `curl -i -X POST http://localhost:8080/api/auth/refresh -H "Cookie: pt_refresh=<OLD>"`
   You get **401 REFRESH_TOKEN_REUSED**. Run refresh again in Swagger: it is also **401**, because the whole family was revoked.
6. Log in again, then `POST /api/auth/logout-all` returns **204**. `GET /api/auth/me` with the old token returns **401 TOKEN_REVOKED**.
7. Rate limit: log in with a wrong password 11 times. The 11th call returns **429 RATE_LIMITED** with a `Retry-After` header.
8. In mongosh, `db.refresh_tokens.find()` shows only 64-char hex `tokenHash` values, never the token. `db.users.find()` shows `$argon2id$...` hashes.

## Error shape

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request",
             "details": [{ "path": "body.email", "message": "Invalid email address" }],
             "requestId": "..." } }
```
