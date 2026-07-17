import { uuidSchema } from "../domain/common";

export function isValidUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}
