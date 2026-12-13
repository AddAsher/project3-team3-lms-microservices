# How sign-in works in the LMS (identity-service)

This page explains, without code, how a user signs in, how the other five services know who they are, and what protects the accounts. The details for developers are in [`services/identity-service/README.md`](../../services/identity-service/README.md).

## The short version

- **identity-service is the only service that knows passwords.** It checks the password and hands out a short-lived **access token**: a signed note that says "this is user X, with roles Y, until 10:15".
- **It signs the note with a private key nobody else has.** It publishes the matching **public key** for everyone at `/.well-known/jwks.json`.
- **Every other service checks the signature with the public key.** They never call identity-service per request and never see a password.
- **Access tokens last 15 minutes.** To keep a user signed in, the app swaps a **refresh token** for a new pair. A refresh token works once.

## From login to a request on another service

```mermaid
sequenceDiagram
    participant U as Browser
    participant G as Gateway :8080
    participant I as identity-service
    participant C as course-service
    U->>G: POST /api/v1/auth/login (email, password)
    G->>I: same request
    I->>I: check password (BCrypt), lockout, status
    I-->>U: access token (RS256, 15 min) + refresh token (7 days)
    U->>G: GET /api/v1/courses, Authorization: Bearer <access token>
    G->>C: same request
    C->>I: GET /.well-known/jwks.json (first time, then cached 5 min)
    I-->>C: public key(s), each with a kid
    C->>C: check signature, expiry, issuer, audience; read roles
    C-->>U: 200 with the data
```

Step by step:

1. **Login.** The browser sends email and password. identity-service checks the password against its BCrypt hash.
2. **Token.** If it matches, identity-service builds an access token: who (`sub` = the user's UUID), their `email`, `roles`, `status`, who issued it (`iss = lms-identity`), who it is for (`aud = lms-api`), when it was issued and when it expires (15 minutes later). It signs this with its **private key** (RS256). The token's header carries a `kid`, the name of the key that signed it.
3. **Request elsewhere.** The browser calls course-service (through the gateway) with the token in the `Authorization` header.
4. **JWKS.** course-service looks up the key named by `kid` in identity-service's public key set (JWKS). It fetches the set once and keeps it for 5 minutes.
5. **Check.** course-service checks the signature, that the token hasn't expired, that it was issued by `lms-identity` and that it is meant for `lms-api`. Any failure is a 401.
6. **Decide.** If the token is good, course-service reads the roles from it and applies its own rules (for example "only TRAINER or ADMIN can create a course").

identity-service checks its own tokens the same way (it reads its own JWKS), so every service follows one rule.

## Why RS256 and JWKS instead of P2's shared secret

In P2 there was one application and one secret (HS256): the same secret signed and checked tokens. With six services that would mean **six copies of a secret that can sign tokens**. Anyone who got any copy could make a token saying "I am an admin".

With RS256 there are two keys:

- the **private key** signs. Only identity-service has it, mounted from a secret file, never in Git or in a Docker image;
- the **public key** only checks. Publishing it is safe: it can't create tokens.

So only identity can sign, and everyone can verify. A leaked public key changes nothing. And because each key has a `kid`, we can change the key without downtime: for a while the JWKS lists both the new and the old key, and tokens signed with either are accepted (steps in the README).

## Refresh tokens: rotation and reuse detection

An access token lasts only 15 minutes, so a stolen one is useful only briefly. To keep users signed in for longer, login also returns a **refresh token** (valid 7 days):

- It is a long random value, not a JWT. The database stores only its **SHA-256 hash**, so a database leak doesn't reveal usable refresh tokens.
- **Rotation:** each `POST /auth/refresh` returns a new access token *and a new refresh token*, and the old refresh token stops working. All the refresh tokens from one login form a **family**.
- **Reuse detection:** if an old (already swapped) refresh token is used again, someone has a copy of it: either the real user or a thief is replaying it. We can't tell which, so identity-service **revokes the whole family**, records `REFRESH_TOKEN_REUSE` in the audit log and answers 401. Both parties have to log in again, and only the real user knows the password.
- **Logout** revokes the refresh token. It always answers 204, even for an unknown token.
- New access tokens always carry the user's **current** roles and status from the database, and an inactive user can't refresh at all.

## Lockout

- 5 wrong passwords in a row **lock the account for 15 minutes**.
- While locked, login answers **423 `ACCOUNT_LOCKED`** with a `Retry-After` header (seconds left), and the password is **not even checked**, so guessing during the lock is pointless.
- A correct login resets the counter. An admin reactivating an account also clears a lock.
- An unknown email gets **the same 401** as a wrong password, after the same kind of password check (against a dummy hash), so an attacker can't find out which emails have accounts from the answer or from the response time.
- Every failure and every lock is in the audit log.

## What happens when an admin changes someone's roles

When an admin changes a user's roles or deactivates them, identity-service, in one transaction:

1. updates the user (and its version number);
2. **revokes all of that user's refresh tokens**;
3. writes an audit row (`ROLES_CHANGED` with old and new roles, or `USER_DEACTIVATED` / `USER_ACTIVATED`);
4. queues a `UserRolesChanged` or `UserStatusChanged` event for Kafka.

The user's next refresh fails, so they must log in again, and their new token has the new roles.

**The trade-off inside the services:** an access token the user already holds keeps its old roles **until it expires, at most 15 minutes**. Services trust the token and don't ask identity-service on every request.

**The gateway closes that gap (milestone M3).** It listens to `UserRolesChanged` and `UserStatusChanged` and notes in Redis, per user, "tokens are valid only from the time of this change". From then on the gateway answers a request with an older token with **401 `TOKEN_REVOKED`**, "Your access was changed. Please sign in again." On the dev stack this takes effect in under a second. The user signs in again and gets a token with the new roles. Since every request from the browser goes through the gateway, the 15-minute window is closed for users; it only remains for a call made straight to a service's own port, which isn't reachable from outside in a deployment. How this works, and what happens when Redis or Kafka is down: [`gateway.md`](gateway.md).

**Compared with P2:** P2 loaded the user from the database on every request, so a change applied at once, but every request cost a database read, and in a microservice system that would mean every service calling identity-service (or sharing its database) on every request. The gateway gets the same effect with one fast Redis read per request and no call to identity-service.

## What's audited and what's never logged

**Audited** (a row in `audit_log` and a line on the `AUDIT` logger, with the trace id):

| Action | When |
|---|---|
| `USER_REGISTERED` | sign-up |
| `LOGIN_SUCCESS` | correct login |
| `LOGIN_FAILURE` | with the reason: unknown email, wrong password, locked, inactive |
| `ACCOUNT_LOCKED` | the 5th wrong password |
| `PASSWORD_CHANGED` | with how many other sessions were signed out |
| `ROLES_CHANGED` | old and new roles, and which admin |
| `USER_DEACTIVATED`, `USER_ACTIVATED` | and which admin |
| `REFRESH_TOKEN_REUSE` | a swapped refresh token used again |

**Never logged or returned:** passwords (old or new), password hashes, access tokens, refresh tokens or their hashes. The audit code refuses any detail named like a password, hash, token or secret, and a test runs a whole session (register, login, refresh, change password) and checks the logs for each of those values.
