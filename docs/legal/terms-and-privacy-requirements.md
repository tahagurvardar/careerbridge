# Terms of Service and Privacy Policy — status and requirements

**This document contains no legal text and is not legal advice.** CareerBridge's Terms of Service and Privacy Policy must be written or approved by the project owner (and reviewed by qualified counsel in the relevant jurisdictions). Engineering has deliberately not drafted them: policies written without that review could be inaccurate and would still read as binding. This page records what the software does today, what only the owner can decide, and the engineering work that follows once approved texts exist.

## 1. Current state (verified in the repository)

| Fact                                                                                                                                                                        | Evidence                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Registration requires ticking "I accept the Terms of Service and Privacy Policy."                                                                                           | `src/features/auth/schemas.ts` (`termsAccepted`), `registration-form.tsx`    |
| The label has **no links**, and no `/terms` or `/privacy` route, page or footer link exists.                                                                                | No matching routes under `src/app`; `site-footer.tsx` has no such links      |
| Acceptance is validated client- and server-side but is **not recorded**: no timestamp, no document version, nothing stored on the account.                                  | No field in `prisma/schema.prisma`; `registerUserAction` does not persist it |
| There is **no account deletion or data export** feature for users.                                                                                                          | No such action or route in `src`                                             |
| No analytics, advertising or tracking scripts are loaded (verified by the strict CSP and by the E2E violation checks), and no third-party requests are made by the browser. | `src/lib/security-headers.ts`, E2E `08`                                      |

Consequence: users are asked to accept documents they cannot read, and the service cannot show later what was accepted or when. Both are legal and trust gaps; neither is an engineering defect that code alone can close.

## 2. What the system processes (for the owner and counsel)

Derived from the schema and code, not from a policy.

| Category              | Data                                                                                                                                                                                    | Where                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Account               | Name, email, password hash, role, language preference, account status, verification state                                                                                               | `user`, `account`                                                  |
| Sessions and security | Session token hash, IP address and user agent per session; transient rate-limit counters keyed by IP address (pruned after about an hour); hashed password-reset tokens                 | `session`, `rateLimit`, `verification`                             |
| Candidate             | Headline, location, bio, links, education, experience, skills, **CV files** (private object storage), cover letters, applications and status history, saved jobs                        | `candidate_*`, `job_application`, storage                          |
| Recruiter and company | Job title, bio, LinkedIn URL, company profile, team membership and invitations, jobs, **private notes about candidates** (with revision history), interview schedules and meeting links | `recruiter_profile`, `company*`, `application_note*`, `interview*` |
| Communications        | In-app notifications; queued/sent transactional email (recipient address and content) and delivery attempts                                                                             | `notification`, `email_outbox`                                     |
| Moderation            | Admin audit events with reasons                                                                                                                                                         | `admin_audit_event`                                                |
| Browser storage       | Session cookie (HTTP-only), language cookie `cb_locale`, theme preference in local storage                                                                                              | `src/i18n/cookie.ts`, `next-themes`                                |

Planned processors named in the deployment documentation (none verified in production): Vercel (hosting), Neon or another managed PostgreSQL, an S3-compatible object store, Resend (email).

## 3. Decisions only the owner and counsel can make

1. Who is the legal entity/data controller, its address and contact point, and any representative requirements.
2. Which jurisdictions apply (users and the interface cover English, Turkish, Azerbaijani and Russian), and which regimes follow (for example GDPR/UK GDPR, Türkiye KVKK, Azerbaijani law).
3. Lawful bases, purposes, and whether recruiters are independent controllers of the candidate data they receive.
4. Retention periods for each category above (applications, CV versions, internal notes, audit events, email outbox rows, sessions).
5. Rights handling: how users request access, correction, export and deletion, and the response process. **The product currently has no deletion or export capability**, so any commitment in a policy must be matched by implementation or a manual procedure.
6. International transfers and processor agreements (hosting, database, storage, email).
7. Minimum age, acceptable-use rules, moderation and appeal policy, liability, governing law and dispute terms.
8. Cookie and storage disclosure (currently only strictly necessary items are used; confirm with counsel).
9. Breach-notification process and contact.
10. Which languages the documents will be published in, and who approves each translation.

## 4. Engineering work once approved text exists

1. Publish localized `/terms` and `/privacy` routes from owner-approved, versioned content in the repository (rendered as plain, escaped text), linked from the registration checkbox, footer and account emails, with `noindex` decisions made explicitly.
2. Record acceptance: store document type, version (or content hash) and timestamp per account (additive migration), written in the same transaction as account creation; include tests that an acceptance row exists and cannot be forged by the client.
3. Version changes: a re-acceptance prompt after sign-in when the accepted version is older than the published one.
4. Implement whatever rights the policy promises (export, deletion) with tests, or document the manual procedure and owner.
5. Add E2E coverage: links resolve in all four locales, the checkbox links open the documents, acceptance is stored, accessibility scan passes.
6. Record the owner's and counsel's sign-off (who, when, which version) in the repository.

## 5. Interim options (owner decision; not changed here)

- Leave registration as it is, with the gap known and tracked as a launch gate; or
- Remove the acceptance requirement until the documents exist, so users are not asked to accept nothing; or
- Publish a minimal owner-approved notice that states plainly that final terms are pending.

Until one of these is chosen and the documents exist, CareerBridge should not be described as ready for a public launch that collects real personal data.
