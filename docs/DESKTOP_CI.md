# Desktop CI

The **Desktop smoke** GitHub Actions workflow runs on pull requests to main and
changes to main. It can also be run manually after the workflow is on the
default branch. It leaves the existing monorepo tests, Docker builds, and
deployment workflows unchanged.

The Windows and Linux jobs build the Rust desktop launcher from Cargo.lock.
They run the launcher's built-in self-test and start the actual desktop binary
headlessly with a temporary profile and loopback port. The test checks the
`/health` and `/ready` responses, verifies the profile's site ID and embedded
database, and stops its own child process.

Run the same check from the repository root:

```sh
cargo test --locked -p culinaryos-desktop --test startup_smoke -- --nocapture
```

These checks cover binary startup. They do not verify an installer, bundled POS
or KDS pages, or a full cashier shift. Those are separate checks for
[issue #18](https://github.com/ShadowWalkerNC/CulinaryOS/issues/18). The
workflow does not publish artifacts or deploy anything.
