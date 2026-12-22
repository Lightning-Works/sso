/** A refusal the user should read. Anything else becomes a general "try again". */
export class MirrorError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export const ALREADY = 'This Portal was already mirrored to that chain.'
export const LATER = "We couldn't check that right now. Please try again in a minute."
