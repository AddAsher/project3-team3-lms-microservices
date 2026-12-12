# Seed users (demo accounts)

identity-service loads the same 27 demo users as P2, so the team's demo accounts stay the same. Each one has a **fixed UUID**, so every service can refer to them in its own seed data.

- **Password for every account:** `Password123!`
- **Where they exist:** dev, test and stage only. **Never in prod**: prod gets no demo users (a bootstrap admin would come from a secret; out of scope for now).
- **Where they are defined:** `services/identity-service/src/main/resources/db/seed/dev/R__seed_users.sql` (a Flyway repeatable migration that only the dev, test and stage profiles load).

## The UUID scheme

`00000000-0000-4000-8000-0000000000NN`, where `NN` is the user's P2 id, zero-padded to two digits.

So `...01` is admin1 (P2 id 1), `...03` is trainer1 (P2 id 3), `...08` is learner1 (P2 id 8), and `...26` and `...27` are the two inactive learners. The UUIDs are valid version-4 UUIDs, so they pass any `@UUID` validation.

## All 27 users

| UUID | Name | Email | Roles | Active |
|---|---|---|---|---|
| `00000000-0000-4000-8000-000000000001` | Priya Sharma | admin1@lms.test | ADMIN | yes |
| `00000000-0000-4000-8000-000000000002` | Daniel Brooks | admin2@lms.test | ADMIN | yes |
| `00000000-0000-4000-8000-000000000003` | Marcus Okafor | trainer1@lms.test | TRAINER | yes |
| `00000000-0000-4000-8000-000000000004` | Hannah Lee | trainer2@lms.test | TRAINER | yes |
| `00000000-0000-4000-8000-000000000005` | Tomas Ruiz | trainer3@lms.test | TRAINER | yes |
| `00000000-0000-4000-8000-000000000006` | Aisha Bello | trainer4@lms.test | TRAINER | yes |
| `00000000-0000-4000-8000-000000000007` | Liam Walsh | trainer5@lms.test | TRAINER | yes |
| `00000000-0000-4000-8000-000000000008` | Elena Novak | learner1@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000009` | Noah Kim | learner2@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000010` | Sofia Rossi | learner3@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000011` | Ethan Clarke | learner4@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000012` | Maya Patel | learner5@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000013` | Lucas Moreau | learner6@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000014` | Zara Ahmed | learner7@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000015` | Owen Fischer | learner8@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000016` | Chloe Dubois | learner9@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000017` | Mateo Silva | learner10@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000018` | Grace Nakamura | learner11@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000019` | Leo Andersen | learner12@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000020` | Amara Mensah | learner13@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000021` | Isaac Cohen | learner14@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000022` | Nina Petrova | learner15@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000023` | Ryan Doyle | learner16@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000024` | Leila Haddad | learner17@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000025` | Jonas Berg | learner18@lms.test | LEARNER | yes |
| `00000000-0000-4000-8000-000000000026` | Ivy Turner | learner19@lms.test | LEARNER | **no** (inactive) |
| `00000000-0000-4000-8000-000000000027` | Samuel Ortiz | learner20@lms.test | LEARNER | **no** (inactive) |

Summary: `...01`–`...02` ADMIN, `...03`–`...07` TRAINER, `...08`–`...25` active LEARNER, `...26`–`...27` inactive LEARNER.

## How teammates use these IDs

Use these UUIDs in your own seed data instead of inventing user IDs. Then a demo login through the gateway gives a token whose `sub` matches the rows your service already has.

| Your data | Use |
|---|---|
| Course owners (course-service `trainer_id`) | trainer UUIDs `...03`–`...07` |
| Enrolments, progress, attempts, reviews, notifications (`learner_id`) | active learner UUIDs `...08`–`...25` |
| Moderation or admin actions (`created_by`, `moderated_by`) | admin UUIDs `...01`–`...02` |
| "Inactive user" test cases | `...26`, `...27` (they can't log in: 403 `ACCOUNT_INACTIVE`) |

Rules:

- Your service never reads identity's database (D-02). A user id in your tables is just a UUID, with no foreign key across databases.
- In code, the current user's id is the token's subject: `jwt.getSubject()` (a UUID string). Roles are in the `roles` claim (an array).
- Keep your seed files idempotent (`INSERT ... ON CONFLICT DO NOTHING`) and out of prod, like identity's.

## Logging in as a demo user

With the stack running (`.\scripts\lms.ps1 up`). The access token lasts 15 minutes; log in again (or call `/api/v1/auth/refresh`) for a new one:

```powershell
$body = @{ email = 'trainer1@lms.test'; password = 'Password123!' } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/v1/auth/login -ContentType 'application/json' -Body $body
$login.accessToken   # paste into Swagger's Authorize button, or send as "Authorization: Bearer <token>"
```
