# LMS dev stack for Mac and Linux (HLD §4.15). Same targets as scripts/lms.ps1 on Windows.
#   make up ENV=dev    build what changed and start everything, wait until healthy
#                      (creates the dev JWT key secrets/jwt_private.pem the first time)
#   make down          stop and remove containers (data kept)
#   make ps            status and health
#   make logs [NAME=course-service]
#   make rebuild NAME=course-service
#   make restart NAME=config-server
#   make reset         down AND delete the database and Kafka volumes (asks first)
#   make smoke         run tests/api/smoke.ps1 (needs PowerShell 7: pwsh)

ENV ?= dev
ENV_FILE := .env.$(ENV)
COMPOSE := docker compose -p lms -f infra/compose/compose.yml --env-file $(ENV_FILE)

.PHONY: up down ps logs rebuild restart reset smoke env-file jwt-key

env-file:
	@if [ ! -f $(ENV_FILE) ]; then \
		if [ "$(ENV)" != "dev" ]; then echo "Missing $(ENV_FILE). Create it from .env.example." >&2; exit 1; fi; \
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

up: env-file jwt-key
	$(COMPOSE) build
	$(COMPOSE) up -d --wait --wait-timeout 420

down: env-file
	$(COMPOSE) down

ps: env-file
	$(COMPOSE) ps --all

logs: env-file
	$(COMPOSE) logs -f --tail 200 $(NAME)

rebuild: env-file jwt-key
	@test -n "$(NAME)" || { echo "Usage: make rebuild NAME=<container>" >&2; exit 1; }
	$(COMPOSE) build $(NAME)
	$(COMPOSE) up -d --no-deps --wait --wait-timeout 300 $(NAME)

restart: env-file
	@test -n "$(NAME)" || { echo "Usage: make restart NAME=<container>" >&2; exit 1; }
	$(COMPOSE) restart $(NAME)

reset: env-file
	@printf "This DELETES the database and Kafka volumes. Type RESET to confirm: "; read answer; \
		[ "$$answer" = "RESET" ] || { echo "Cancelled. Nothing was deleted."; exit 1; }
	$(COMPOSE) down -v

smoke:
	pwsh -NoProfile -File tests/api/smoke.ps1
