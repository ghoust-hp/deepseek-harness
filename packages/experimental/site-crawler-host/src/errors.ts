/** Structured repository failures with stable machine identity. */
export type RepositoryErrorCode = 'already-exists' | 'missing-record' | 'revision-conflict' | 'invalid-transition'

export class RepositoryError extends Error {
  override readonly name = 'RepositoryError'

  constructor(
    readonly code: RepositoryErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
  }
}
