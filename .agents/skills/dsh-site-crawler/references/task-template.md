# Site crawler task template

Copy the applicable fields into the task or Issue. Keep the acceptance IDs when reporting results or reviewing the change.

## Outcome

Describe the affected user or caller, the action they take, and the result they should observe. For a defect, describe the current result with enough input and state for someone else to reproduce it.

## Workspace and scope

- **Baseline** — branch or commit, PR base if applicable, and any existing workspace changes this task depends on.
- **Entry point** — the UI action, Remote method, model tool, or Host or engine operation that produces the result.
- **Scope** — relevant packages and consumers, plus any adjacent behavior whose preservation matters to this task.
- **Test inputs** — relevant fixture, initial task and resource states, and any test database, storage root, or external service needed to reproduce the behavior.

## Acceptance criteria

Give each criterion a trigger and an observable result. Include the failure or concurrent operation that can change the result when it applies. State which records and files should exist, remain unchanged, or be removed when the operation affects durable data.

| ID | Initial state and action | Expected result |
|---|---|---|
| AC1 | Describe the initial state and the normal action. | State what the caller observes. |
| AC2 | Describe the relevant failure, cancellation, or repeated action. | State the resulting status and any database or file effects. |

For an image retry task, start with one completed image and one failed image on the same article. Call the image retry entry point, then wait for the download to settle and inspect the stored image state. Check that only the failed image was downloaded and that the completed image's resource ID and file digest still match the initial state.

## Verification record

For each acceptance ID, record the test or manual procedure, command if applicable, and observed result. Include the tested revision or working-tree state when it matters to reproduction. For pending verification, state the missing prerequisite and the specific result still to be checked.
