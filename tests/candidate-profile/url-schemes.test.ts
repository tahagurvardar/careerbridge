import { describe, expect, it } from "vitest";

import { createCandidateProfileSchemas } from "@/features/candidate-profile/schemas";
import { candidate as en } from "@/i18n/dictionaries/en/candidate";
import { validation } from "@/i18n/dictionaries/en/validation";

// Profile links are rendered as hrefs for recruiters, so a non-http(s) scheme
// (javascript:, data:, vbscript:, file:) must be rejected by the server schema
// itself, not only by client-side form validation.
describe("candidate profile URL fields accept only http(s)", () => {
  const { basicProfileSchema } = createCandidateProfileSchemas(validation, en);
  const base = { headline: "", location: "", bio: "" };

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.test/file",
    "//evil.example.test/x",
    "not a url",
  ])("rejects %j in every link field", (value) => {
    for (const field of ["websiteUrl", "linkedinUrl", "githubUrl"] as const) {
      const result = basicProfileSchema.safeParse({
        ...base,
        websiteUrl: "",
        linkedinUrl: "",
        githubUrl: "",
        [field]: value,
      });
      expect(result.success, `${field}=${value}`).toBe(false);
    }
  });

  it("accepts and normalizes real http(s) links", () => {
    const parsed = basicProfileSchema.parse({
      ...base,
      websiteUrl: " https://aylin.example.test ",
      linkedinUrl: "http://www.linkedin.com/in/aylin",
      githubUrl: "",
    });
    expect(parsed.websiteUrl).toBe("https://aylin.example.test/");
    expect(parsed.githubUrl).toBe("");
  });
});
