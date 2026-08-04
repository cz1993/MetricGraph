# Scan failure and retry runbook

## Triage

1. Record the scan ID, stage, attempt, stable workspace IDs, provider mode, HTTP status/error code, and coverage gap. Do not copy tokens or sensitive response bodies.
2. Confirm the scope still exists and the scanner identity retains access.
3. Check capability state before retrying. A missing permission or encrypted definition is a coverage limitation, not a transient failure.
4. For `429` or `5xx`, honor `Retry-After` and the worker’s exponential backoff with jitter. Do not start parallel manual retries.
5. For partial results, keep successful snapshots and retry only failed batches. Broad inventory should remain usable when optional visual definitions fail.

## Job behavior

- Workers claim eligible rows with `FOR UPDATE SKIP LOCKED`, set a lease, and renew state through the database.
- Attempts are bounded. Terminal jobs are not restarted in place; an operator creates a new retry job linked to the same audited scope.
- Cancellation is allowed before a terminal state. Completed/failed/cancelled jobs reject cancellation.
- Watermarks and source hashes support incremental/idempotent processing. Reprocessing the same source snapshot must not create a new business identity.
- Scopes larger than 100 workspaces are divided into durable provider batches. Completed batches are retained across a retry; a leased worker resumes the unfinished provider scan or begins only the failed batch again.

## Escalate

Escalate persistent `401/403`, tenant-setting changes, repeated continuation URIs, sensitivity-policy blocks, schema/parser incompatibility, or failures at the maximum attempt count. Never expand scope, grant write permission, or disable coverage warnings merely to make a scan green.
