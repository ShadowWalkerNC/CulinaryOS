---
name: container-smoke
description: Verify an existing CulinaryOS API or cloud-service image in an isolated disposable environment without touching production or treating the Docker demo as the native runtime.
---

# CulinaryOS container smoke

## Choose the real target

- Verify the service, commit, Dockerfile, entry point and health contract in
  source or deployment metadata. Similar service labels are not proof of an
  identical runtime. Record image tag/digest and intended runtime.
- Keep the native Rust desktop pilot native. The existing Docker Compose
  setup is a separate demo/dev topology. The legacy Node API image, static
  POS/KDS frontends, and cloud bridge are not interchangeable.
- If the requested Rust service has no verified image contract, stop after a
  read-only inventory and report that gap. Do not invent a Dockerfile, migrate
  the deployment, or publish an image as part of an ordinary smoke test.

## Run the smallest isolated proof

1. Use a unique project/container name, an unused loopback port, test-only
   configuration, and a disposable database only when required by this
   service. Inspect rendered Compose config before starting if using Compose.
   Never load a production `.env`, database URL, credential, customer volume,
   or payment integration. Do not bind to all interfaces.
2. Build or use exactly the approved image and start it with bounded timeouts.
   Check the real health/readiness endpoints and one read-only or explicitly
   approved synthetic request that proves a required dependency works. An HTTP
   200 health response alone is not proof of database readiness.
3. Record exact result, commit/image, logs with secrets omitted, port/interface,
   dependencies actually exercised, and gaps. Distinguish a Docker build, a
   local smoke test, hosted CI, and a verified deployment.
4. Stop and remove only the test containers, test networks and test volumes
   created for this run. Do not use global prune or touch another environment.
   Do not push images, change hosting settings, or deploy without authorization.
