---
name: dsh-site-crawler
description: Develop or review site crawler changes in DeepSeek Harness. Use for collection rules, pagination, downloads, task recovery, stored data, Python extraction, MySQL synchronization, and crawler UI, Remote, or tool behavior.
---

# Develop and review the site crawler

Use the repository root as the workspace. The `packages/experimental/site-crawler-*` packages share the repository's build, profiles, and checks. For a review, open the [review guide](references/review.md). For implementation, use the workflow below. Use the [task template](references/task-template.md) to turn a request into acceptance criteria or to hand off a task.

## Implement a change

1. **Establish the baseline.** Check the branch, base when applicable, and existing staged, unstaged, and untracked changes. Record any existing changes the task depends on. Choose a separate worktree for independent concurrent work when the required starting state is available there.
2. **Identify the entry point and owner.** Trace the operation named in the task through its callers to the affected state. Put shared types and validation in `contract`, requests and file transfer in `engine-crawlee`, and task orchestration and persistence in `host`. Inspect affected `remote`, `ui`, and `tools` consumers when changing an interface. Check the [bundle patch](../../../packages/experimental/site-crawler-bundle/cordis.patch.yml) for the running composition.
3. **Define the observable result.** Use the requested outcome to decide which results need evidence. For a download or recovery change, specify the expected task or resource status, database records, and files after success and after the relevant failure. Use the actual retry entry point. The [Host service](../../../packages/experimental/site-crawler-host/src/service.ts) exposes both image retry and full task start, and the image retry call schedules work whose result is observable separately.
4. **Verify through the affected entry point.** Use fixed responses or local fixtures for routine tests. Give concurrent cases independent databases, directories, and listeners. Coordinate overlapping operations with controlled responses or completion signals. For profile smoke tests, verify the effective `DSH_HOME`, SQLite location, and task storage root point to isolated test data before starting a collection or cleanup.
5. **Record the evidence.** Use the [check selection guide](../dsh-pre-push-checks/SKILL.md#select-relevant-evidence) to match checks to the diff. Map acceptance items to actual results. Record the commands run and any acceptance item still awaiting verification. Use the repository's [PR description skill](../dsh-pr-description/SKILL.md) when writing a PR body.
