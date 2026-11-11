export class AppError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    // WHY: the logger and UI key off `name` to tell error kinds apart; the default is "Error".
    this.name = new.target.name;
    this.code = code;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super('NOT_FOUND', message);
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super('VALIDATION', message);
  }
}

export class SyncError extends AppError {
  // WHY: null means the request never got a response (offline/network failure), which callers retry differently from HTTP errors.
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super('SYNC', message);
    this.status = status;
  }
}

export class SwapTargetRequiredError extends AppError {
  constructor(message = 'A swap target exercise is required to perform this action') {
    super('SWAP_TARGET_REQUIRED', message);
  }
}

// The two ways a routine's own setup blocks starting it; the UI points the user at the Routines editor
// for these rather than showing a generic failure.
export class EmptyRoutineError extends ValidationError {}

export class MissingExerciseError extends NotFoundError {}
