# How the gateway protects the LMS (api-gateway)

This page explains, without code, what the gateway checks before a request reaches a service, and why. It goes with
[`identity.md`](identity.md) (how sign-in and tokens work). The details for developers are in
[`platform/api-gateway/README.md`](../../platform/api-gateway/README.md); the decisions are in
[`ASSUMPTIONS.md`](../ASSUMPTIONS.md) D-17.

## The short version

- **Every request goes through the gateway** (port 8080). It is the front door of the LMS.
- **No valid token, no entry.** Apart from signing up and signing in, every request needs an access token from
  identity-service. The gateway checks the signature, the expiry and who issued it. A bad token is turned away
  before any service sees it.
- **Wrong role, no entry.** A list of rules says who may call what: only trainers and admins create courses, only
  admins use the admin pages. A learner asking for the admin pages gets "access denied" from the gateway.
- **Not too fast.** One user can make 100 requests a minute; one computer can try to sign in 20 times a minute.
  Above that the answer is "too many requests, try again in N seconds".
- **A role change takes effect at once.** When an admin changes someone's roles or deactivates them, that person's
  old tokens stop working at the gateway within a second or two. They sign in again and get the new roles.
- **The services still check too.** Each service checks the token again and applies its own detailed rules
  ("is this trainer the owner of this course?"). The gateway is the first lock, not the only one.
- **Browser security headers on every answer.** They tell a browser not to run or frame an API answer, not to
  leak the page address to other sites and not to offer the camera, microphone or location. Details:
  [`hardening.md`](hardening.md).

## What happens to one request

```mermaid
flowchart LR
    U[Browser] --> G{Public path?<br/>sign-in, sign-up,<br/>health}
    G -- yes --> L
    G -- no --> T{Valid token?}
    T -- no --> E401[401 UNAUTHORIZED<br/>or INVALID_TOKEN]
    T -- yes --> R{Issued before the<br/>last role change?}
    R -- yes --> E401R[401 TOKEN_REVOKED]
    R -- no --> A{Role allowed<br/>for this path?}
    A -- no --> E403[403 FORBIDDEN]
    A -- yes --> L{Under the<br/>rate limit?}
    L -- no --> E429[429 RATE_LIMITED<br/>Retry-After]
    L -- yes --> S[Service]
```

Every "no" from the gateway carries the header **`X-Rejected-By: api-gateway`**. A "no" from a service doesn't. So
when the frontend gets a 403 it can tell whether the gateway's rules or the service's own rules said no, and the
team can tell where to look.

## Checking the token

The token is a signed note from identity-service: "this is user X, with roles Y, valid until 10:15". The gateway checks
it with identity-service's **public key**, which it downloads once and keeps for 5 minutes. So:

- the gateway doesn't call identity-service on every request;
- if identity-service is down for a moment, tokens are still checked with the saved key;
- if identity-service has been down for more than 5 minutes **and** the gateway needs the key again, it answers
  **503 "Sign-in can't be checked right now"** rather than letting unchecked tokens through.

The gateway also removes any `X-User-Id` or `X-User-Roles` header a client sends and sets them itself from the
token. A learner can't become an admin by adding `X-User-Roles: ADMIN` to a request.

## Checking the role

The rules are a list in the gateway's config, read from top to bottom; the first rule that matches decides. For example:

| Request | Who may |
|---|---|
| `POST /api/v1/auth/login` | anyone (no token) |
| `GET /api/v1/courses` | anyone signed in |
| `POST /api/v1/courses` | TRAINER or ADMIN |
| anything under `/api/v1/admin/` | ADMIN |
| `POST /api/v1/courses/{id}/enrolments` | LEARNER |

The full list follows the role matrix in the design document (HLD §4.9). Adding a rule is a config change plus four
lines in a test file, one for each kind of caller. A test runs every rule against an anonymous caller, a learner, a
trainer and an admin, so nobody can add a rule and forget to test it.

The gateway's rules are **coarse on purpose**: "is this a trainer?". The fine rules, "is this trainer the owner of this
course?", "is this learner enrolled?", stay in the service that owns the data.

## Rate limits

| Who | Limit | Why |
|---|---|---|
| each signed-in user | 100 requests a minute, across all pages | one user (or a stolen token) can't slow everyone down |
| each computer (IP address), sign-in pages only | 20 a minute | slows down password guessing across many accounts |

The counters live in Redis, so they are shared if there is more than one gateway. A user can send 100 requests in a
burst and then one more every 0.6 seconds. Over the limit, the answer says how long to wait (`Retry-After: 1`, or 3 for sign-in).

identity-service also locks one account after 5 wrong passwords. The two work together: the lock protects one account,
the sign-in limit protects all accounts from one computer.

## A role change takes effect at once

Without the gateway, a token keeps the roles it was issued with until it expires, up to 15 minutes. That is the
trade-off identity-service accepts so services don't ask it on every request.

The gateway closes that gap:

```mermaid
sequenceDiagram
    participant A as Admin
    participant I as identity-service
    participant K as Kafka
    participant G as Gateway
    participant R as Redis
    participant U as The user (old token)
    A->>I: change U's roles
    I->>K: UserRolesChanged (user, time of the change)
    K->>G: event
    G->>R: tokens of U are valid only from 10:02:17
    U->>G: request with a token from 10:00:05
    G-->>U: 401 TOKEN_REVOKED "Your access was changed. Please sign in again."
```

- The note in Redis lasts 20 minutes. After that, every old token has expired anyway.
- If the same event arrives twice, or an older one arrives late, nothing breaks: the note only ever moves forward.
- A token issued in the very same second as the change still works (tokens record whole seconds).

## When something is down

| Down | What happens | Why |
|---|---|---|
| a service | 503 for that service's paths; everything else works | the gateway doesn't depend on the six services |
| identity-service | tokens are still checked with the saved key for up to 5 minutes; after that 503 | never let an unchecked token through |
| Redis | requests go through **without** rate limits and **without** the revocation check; a warning is logged | availability first: the token itself is still fully checked, so only the extras are skipped |
| Kafka | role changes aren't seen until Kafka is back; then the gateway catches up | old tokens still expire within 15 minutes |

## Likely questions

- **Why check the token twice, at the gateway and in the service?** The gateway stops bad requests early and in one
  place. The service checks again so it stays safe even if something reaches it without the gateway (another
  internal caller, a mistake in the routes).
- **Why let requests through when Redis is down?** Redis only holds the extras (counters and revocation notes). The
  token is still checked. Blocking every user because a cache is down would be a bigger problem than a few minutes
  without rate limits; the warning in the logs tells the team to fix it.
- **Why not ask identity-service on every request instead of the Redis note?** That would make identity-service a
  bottleneck and a single point of failure for every page. The note costs one fast Redis read.
- **Why does the gateway answer 401 for an unknown path instead of 404?** Without a token, a 404 would tell a stranger
  which paths exist. With a valid token you get the honest 404.
