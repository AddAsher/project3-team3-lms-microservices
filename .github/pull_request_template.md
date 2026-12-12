## Story

Closes #<!-- issue number --> · Backlog ID: P3-<!-- e.g. ID-001 -->

## What changed

<!-- One or two sentences. -->

## How it was tested

- [ ] Unit tests added or updated (written first, TDD)
- [ ] Integration tests (Testcontainers) where the change touches DB, Kafka or Redis
- [ ] `mvn verify` passes locally; coverage ≥ 95% on changed code
- [ ] Manually checked through the gateway (curl / Swagger), if an endpoint changed

## Microservice independence gate

- [ ] No imports of another service's classes
- [ ] No access to another service's database
- [ ] API or event changes are reflected in `contracts/` and reviewed by affected owners
- [ ] New endpoints have OpenAPI annotations and RBAC (`@PreAuthorize`)
- [ ] No secrets, tokens or real personal data committed
- [ ] Logs carry `traceId`; no passwords, tokens or request bodies logged

## Notes for reviewers

<!-- Anything risky, follow-ups, or decisions that belong in docs/ASSUMPTIONS.md -->
