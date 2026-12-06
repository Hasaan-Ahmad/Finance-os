// Typed application errors (Architecture §24). Mapped centrally to form state
// or HTTP Problem Details; never leak stack traces or SQL to users.

export type FieldErrors = Record<string, string>;

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus: number,
    public readonly fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, fieldErrors?: FieldErrors) {
    super("VALIDATION_FAILED", message, 400, fieldErrors);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "You don't have permission to do that.") {
    super("FORBIDDEN", message, 403);
  }
}

/** Also used for records in other workspaces: never reveal existence. */
export class NotFoundError extends AppError {
  constructor(message = "Not found.") {
    super("NOT_FOUND", message, 404);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super(code, message, 409);
  }
}

export class DomainRuleError extends AppError {
  constructor(code: string, message: string, fieldErrors?: FieldErrors) {
    super(code, message, 422, fieldErrors);
  }
}

/** Result shape returned by Server Actions to forms. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; code: string; fieldErrors?: FieldErrors };

export function toActionError(error: unknown): Extract<ActionResult, { ok: false }> {
  if (error instanceof AppError) {
    return { ok: false, error: error.message, code: error.code, fieldErrors: error.fieldErrors };
  }
  // Unexpected: log server-side only.
  console.error(error);
  return { ok: false, error: "Something went wrong. Please try again.", code: "UNEXPECTED" };
}
