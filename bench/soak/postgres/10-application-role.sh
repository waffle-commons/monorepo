#!/bin/sh
# The application's own role, run once by the postgres image on a new volume (/docker-entrypoint-initdb.d).
#
# As in production, the application does not connect as the superuser. It also makes the `pool` fault possible:
# PostgreSQL applies a role's connection limit to normal roles only (soak.py chaos --fault pool).
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
	-v role="$SOAK_DB_ROLE" -v password="$SOAK_DB_PASSWORD" -v database="$POSTGRES_DB" <<'SQL'
CREATE ROLE :"role" LOGIN PASSWORD :'password';
ALTER DATABASE :"database" OWNER TO :"role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO :"role";
SQL
