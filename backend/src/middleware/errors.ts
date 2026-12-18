import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError } from "zod";
import type { Logger } from "pino";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Wraps an async handler so rejected promises reach the error handler (works on Express 4 and 5). */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Not found" } });
};

/** Never leaks stack traces or internals. Unknown errors are logged and returned as a generic 500. */
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: { code: "invalid_input", message: "Invalid input", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
      });
      return;
    }
    log.error({ err }, "unhandled error");
    res.status(500).json({ error: { code: "internal", message: "Internal server error" } });
  };
}
