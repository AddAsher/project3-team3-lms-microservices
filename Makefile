# LMS stack for Mac and Linux (HLD §4.15). Same targets as scripts/lms.ps1 on Windows.
#   make up ENV=dev    build what changed and start everything, wait until healthy
#                      (creates the dev JWT key secrets/jwt_private.pem the first time)
#   make up-ha         dev in HA mode (compose.ha.yml on top: replicas and an nginx edge on 8080, D-18)
#   make up ENV=stage  stage: TLS edge (API https://localhost:8443, web https://localhost:5443), docker secrets,
#                      JSON logs (compose.stage.yml, D-22); creates .env.stage and secrets/stage/ the first time
#   make up ENV=prod-like   stage + HA replicas + profile prod, strict CORS, bootstrap admin (compose.prod-like.yml)
#   make down          stop and remove containers (data kept)
#   make ps            status and health
#   make logs [NAME=course-service]
#   make rebuild NAME=course-service
#   make restart NAME=config-server
#   make reset         down AND delete that environment's database and Kafka volumes (asks first)
#   make backup        stage / prod-like: pg_dump of the six databases into the pgbackups volume (last 7 kept)
#   make restore TS=20261218T221500Z   stage / prod-like: restore one backup (stops the six services meanwhile)
#   make smoke         run tests/api/smoke.ps1 (needs PowerShell 7: pwsh)
# Only one environment runs at a time (same host ports). Without ENV=, every target uses the running one (compose
# records its files on the containers), else dev. Every target refuses an ENV= other than the running one.

# The running stack's compose files, from the label compose puts on every container (empty: nothing runs).
RUNNING_FILES := $(shell id=$$(docker ps -a -q --filter label=com.docker.compose.project=lms 2>/dev/null | head -n 1); \
	[ -n "$$id" ] && docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' $$id 2>/dev/null)
RUNNING_ENV := $(if $(findstring compose.prod-like.yml,$(RUNNING_FILES)),prod-like,$(if $(findstring compose.stage.yml,$(RUNNING_FILES)),stage,$(if $(RUNNING_FILES),dev,)))

ENV ?= $(or $(RUNNING_ENV),dev)
ENV_FILE := .env.$(ENV)
BASE := -f infra/compose/compose.yml
ifeq ($(ENV),stage)
FILES := $(BASE) -f infra/compose/compose.stage.yml
else ifeq ($(ENV),prod-like)
FILES := $(BASE) -f infra/compose/compose.ha.yml -f infra/compose/compose.stage.yml -f infra/compose/compose.prod-like.yml
else ifeq ($(ENV),dev)
FILES := $(BASE)
else
$(error ENV must be dev, stage or prod-like)
endif
COMPOSE_NORMAL := docker compose -p lms $(FILES) --env-file $(ENV_FILE)
COMPOSE_HA := docker compose -p lms -f infra/compose/compose.yml -f infra/compose/compose.ha.yml --env-file $(ENV_FILE)
# dev's HA mode is running when the edge container exists and the stack is dev (the edge is in compose.ha.yml).
HA_RUNNING = $(if $(filter dev,$(ENV)),$(shell docker ps -a -q --filter label=com.docker.compose.project=lms --filter label=com.docker.compose.service=edge 2>/dev/null))
COMPOSE = $(if $(HA_RUNNING),$(COMPOSE_HA),$(COMPOSE_NORMAL))
APP_SERVICES := identity-service course-service content-service enrolment-assessment-service review-service notification-reporting-service

.PHONY: up up-ha down ps logs rebuild restart reset backup restore smoke env-file jwt-key not-other-env

env-file:
	@if [ "$(ENV)" != "dev" ]; then sh scripts/env-init.sh $(ENV); \
	elif [ ! -f $(ENV_FILE) ]; then \
		cp .env.example $(ENV_FILE); \
		echo "WARNING: created $(ENV_FILE) from .env.example. Change every change-me password, then make reset and make up." >&2; \
	fi

# Dev JWT signing key for identity-service (git-ignored). Readable by the container user (uid 10001).
jwt-key:
	@if [ ! -f secrets/jwt_private.pem ]; then \
		mkdir -p secrets; \
		echo "Creating the dev JWT signing key secrets/jwt_private.pem (RSA 2048, git-ignored)."; \
		docker run --rm -v "$$(pwd)/secrets:/out" --entrypoint sh alpine/openssl -c \
			'openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /out/jwt_private.pem && chmod 0644 /out/jwt_private.pem' >/dev/null 2>&1 \
			|| { echo "Could not create secrets/jwt_private.pem" >&2; exit 1; }; \
	fi

not-other-env:
	@test -z "$(RUNNING_ENV)" -o "$(RUNNING_ENV)" = "$(ENV)" || { echo "$(RUNNING_ENV) is running (same host ports). make down first." >&2; exit 1; }

up: not-other-env env-file jwt-key
	@test -z "$(HA_RUNNING)" || { echo "The HA stack is running. Use make up-ha, or make down first." >&2; exit 1; }
	$(COMPOSE_NORMAL) build
	$(COMPOSE_NORMAL) up -d --wait --wait-timeout 420

up-ha: not-other-env env-file jwt-key
	@test "$(ENV)" = "dev" || { echo "up-ha is dev's HA mode. prod-like is always HA: make up ENV=prod-like" >&2; exit 1; }
	$(COMPOSE_HA) build
	$(COMPOSE_HA) up -d --wait --wait-timeout 420
	@echo "HA stack is up. Edge: http://localhost:8080"

down: not-other-env env-file
	$(COMPOSE) down

ps: not-other-env env-file
	$(COMPOSE) ps --all

logs: not-other-env env-file
	$(COMPOSE) logs -f --tail 200 $(NAME)

rebuild: not-other-env env-file jwt-key
	@test -n "$(NAME)" || { echo "Usage: make rebuild NAME=<container>" >&2; exit 1; }
	$(COMPOSE) build $(NAME)
	$(COMPOSE) up -d --no-deps --wait --wait-timeout 300 $(NAME)

restart: not-other-env env-file
	@test -n "$(NAME)" || { echo "Usage: make restart NAME=<container>" >&2; exit 1; }
	$(COMPOSE) restart $(NAME)

reset: not-other-env env-file
	@printf "This DELETES the $(ENV) database and Kafka volumes. Type RESET to confirm: "; read answer; \
		[ "$$answer" = "RESET" ] || { echo "Cancelled. Nothing was deleted."; exit 1; }
	$(COMPOSE) down -v

backup: not-other-env env-file
	@test "$(ENV)" != "dev" || { echo "backup and restore are for stage and prod-like." >&2; exit 1; }
	$(COMPOSE) run --rm --no-deps backup backup

restore: not-other-env env-file
	@test "$(ENV)" != "dev" || { echo "backup and restore are for stage and prod-like." >&2; exit 1; }
	@test -n "$(TS)" || { echo "Usage: make restore TS=<timestamp>   (list: $(COMPOSE) run --rm --no-deps backup list)" >&2; exit 1; }
	@printf "This replaces the six $(ENV) databases with backup $(TS). Type RESTORE to confirm: "; read answer; \
		[ "$$answer" = "RESTORE" ] || { echo "Cancelled. Nothing was changed."; exit 1; }
	$(COMPOSE) stop $(APP_SERVICES)
	$(COMPOSE) run --rm --no-deps backup restore $(TS)
	$(COMPOSE) up -d --wait --wait-timeout 420

smoke:
	pwsh -NoProfile -File tests/api/smoke.ps1
