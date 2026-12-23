import type { ZodType, output } from "zod";

/** Parses with a shared zod schema; ZodError is mapped to a 422 by the global exception filter. */
export function parse<S extends ZodType>(schema: S, value: unknown): output<S> {
  return schema.parse(value);
}
