# Browser E2E Tests

Playwright runs Chromium against the real frontend, backend, and PostgreSQL.

## Test Coverage

- `auth.spec.ts`: registration, login, session restoration, logout, and protected-route redirects.
- `trips.spec.ts`: Trip creation, Owner role, generated Days, persistence, and Trip deletion.
- `membership.spec.ts`: invitations, acceptance, Workspace access, leaving, and access revocation.
- `activities.spec.ts`: Activity creation, editing, deletion, realtime synchronization, and stale-version conflict handling.
- `adoption.spec.ts`: Proposal creation, voting, majority calculation, adoption, reopening, membership changes, re-adoption, and realtime synchronization.
- `validation.spec.ts`: invalid Auth requests through the API.

Browser tests focus on integrated user journeys. Detailed validation, database constraints, transaction behavior, and permission checks are covered by frontend and backend tests.

For the product-wide manual acceptance process, see #103.

## Run locally

Use Docker with Compose. Run all commands from the repository root
(on macOS, use the Mac terminal). No local Node.js or browser installation
is needed for this workflow.

Generate the local certificate if `certs/localhost.crt` and
`certs/localhost.key` do not already exist:

```bash
sh scripts/generate-local-cert.sh
```

Start the isolated test application:

```bash
docker compose \
  --project-name transcendence-e2e \
  --env-file .env.e2e.example \
  --file compose.e2e.yml \
  up --build --detach --wait backend frontend
```

Compose starts the test database, applies committed migrations, and waits
for the backend and frontend to become healthy. The migration container
normally exits with code `0` after completing its task.

Run all browser tests:

```bash
docker compose \
  --project-name transcendence-e2e \
  --env-file .env.e2e.example \
  --file compose.e2e.yml \
  run --build --rm --no-deps -T e2e
```

Expect all tests to pass. Chromium runs without a visible window.
`--rm` removes only the temporary test runner container.

## Test environment

- `.env.e2e.example` contains test-only settings; no changes to `.env` are needed.
- The database is `transcendence_e2e_test`, with its own Docker data volume.
- The test runner accesses `https://frontend` inside the test network.
  For manual checks, the Mac host can use `https://localhost:9443`.
- Self-signed certificate errors are ignored by the test browser only.
- Auth and Trip tests each create a uniquely named account. Test accounts remain until
  the test database volume is removed.

The Docker workflow does not require connecting your development container
to the test network or running migrations manually.

### Isolated acceptance environments

For independent acceptance testing, use a unique Docker Compose project name, such as `transcendence-143`.

Use the same project name for startup, test execution, logs, and cleanup.

Separate project names isolate containers, networks, and database volumes, but do not change the published HTTPS port. Only one E2E stack can use port `9443` on the same host at a time.

For manual browser testing, trust the local certificate as described in the [project README](../README.md#containerized-application).

Use separate browser profiles when testing different users or application environments. Cookies may be shared across different localhost ports within the same browser profile.

## Failure records and CI

Failed tests retain traces under `e2e/test-results/`, which is ignored by Git.
The trace survives removal of the test runner container.

GitHub Actions runs the same workflow in `Browser E2E checks`, uploads
failure records as `auth-e2e-results` for seven days, and cleans up the test
containers and database volume afterward.

## Clean up

After testing, remove the test stack and its data:

If the development container was manually attached during initial setup,
disconnect it first:
`docker network disconnect transcendence-e2e_default transcendence-dev`.

```bash
docker compose \
  --project-name transcendence-e2e \
  --env-file .env.e2e.example \
  --file compose.e2e.yml \
  down --volumes --remove-orphans
```

This deletes E2E database data, including test accounts, while preserving
the development database. Omit `--volumes` to keep test data.

See the [project README](../README.md) for application setup and
[Playwright documentation](https://playwright.dev/docs/intro) for the test tool.
