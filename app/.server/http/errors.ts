/**
 * Typed application errors. `publicMessage` is the only text a client ever sees;
 * internal details (stack traces, vendor responses, config) stay in server logs,
 * and those logs are scrubbed of secrets (see security/redact.ts).
 */

import { securityRepository } from "../repositories/securityRepository";
import { applyApiHeaders } from "./headers";

export class AppError extends Error {
  /** Extra response headers (e.g. Retry-After on 429). */
  headers: Record<string, string> = {};

  constructor(
    readonly status: number,
    readonly publicMessage: string,
    internalMessage?: string,
  ) {
    super(internalMessage ?? publicMessage);
    this.name = "AppError";
  }
}

export const badRequest = (message = "Invalid request") => new AppError(400, message);
export const forbidden = (message = "You do not have access to this resource") => new AppError(403, message);
export const notFound = (message = "Not found") => new AppError(404, message);
export const conflict = (message: string) => new AppError(409, message);
export const methodNotAllowed = () => new AppError(405, "Method not allowed");

/**
 * Convert any thrown value into a safe JSON Response.
 * Responses thrown by Shopify auth (redirects, 401 with reauth headers) pass through untouched.
 */
export function toErrorResponse(error: unknown): Response {
  if (error instanceof Response) return error;
  if (error instanceof AppError) {
    if (error.status === 400) securityRepository.record("invalid_input");
    if (error.status === 405) securityRepository.record("wrong_method");
    return applyApiHeaders(Response.json({ error: error.publicMessage }, { status: error.status, headers: error.headers }));
  }
  console.error("[unhandled]", error);
  return applyApiHeaders(Response.json({ error: "Something went wrong" }, { status: 500 }));
}

/** Run a loader/action body and map failures to safe responses. */
export async function handle<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw toErrorResponse(error);
  }
}
