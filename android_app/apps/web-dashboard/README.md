# Web Dashboard

To install dependencies:

```bash
bun install
```

To start a development server:

```bash
bun dev
```

To run for production:

```bash
bun start
```

This project was created using `bun init` in bun v1.3.0. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.

# deploy

https://bun.com/docs/guides/deployment/google-cloud-run

Run deploys from the repository root so Docker can see the root `package.json`,
`bun.lock`, and workspace packages.

```bash
# From the repository root
PROJECT_ID=$(gcloud projects list --format='value(projectId)' --filter='name="ati-inspections"')

gcloud run deploy brakewise-dev --source . --region=us-central1 --allow-unauthenticated --project=$PROJECT_ID
```

Do not run the deploy command from `apps/web-dashboard`; that directory is no
longer a complete Docker build context after the monorepo migration.

## Mobile inspection notes (Phase 36)

`POST /api/mobile/notes` receives notes and photos from the mobile app
(contract: `apps/mobile-inspection/docs/API_CONTRACT.md`). Before deploying a
version that includes it, in each environment:

1. Apply `sql/inspection_notes.sql` to BigQuery. The server reads the new
   `source` / `photo_uris` columns for every notes query, so this must come
   first.
2. Set `NOTES_BUCKET` if note photos should not go to the default
   `ati-brake-inspection-data` bucket (e.g. `ati-brake-inspection-data-staging`).
3. Give the Cloud Run service account `roles/storage.objectCreator` on that
   bucket (it already signs read URLs for dashboard images).

## Brake results and re-analysis (Phase 40)

The scoring service's annotated image is never shown (legal). The wheel
detail draws the result on the original `input/` photo. Photos scored before
the per-pad model are re-analyzed on demand by
`GET /api/inspections/:sessionId/wheels/:wheel/brake-result`
(`src/server/brakeReanalysis.ts`), which calls the scoring service's
`POST /process?save=false` and caches the result.

- `SCORING_API_BASE_URL` (required for re-analysis): the scoring service,
  `https://` only. Without it, cached results are still served and new
  re-analyses return 503 (older photos show "Couldn't analyze this
  photo"). Locally, put it in `apps/web-dashboard/.env` (gitignored; Bun
  loads it), e.g. the staging scoring service.
- `BRAKE_RESULT_CACHE_BUCKET` (optional): bucket for the cache objects
  (`brake-results/v1/<sha256>.json`; no plates or URLs in names or content).
  Defaults to `NOTES_BUCKET`. The service account needs object create and
  read there, which it already has on the notes bucket. A lifecycle rule
  is optional (objects are small and re-created on demand).
- `/api/gcs-image` (image proxy for local user credentials) serves only
  `input/` and `notes/` photos, and nothing at all when the credentials can
  sign URLs (the Cloud Run service account).

## Near-real-time dashboard data

The dashboard reads `dataform_intermediate.*`, which the Dataform workflow
config `dataform-intermediate-refresh` rebuilds every 3 minutes (a run takes
~15s). With the refresh on, each `GET /api/inspections` also starts a Dataform
run when none is in progress, or queues a single run behind the one in
progress (`src/server/dataformRefresh.ts`). The response says which
(`refresh: "started" | "queued" | "fresh" | "disabled" | "error"`), and the
dashboard polls again 20s after `started` or `queued` instead of 60s. Hidden
tabs stop polling, and switching back to the tab polls right away.

- `DATAFORM_REFRESH_ENABLED` (default off): set to `true` to turn it on.
  Toggle it without a redeploy:
  `gcloud run services update <service> --region=us-central1 --update-env-vars DATAFORM_REFRESH_ENABLED=true`.
- `DATAFORM_REFRESH_MIN_GAP_MS` (default `30000`): after a run of ours starts,
  polls within this window don't start another. This caps the runs at one
  per window per instance (the 3-minute cron keeps running as well). Raise it
  if Dataform run volume or BigQuery cost needs to come down.
- `DATAFORM_WORKFLOW_CONFIG` (optional): the workflow config to run, as a full
  resource name. Defaults to the production `dataform-intermediate-refresh`.
- Permissions: the Cloud Run service account must be able to create Dataform
  workflow invocations in `brakewise-dataform` and act as the workflow's
  service account (`inspection-bay-dataform-sa`). The default compute service
  account the services run as has `roles/editor`, which should cover both.
  If not, the server logs `[dataform-refresh] Refresh check failed: … HTTP 403`
  and the dashboard keeps working on the cron alone.
- Runs started this way have no `workflowConfig` in the Dataform invocation
  list, so they can be told apart from cron runs. Each one is logged as
  `[dataform-refresh] Started …`. A failed run of ours is retried once.

Run the server tests with `bun test`.
