import { describe, expect, it } from "vitest";
import { normalizeText, suggestCategory, type Rule } from "./categorize";

const rule = (over: Partial<Rule>): Rule => ({
  id: "r1",
  priority: 100,
  matchField: "DESCRIPTION",
  matchType: "CONTAINS",
  pattern: "netflix",
  categoryId: "subs",
  categoryName: "Subscriptions",
  enabled: true,
  ...over,
});

describe("normalizeText", () => {
  it("lower-cases, strips long digit runs and punctuation", () => {
    expect(normalizeText("  NETFLIX.COM  *123456789  ")).toBe("netflix.com");
  });
});

describe("suggestCategory", () => {
  it("first matching rule by priority wins, with an explanation", () => {
    const result = suggestCategory({
      description: "Netflix monthly",
      rules: [rule({ id: "a", priority: 200, categoryId: "other", categoryName: "Other" }), rule({ id: "b", priority: 10 })],
      history: [],
    });
    expect(result).toEqual({ categoryId: "subs", source: "RULE", reason: 'Rule: description contains "netflix" → Subscriptions' });
  });

  it("disabled rules are ignored", () => {
    expect(suggestCategory({ description: "netflix", rules: [rule({ enabled: false })], history: [] })).toBeNull();
  });

  it("uses history with ≥2 occurrences and ≥70% agreement", () => {
    expect(
      suggestCategory({ payee: "Cafe", rules: [], history: [{ categoryId: "meals", categoryName: "Meals", count: 3 }] }),
    ).toMatchObject({ source: "HISTORY", categoryId: "meals" });
    expect(
      suggestCategory({
        payee: "Cafe",
        rules: [],
        history: [
          { categoryId: "meals", categoryName: "Meals", count: 2 },
          { categoryId: "office", categoryName: "Office", count: 2 },
        ],
      }),
    ).toBeNull();
  });
});
