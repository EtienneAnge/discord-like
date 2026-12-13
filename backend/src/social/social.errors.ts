export type SocialErrorCode =
  | "VALIDATION_ERROR"
  | "SELF_FRIEND_REQUEST"
  | "SELF_FRIEND_REMOVAL"
  | "ALREADY_FRIENDS"
  | "DUPLICATE_FRIEND_REQUEST"
  | "FRIEND_REQUEST_NOT_FOUND"
  | "FRIEND_REQUEST_ALREADY_RESOLVED"
  | "FRIENDSHIP_NOT_FOUND"
  | "FORBIDDEN_ACTION";

export class SocialError extends Error {
  readonly statusCode: number;
  readonly code: SocialErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: SocialErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SocialError";
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
