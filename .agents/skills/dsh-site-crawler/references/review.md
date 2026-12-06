# Review a site crawler change

Use this guide for a working-tree diff or a PR. For a PR, also follow the [DSH code review skill](../../dsh-code-review/SKILL.md) to establish the verified base and head and apply the repository review rules.

## Establish what to review

Read the task and its acceptance criteria before judging the implementation. Establish the actual base and change scope with [change-scope](../../dsh-pre-push-checks/SKILL.md#inspect-the-outgoing-change). When reviewing in the working tree, include relevant staged, unstaged, and untracked changes. Match the author's validation to the revision or working-tree state under review.

## Check the affected behavior

Follow the actual entry point through the owners of the affected state. Select the questions relevant to the diff.

| Change | Questions for review |
|---|---|
| Requests, rules, or downloads | Do the request and redirect paths enforce the applicable URL checks? Do size limits apply to the transferred bytes and transformed output where applicable? Where does a failed transfer leave incomplete files, and who owns cleanup? |
| Task lifecycle or retry | Which task owns each operation? Can concurrent calls queue the same work twice? Do the tests show which completed items are preserved and which failed items are retried? |
| File publication, persistence, or cleanup | At which point can the caller observe success? If a file operation or database write fails, what remains visible and what happens on retry? Does cleanup preserve data outside the requested scope and resources still referenced elsewhere? |
| Python, model output, or MySQL | Do the execution, validation, and write paths report failures with enough information to recover? Do the tests exercise the changed behavior with controlled inputs and isolated effects? |
| Remote, tool, UI, or bundle | Do representative consumers receive the intended fields, errors, and progress? Does the verification exercise the actual composition or caller affected by the diff? |

For behavior fixes, check that the regression case would fail with the defect present. For a download failure, inspect the assertions for both the final file and the resource record when both are affected. For a concurrency fix, check that the test controls the overlapping operation and asserts the resulting side effects.

## Report findings and recheck fixes

For each finding, identify the closest file and line, triggering state or action, observable consequence, and affected acceptance ID when available. Cite the assertion or reproduction that supports the finding. Distinguish defects that block the requested behavior from suggestions and pending verification. Recheck the affected paths after a fix and confirm the required checks cover the revision proposed for merge.
