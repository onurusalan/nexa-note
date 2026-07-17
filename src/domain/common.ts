import { z } from "zod";

export const uuidSchema = z.string().uuid();
export const nullableUuidSchema = uuidSchema.nullable();

/** ISO-8601 / RFC 3339 UTC timestamp, matching `Date.prototype.toISOString()`. */
export const isoTimestampSchema = z.string().datetime();

export function nowIso(): string {
  return new Date().toISOString();
}

export function generateId(): string {
  return crypto.randomUUID();
}
