import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** An error with a machine-readable code the web app can act on. */
export class CodedError extends HTTPException {
  constructor(
    status: ContentfulStatusCode,
    readonly code: string,
    message: string
  ) {
    super(status, { message });
  }
}
