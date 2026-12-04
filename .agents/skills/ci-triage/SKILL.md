---
name: ci-triage
description: Diagnose a failed or missing CulinaryOS GitHub Actions check from the exact pull request or commit, then verify the smallest justified fix.
---

# CulinaryOS CI triage

1. Identify the repository, PR or branch, exact head SHA, workflow, and runner OS.
   Do not confuse a draft PR's failing run with the latest run on main. Reuse an
   existing run or task for that SHA instead of opening a second one.
2. Check whether the workflow ran at all. If not, inspect triggers, branch and
   path filters, runner/approval availability, and whether the commit matches.
   Distinguish a missing run, a queued job, and a failed test.
3. For a failure, open the oldest relevant failed step in the affected
   job. Read its specific error rather than only the summary. Distinguish app
   regressions from dependency resolution, environment/config gaps, and a
   flaky or unavailable runner. Never copy secrets or full logs into a handoff.
4. Reproduce with the smallest equivalent repo command on the same OS when
   practical. Compare against an exact baseline if useful. If authorized to
   edit, change only the evidenced cause in the existing isolated worktree.
   Do not relax tests, approvals, branch protection, or permissions to go green.
5. Re-run the exact failing check locally after the change. If authorized to
   push, wait for the hosted check on that new SHA. Rerun a hosted job only if
   there is a concrete reason and permission; avoid blind loops.

## Evidence

Use PR checks and the Actions job link, or read-only `gh pr checks <PR>` and
`gh run view <RUN_ID> --log-failed` in an authorized checkout. Prefer the job URL
over a copied log. For the desktop matrix, use the command named in that job
and distinguish Windows and Linux. Installer/UI acceptance is separate.

Report: SHA, workflow/OS, first failed step and link, observed cause (or what is
still unverified), exact local result, hosted result, and one next action.
