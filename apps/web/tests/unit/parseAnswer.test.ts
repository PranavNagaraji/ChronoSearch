import { describe, expect, it } from "vitest";
import { parseAnswer } from "@/lib/parseAnswer";

describe("parseAnswer", () => {
  it("splits the four labelled sections and keeps citation markers", () => {
    const parsed = parseAnswer(
      [
        "Answer: The allowance was $300 [1].",
        "",
        "Evidence: The policy states $300 [1].",
        "",
        "Source: Remote Work Policy, v1",
        "",
        "Limitations: Only one version was in force.",
      ].join("\n"),
    );
    expect(parsed).toEqual({
      answer: "The allowance was $300 [1].",
      evidence: "The policy states $300 [1].",
      source: "Remote Work Policy, v1",
      limitations: "Only one version was in force.",
    });
  });

  it("accepts bold and heading-style labels", () => {
    const parsed = parseAnswer("**Answer:** Two days [1].\n\n## Sources: HR handbook");
    expect(parsed.answer).toBe("Two days [1].");
    expect(parsed.source).toBe("HR handbook");
  });

  it("drops a 'None identified' limitations section", () => {
    expect(parseAnswer("Answer: Yes.\n\nLimitations: None identified").limitations).toBeUndefined();
  });

  it("returns unlabelled text as the answer", () => {
    expect(parseAnswer("I couldn't find relevant evidence valid for the requested date.")).toEqual({
      answer: "I couldn't find relevant evidence valid for the requested date.",
    });
  });
});
