# Running it on AWS

The same pieces as locally, on managed services. GCP works the same way: the names are in brackets.

## Images

- Build the three images `docker-compose.yml` builds, in CI, and push them to ECR [Artifact Registry]: the API (`apps/api/Dockerfile`), the web app (`apps/web/Dockerfile`, nginx; or put its static files on a CDN), and the sandbox image (`infra/sandbox-image`).
- Tag them with the commit. The sandbox image is already tagged by a hash of its inputs, so an unchanged image isn't rebuilt.
- The sandbox image holds no secrets. A live test checks that no API key is in its environment.

## Compute

- **API** on ECS Fargate or EKS [Cloud Run, GKE].
  - Turns are long SSE responses, so set the load balancer's idle timeout above the API's 15 s keep-alive comments.
  - Drain connections on deploy. The API's shutdown hook stops running turns and saves their partial replies, for up to 5 s.
- **Pi runs in the API process**, so turns use API CPU and memory. Scale on CPU and on the number of running turns.
- **Sandboxes:** run the OpenSandbox server with its Kubernetes runtime on EKS [GKE], with a separate node pool for sandboxes.
  - The API reaches them through OpenSandbox's ingress gateway, not the server proxy that `docker-compose.yml` uses.
  - Give each sandbox CPU and memory limits, and network policies: deny outbound traffic by default, and allow only the model API and the package registry, through an egress proxy.
- **Preview:** locally, the browser opens the sandbox's port 8080 on `127.0.0.1`. In the cloud this goes through OpenSandbox's ingress gateway, with one hostname per sandbox and TLS, or through an API route that proxies to it.

## Storage

- **Postgres:** RDS [Cloud SQL]. Run migrations in a deploy step, not at API start, so that several replicas don't race.
- **Redis:** ElastiCache [Memorystore], for resumable streams.
- **S3 [GCS]:** for attachments (now base64 in Postgres) and, with idle stop, snapshots of each sandbox's workspace.

## Secrets

- Keep `ANTHROPIC_API_KEY`, the database and Redis URLs, and the OpenSandbox API key in Secrets Manager [Secret Manager], and inject them into the API only.
- Sandboxes get no key. Claude Code's requests would go through OpenSandbox's credential vault, which adds the key outside the container.

## What breaks with more than one API replica

| Piece                               | Today                                                                           | With several replicas                                                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stop, and "one turn per chat" (409) | A map in the API process                                                        | A stop request can reach a replica that isn't running the turn. Move the registry to Redis: a lock per chat with a TTL, and stop requests over pub/sub. |
| Resumable streams                   | Redis key and pub/sub; chunks buffered by the replica running the turn          | Resume already works from any replica. If the replica running a turn dies, that turn is lost.                                                           |
| Migrations at start                 | Each API start                                                                  | Run once per deploy.                                                                                                                                    |
| Pi sessions                         | Resume state in Postgres; the harness reuses a live session in the same process | Set Pi's `reattachInProcess: false`, so every turn restores from the saved state.                                                                       |
| Agent sessions in general           | Resume state in Postgres                                                        | Works on any replica.                                                                                                                                   |
