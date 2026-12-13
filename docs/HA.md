# High availability (HA mode)

P3-HA-001, NFR-001 (no failed requests when one replica dies), NFR-013 (scale out without a restart).
Decisions and details: [`ASSUMPTIONS.md`](ASSUMPTIONS.md) D-18.

## In one paragraph

In HA mode the parts a learner needs most run **twice**. If one copy dies, requests go to the other copy by
themselves, and the user doesn't notice. We prove it with a drill: steady traffic while we kill copies on purpose.
Result: **0 failed requests** (numbers below).

## How to run it

```powershell
.\scripts\lms.ps1 up -Ha        # or on Mac/Linux: make up-ha
.\tests\api\smoke.ps1           # the usual scripts work unchanged, through the edge on http://localhost:8080
.\scripts\lms.ps1 down          # down, ps, logs and rebuild notice HA mode by themselves
```

The drill sends about 600 requests a minute with one user, more than the normal limit of 100 per user (D-17), so
raise the limit for the drill and put it back after:

```powershell
$env:LMS_RATE_LIMIT_USER_PER_MINUTE = '1000'; .\scripts\lms.ps1 up -Ha    # recreates only the two gateways
.\tests\api\ha-drill.ps1
.\tests\api\ha-scale.ps1
Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE; .\scripts\lms.ps1 up -Ha
```

The drill checks the limit first and tells you this if you forget.

## What runs twice, and why those four

| Runs twice | Why |
|---|---|
| `api-gateway` | Every request goes through it. One gateway down would mean everything down. |
| `identity-service` | Sign-in, token refresh and the public keys every service uses to check tokens. |
| `course-service` | The catalogue: the first thing a learner opens. |
| `enrolment-assessment-service` | Enrolling, the step the HLD's availability goal is about. |

content, review and notification-reporting stay single: if one is gone for a moment, a learner can still sign in,
find a course and enroll. Postgres, Kafka, Redis and config-server stay single too (see "What is not covered").

In HA mode those four are **not published on the host** (two copies can't share one port). Everything goes through
the edge on 8080, the same URL as always. Scripts that need a service directly use `docker exec`.

## The path of a request

```
browser / script
      |
      v
  edge (nginx, host port 8080)              only in HA mode
      |  picks a gateway; if it can't connect, tries the other
      v
  api-gateway  x2                           token, roles, rate limits (D-17)
      |  picks a service copy; GET/HEAD retried on the other copy
      v
  identity / course / enrolment-assessment  x2      content, review, notification  x1
      |
      v
  Postgres, Kafka, Redis                     one each
```

## How a dead copy is avoided

1. **Docker's DNS knows every copy.** The name `course-service` answers with one address per running copy. A copy
   that dies disappears from the answer at once; a new one appears when it starts.
2. **Everyone asks again every 5 seconds.** The JVMs cache DNS answers for 5 s (D-04), and so does the edge. So
   within 5 s nobody is sent to a dead copy any more.
3. **The edge retries.** If nginx can't connect to a gateway within 2 s, or gets a 502/503, it sends the request to
   the other gateway. Only for reads (GET, HEAD and other idempotent methods).
4. **The gateway retries reads.** If a service copy refuses the connection or answers 502/503, the gateway tries
   again (twice at most, 100 ms and 200 ms later). Each new connection goes to the next copy in turn, so the retry
   lands on the copy that is alive. Connections are reused for at most 5 s, so the turn-taking happens all the time
   and a new copy (`--scale`) gets traffic within seconds.
5. **A service that can't check a token says "try again" (503), not "error" (500).** A copy that has just started
   fetches identity's public keys on its first request. If that hits an identity copy that is also restarting, it
   answers 503, and the gateway retries on the other copy.

## Why only reads are retried

A read (GET) can be done twice and nothing changes. A write (POST, PUT, PATCH, DELETE) might already have happened
before the connection broke: retrying "enroll me" or "pay" could do it twice. So writes are never retried by the edge
or the gateway (NFR-010). If a write fails while a copy dies, the client sees the error and decides.

## Things that run inside every copy

With two copies, anything a service does on its own (not because of a request) runs twice unless it is guarded:

| What | Safe with two copies? |
|---|---|
| identity's outbox relay (publishes events to Kafka) | Yes: only the copy holding a Postgres lock publishes, so each event goes out once and in order. `IdentityOutboxTwoRelaysTest` runs two relays at once. |
| course's outbox relay | Yes: the same kind of lock. |
| course's saga listener (validates enrolments) | Yes: Kafka gives each message to one copy, and a repeated command gets the stored, identical reply. |
| the gateway's revocation listener | Yes: both gateways are in one Kafka group, so each event goes to one of them. It writes the marker to Redis, which both gateways read; a repeated event writes the same marker again, which is harmless. |

Kafka delivers "at least once", so every consumer must ignore an event it has already seen (by `eventId`).

## What is not covered

- **Postgres, Kafka, Redis and config-server are one container each on one laptop.** If one of them dies, the
  system is down or degraded. That is a known limit of a single-host demo (HLD R-07); production would use managed
  or clustered versions, and Kubernetes instead of Compose.
- **Circuit breakers** (stop calling a service that keeps failing) are P3-RES-001, team member M4's story.

## Drill results

`tests/api/ha-drill.ps1`, HA stack on a laptop (Docker Desktop, Windows), 10 GET requests a second for 40 s,
rotating over `/api/v1/course/info`, `/api/v1/identity/info`, `/api/v1/enrolment/info`, `/api/v1/users/me` and
`/api/v1/courses`:

Final run (the same result in three runs in a row: 400 requests, 0 failed each time):

| Phase (seconds) | Requests | Failed | p50 ms | p95 ms | max ms |
|---|---|---|---|---|---|
| 0-10 all replicas up | 100 | 0 | 25 | 43 | 55 |
| 10-20 one identity and one course replica killed (`docker kill`) | 100 | 0 | 23 | 31 | 46 |
| 20-30 and one gateway killed | 100 | 0 | 24 | 43 | 2,039 |
| 30-40 killed containers started again | 100 | 0 | 25 | 51 | 546 |
| **total** | **400** | **0** | 25 | 44 | 2,039 |

Which copy answered `/info` (counts per phase):

| | 0-10 s | 10-20 s (copy 1 killed) | 20-30 s | 30-40 s (restarting) |
|---|---|---|---|---|
| course-service | copy 1 x9, copy 2 x11 | copy 2 x20 | copy 2 x20 | copy 1 x3, copy 2 x17 |
| identity-service | copy 1 x14, copy 2 x6 | copy 2 x19 (copy 1 x1, sent just before the kill) | copy 2 x20 | copy 1 x2, copy 2 x18 |
| enrolment-assessment-service (not killed) | x10 / x10 | x12 / x8 | x10 / x10 | x7 / x13 |

- Gateways (from the edge's log): gateway 1 x112, gateway 2 x288. The edge moved 4 requests to the other gateway
  after a failed connection. The killed copies were healthy again 10 s after the restore.
- **What the user feels:** nothing fails. A few requests in the first seconds after a gateway dies take about 2 s
  (the edge waits 2 s for the dead gateway, then uses the other one): that is the max column.
- The drill found three real problems on the way, all fixed: the gateway trusted the edge's whole network for
  `X-Forwarded-For` (a client could fake its IP; D-18), nginx's `resolve` upstream gave up instead of retrying when a
  gateway vanished (now a variable upstream), and the gateway's resolver sent every connection to the first replica.
  A service that had just started also answered 500 when identity's keys were briefly unreachable (now 503, retried).

**Scale test** (`tests/api/ha-scale.ps1`, NFR-013): `--scale course-service=3` started a third copy, healthy after
7 s. It got its first request **0.1 s** after it was healthy, nothing restarted; all three answered within 11 requests
(copy 1 x1, copy 2 x2, copy 3 x8). Scaling back to 2 while requests went on: 15 requests, 0 failed.


## Start time and memory

Measured on the same laptop (Docker Desktop, Windows 11):

| | Normal mode | HA mode |
|---|---|---|
| Containers | 11 | 16 (4 services x2, plus the edge) |
| Start, images already built (`up` until every container is healthy) | 24 s | 25-31 s |
| Memory in use (`docker stats`, all containers) | about 3.1 GiB | about 4.9 GiB |

HA mode memory by service: each replicated JVM service about 370-415 MiB per copy (gateway about 370 MiB), Kafka
about 380 MiB, Postgres about 210 MiB, the edge 14 MiB. Give Docker Desktop at least 8 GB; 10 GB is comfortable for
HA mode with the IDE open.

