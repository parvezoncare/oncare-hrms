import type { ScopeType } from "@peopleos/shared-types";

/**
 * Grant-shape check. Duplicated (not imported) from business-rules on purpose so that the
 * validation package stays free of runtime dependencies on other workspace packages other
 * than shared-types. The API additionally asserts both implementations agree.
 */
export function validateGrantShape(input: {
  scopeType: ScopeType;
  legalEntityId?: string | null;
  centreId?: string | null;
}): string | null {
  switch (input.scopeType) {
    case "LEGAL_ENTITY":
      if (!input.legalEntityId) return "LEGAL_ENTITY scope requires legalEntityId";
      if (input.centreId) return "LEGAL_ENTITY scope must not carry centreId";
      return null;
    case "CENTRE":
      if (!input.centreId) return "CENTRE scope requires centreId";
      if (input.legalEntityId) return "CENTRE scope must not carry legalEntityId";
      return null;
    default:
      if (input.legalEntityId || input.centreId) return `${input.scopeType} scope must not carry scope identifiers`;
      return null;
  }
}
