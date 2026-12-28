# syntax=docker/dockerfile:1
# =============================================================================
# Engine A — Waffle on the FrankenPHP worker runtime (the benchmark SUBJECT).
#
# Build context = an umbrella: the skeleton and the framework packages it needs, side by side. For a figure to
# publish, the export of scripts/engine-images.sh, which holds committed code only; on the laptop, for a try:
#   docker compose -f bench/docker-compose.bench.yml build engine-a
#
# WHY THIS FILE EXISTS INSTEAD OF `target: prod` ON skeleton/docker/Dockerfile
# ---------------------------------------------------------------------------
# skeleton's own prod build takes waffle-commons/* from Packagist, i.e. the RELEASED packages. Between two releases
# that is the wrong code to measure, and it may not even boot: the skeleton already calls what the next release
# adds. The builder below runs the skeleton's real production install with the packages of the context instead
# (engines/waffle/local-framework.php): their composer.json and src/, so their own requirements count too.
#
# Runtime posture is otherwise identical to skeleton's shipped prod stage:
# non-root user, opcache preload, validate_timestamps=0 (via jit-bench.ini).
# =============================================================================
ARG FRANKEN_VERSION='1.14.3'
# 8.5, never `8`: since FrankenPHP 1.14.0 the `php8` tag is PHP 8.6, and v1 stays on 8.5.
ARG PHP_VERSION='8.5'
ARG OS='trixie'
# The base image's digest, the skeleton's: change it WITH FRANKEN_VERSION, since
# Docker resolves `tag@digest` by the digest alone (scripts/images-pin.py --verify).
ARG FRANKEN_DIGEST='@sha256:844173728f930a0d5ce86a2b75255b32966b57842f2a302c63fa2c13db687ffb'

# -----------------------------------------------------------------------------
# Stage 1: Base — mirrors skeleton/docker/Dockerfile's `base` stage exactly.
# -----------------------------------------------------------------------------
FROM dunglas/frankenphp:${FRANKEN_VERSION}-php${PHP_VERSION}-${OS}${FRANKEN_DIGEST} AS base

ENV APP_ENV=prod \
    SERVER_NAME=":80" \
    FRANKENPHP_CONFIG="worker ./public/index.php"

RUN apt-get update && apt-get install -y --no-install-recommends \
        acl \
        file \
        gettext \
        git \
        libyaml-dev \
        zip \
        unzip \
    && install-php-extensions \
        apcu \
        gd \
        intl \
        opcache \
        pcntl \
        pdo_pgsql \
        pdo_mysql \
        redis \
        zip \
        yaml \
    && echo "apc.enable_cli=1" >> "$PHP_INI_DIR/conf.d/docker-php-ext-apcu.ini" \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

COPY skeleton/docker/frankenphp/conf.d/app.ini $PHP_INI_DIR/conf.d/

# -----------------------------------------------------------------------------
# Stage 2: Builder — skeleton's production install, the framework from the build context.
# -----------------------------------------------------------------------------
FROM base AS builder

COPY --from=composer:2.11.2@sha256:919efe8e62179c71dfd31fad035fd671fe7454211c6b2aa30a10af0ab4acedba /usr/bin/composer /usr/bin/composer

WORKDIR /app

# A label for Composer, which needs one version for the framework's packages to require each other: the commits
# the image was built from are in its labels. The rest resolves as `composer create-project` would on the day of
# the build, since the skeleton ships no lock; vendor/composer/installed.json says what that was.
ARG FRAMEWORK_VERSION='0.1.0-beta8'

COPY skeleton/composer.json ./
RUN --mount=type=bind,source=.,target=/context \
    php /context/bench/engines/waffle/local-framework.php /context "$FRAMEWORK_VERSION" \
    && COMPOSER_ROOT_VERSION="$FRAMEWORK_VERSION" composer update \
        --no-dev --no-scripts --prefer-dist --no-progress --no-interaction

# Named one by one: on the laptop the context is a working tree, whose vendor/ and var/ are not production's.
COPY skeleton/composer.json ./
COPY skeleton/bin ./bin
COPY skeleton/config ./config
COPY skeleton/migrations ./migrations
COPY skeleton/public ./public
COPY skeleton/src ./src

RUN composer dump-autoload --optimize --classmap-authoritative --no-dev

# -----------------------------------------------------------------------------
# Stage 3: Engine — mirrors skeleton's `prod` stage (non-root, preload).
# -----------------------------------------------------------------------------
FROM base AS engine

ARG USER=waffle
ARG UID=1001
ARG GID=1001

RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

WORKDIR /app
COPY --from=builder /app /app

# Caddy writes its config/data under XDG paths; keep them off the app tree so
# the container can run with a read-only-ish layout like skeleton's prod compose.
ENV XDG_CONFIG_HOME=/config \
    XDG_DATA_HOME=/data

RUN echo "opcache.validate_timestamps = 0" >> "$PHP_INI_DIR/conf.d/app.ini" \
    && echo "opcache.preload=/app/config/preload.php" >> "$PHP_INI_DIR/conf.d/app.ini" \
    && echo "opcache.preload_user=${USER}" >> "$PHP_INI_DIR/conf.d/app.ini" \
    && mkdir -p /config /data /app/var/cache /app/var/log /app/var/uploads \
    && groupadd -g ${GID} ${USER} \
    && useradd -u ${UID} -g ${USER} -d /app -s /usr/sbin/nologin ${USER} \
    && chown -R ${USER}:${USER} /app /config /data

USER ${USER}

EXPOSE 80
CMD ["frankenphp", "run", "--config", "/etc/caddy/Caddyfile"]
