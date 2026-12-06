// Deterministic, explainable category suggestions (Architecture §17.4).
// Order: user rules (priority, first match) → history → none. No regex (ADR-018).

export type Rule = {
  id: string;
  priority: number;
  matchField: "DESCRIPTION" | "PAYEE";
  matchType: "CONTAINS" | "STARTS_WITH" | "EQUALS";
  pattern: string; // normalized
  categoryId: string;
  categoryName: string;
  enabled: boolean;
};

export type HistoryStat = { categoryId: string; categoryName: string; count: number };

export type Suggestion = {
  categoryId: string;
  source: "RULE" | "HISTORY" | "NONE";
  reason: string;
};

/** Lower-case, strip long digit runs and reference-like tokens, collapse whitespace. */
export function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\d{4,}/g, " ")
    .replace(/[^\p{L}\p{N}\s&.'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matches(rule: Rule, text: string): boolean {
  if (!text) return false;
  switch (rule.matchType) {
    case "EQUALS":
      return text === rule.pattern;
    case "STARTS_WITH":
      return text.startsWith(rule.pattern);
    case "CONTAINS":
      return text.includes(rule.pattern);
  }
}

export const HISTORY_MIN_OCCURRENCES = 2;
export const HISTORY_MIN_AGREEMENT = 0.7;

export function suggestCategory(input: {
  payee?: string | null;
  description?: string | null;
  rules: readonly Rule[];
  history: readonly HistoryStat[];
}): Suggestion | null {
  const payee = normalizeText(input.payee);
  const description = normalizeText(input.description);

  const ordered = [...input.rules].filter((r) => r.enabled).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  for (const rule of ordered) {
    const text = rule.matchField === "PAYEE" ? payee : description;
    if (matches(rule, text)) {
      const how = rule.matchType === "CONTAINS" ? "contains" : rule.matchType === "STARTS_WITH" ? "starts with" : "equals";
      return {
        categoryId: rule.categoryId,
        source: "RULE",
        reason: `Rule: ${rule.matchField.toLowerCase()} ${how} "${rule.pattern}" → ${rule.categoryName}`,
      };
    }
  }

  const total = input.history.reduce((acc, h) => acc + h.count, 0);
  const top = [...input.history].sort((a, b) => b.count - a.count)[0];
  if (top && top.count >= HISTORY_MIN_OCCURRENCES && top.count / total >= HISTORY_MIN_AGREEMENT) {
    return {
      categoryId: top.categoryId,
      source: "HISTORY",
      reason: `Previously categorized ${top.count}× as ${top.categoryName}`,
    };
  }
  return null;
}
