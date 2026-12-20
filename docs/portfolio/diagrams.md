# Diagrams

Mermaid sources live next to this file (`diagrams/*.mmd`) and are embedded below so GitHub renders them. **They were not rendered or syntax-checked locally** (no renderer is installed in this repository); the ER diagram is generated from the schema, the others are hand-written.

## System architecture

One deployable Next.js application. Pages authorize on every request, mutations re-check ownership inside transactions, secrets in account emails never touch the outbox, and CV bytes are only served through a re-authorizing route.

```mermaid
flowchart TB
  subgraph Client["Browser"]
    UI["Localized UI<br/>(Server Components + small client islands)"]
  end

  subgraph Edge["Next.js 16 application (single deployable)"]
    Proxy["proxy.ts<br/>locale routing, x-cb-locale"]
    Pages["App Router pages<br/>authorize on every request"]
    Actions["Server Actions<br/>Zod validation, role check"]
    Routes["Route Handlers<br/>/api/auth (allow-listed)<br/>/api/documents/:id/download<br/>/api/internal/email-dispatch/cron<br/>/api/health"]
    Headers["Security headers + CSP"]
  end

  subgraph Domain["src/features/* (domain modules)"]
    Rules["Pure rules<br/>lifecycle, eligibility, schemas"]
    Mut["Mutations<br/>ownership re-check, compare-and-set,<br/>Serializable where needed"]
    Data["Scoped reads<br/>candidate / owner / admin"]
  end

  Auth["Better Auth<br/>DB sessions, hashed reset tokens,<br/>DB-backed rate limiter"]
  DB[("PostgreSQL<br/>via Prisma 7 + adapter-pg")]
  Store[("Private object storage<br/>S3-compatible, SigV4")]
  Outbox["Email outbox<br/>idempotent claim, retry, dead letter"]
  Mail["Email provider<br/>Resend (prod) / capture (local E2E)"]

  UI --> Proxy --> Pages
  UI --> Actions
  UI --> Routes
  Pages --> Data
  Actions --> Rules
  Actions --> Mut
  Routes --> Auth
  Actions --> Auth
  Mut --> DB
  Data --> DB
  Auth --> DB
  Mut --> Outbox
  Outbox --> DB
  Routes -->|"cron dispatch"| Outbox --> Mail
  Auth -->|"verification / reset links<br/>(never stored in outbox)"| Mail
  Mut --> Store
  Routes -->|"re-authorized download"| Store
  Edge --- Headers
```

## Database relationships

Generated from `prisma/schema.prisma` by `node scripts/generate-er-diagram.mjs`, so every edge is a real foreign key (32 models, 56 relationships). Optional foreign keys use `|o`. Columns are omitted for readability; see the schema.

```mermaid
erDiagram
  ApplicationNote ||--o{ ApplicationNoteRevision : "note"
  CandidateDocument |o--o{ JobApplication : "resumeDocument"
  CandidateDocument ||--o{ CandidateDocumentAccessLog : "document"
  CandidateDocument ||--o{ CandidateResume : "document"
  CandidateProfile ||--o{ CandidateSkill : "candidateProfile"
  CandidateProfile ||--o{ Education : "candidateProfile"
  CandidateProfile ||--o{ Experience : "candidateProfile"
  Company |o--o{ AdminAuditEvent : "targetCompany"
  Company |o--o{ EmailOutbox : "company"
  Company |o--o{ Notification : "company"
  Company ||--o{ CompanyInvitation : "company"
  Company ||--o{ CompanyMembership : "company"
  Company ||--o{ CompanyMembershipEvent : "company"
  Company ||--o{ Job : "company"
  CompanyInvitation |o--o{ CompanyMembershipEvent : "invitation"
  CompanyInvitation |o--o{ EmailOutbox : "invitation"
  EmailOutbox ||--o{ EmailDeliveryAttempt : "outbox"
  Interview ||--o{ InterviewEvent : "interview"
  Job |o--o{ AdminAuditEvent : "targetJob"
  Job |o--o{ Notification : "job"
  Job ||--o{ JobApplication : "job"
  Job ||--o{ JobSkill : "job"
  Job ||--o{ SavedJob : "job"
  JobApplication |o--o{ CandidateDocumentAccessLog : "application"
  JobApplication |o--o{ EmailOutbox : "application"
  JobApplication |o--o{ Notification : "application"
  JobApplication ||--o{ ApplicationNote : "application"
  JobApplication ||--o{ ApplicationStatusHistory : "application"
  JobApplication ||--o{ Interview : "application"
  Skill ||--o{ CandidateSkill : "skill"
  Skill ||--o{ JobSkill : "skill"
  User |o--o{ AdminAuditEvent : "actor"
  User |o--o{ AdminAuditEvent : "targetUser"
  User |o--o{ ApplicationNote : "author"
  User |o--o{ ApplicationNoteRevision : "actor"
  User |o--o{ ApplicationStatusHistory : "changedBy"
  User |o--o{ CompanyInvitation : "invitedBy"
  User |o--o{ CompanyMembershipEvent : "actor"
  User |o--o{ CompanyMembershipEvent : "subject"
  User |o--o{ EmailOutbox : "recipient"
  User |o--o{ Interview : "organizer"
  User |o--o{ InterviewEvent : "actor"
  User |o--o{ Notification : "actor"
  User ||--o{ Account : "user"
  User ||--o{ CandidateDocument : "candidate"
  User ||--o{ CandidateDocumentAccessLog : "actor"
  User ||--o{ CandidateProfile : "user"
  User ||--o{ CandidateResume : "candidate"
  User ||--o{ CompanyInvitation : "invitee"
  User ||--o{ CompanyMembership : "user"
  User ||--o{ JobApplication : "candidate"
  User ||--o{ Notification : "recipient"
  User ||--o{ RecruiterProfile : "user"
  User ||--o{ SavedJob : "candidate"
  User ||--o{ Session : "user"
  User ||--o{ UserEmailPreference : "user"
  Account {
    string id
  }
  AdminAuditEvent {
    string id
  }
  ApplicationNote {
    string id
  }
  ApplicationNoteRevision {
    string id
  }
  ApplicationStatusHistory {
    string id
  }
  CandidateDocument {
    string id
  }
  CandidateDocumentAccessLog {
    string id
  }
  CandidateProfile {
    string id
  }
  CandidateResume {
    string id
  }
  CandidateSkill {
    string id
  }
  Company {
    string id
  }
  CompanyInvitation {
    string id
  }
  CompanyMembership {
    string id
  }
  CompanyMembershipEvent {
    string id
  }
  Education {
    string id
  }
  EmailDeliveryAttempt {
    string id
  }
  EmailOutbox {
    string id
  }
  Experience {
    string id
  }
  Interview {
    string id
  }
  InterviewEvent {
    string id
  }
  Job {
    string id
  }
  JobApplication {
    string id
  }
  JobSkill {
    string id
  }
  Notification {
    string id
  }
  RateLimit {
    string id
  }
  RecruiterProfile {
    string id
  }
  SavedJob {
    string id
  }
  Session {
    string id
  }
  Skill {
    string id
  }
  User {
    string id
  }
  UserEmailPreference {
    string id
  }
  Verification {
    string id
  }
```

## Candidate workflow

From registration to application tracking.

```mermaid
flowchart LR
  A["Register as Candidate<br/>(role allow-list)"] --> B["Verification email<br/>(not enforced by default)"]
  B --> C["Sign in<br/>rate limited, DB session"]
  C --> D["Build profile<br/>headline, location, skills,<br/>education, experience"]
  D --> E["Upload CV (PDF)<br/>private storage"]
  C --> F["Search jobs<br/>keyword, location, type, workplace"]
  F --> G["Save job"]
  F --> H["Apply<br/>profile complete?"]
  D --> H
  H -->|"one per job<br/>unique + atomic"| I["Application SUBMITTED<br/>CV snapshot attached"]
  I --> J["Track status<br/>history + notifications + email"]
  J --> K{"Interview scheduled?"}
  K -->|yes| L["Accept / decline<br/>reschedule asks again"]
  J --> M["Withdraw (final)"]
  C -.-> R["Forgot password<br/>single-use link, sessions revoked"]
```

## Recruiter workflow

From company creation to hiring decisions.

```mermaid
flowchart LR
  A["Register as Recruiter"] --> B["Recruiter profile"]
  B --> C["Create company<br/>(private, owner)"]
  C --> D["Publish company profile"]
  C --> T["Team: invite recruiters,<br/>promote, transfer ownership<br/>(last-owner rule)"]
  D --> E["Create job (draft)<br/>add required skills"]
  E --> F["Publish job<br/>completeness checks"]
  F --> G["Applications arrive<br/>owners notified"]
  G --> H["Review profile + CV<br/>private notes (history kept)"]
  H --> I["Pipeline<br/>SUBMITTED → UNDER_REVIEW → INTERVIEW<br/>→ OFFER → HIRED, or REJECTED"]
  I --> J["Schedule interview<br/>conflict checks, versioned"]
  J --> K["Candidate responds<br/>reschedule / cancel / complete"]
  F --> L["Close job<br/>(removed from discovery)"]
  L --> M["Archive (read-only, final)"]
```

## Admin workflow

Moderation with immutable audit history.

```mermaid
flowchart LR
  A["Admin account<br/>created only by guarded bootstrap<br/>(never public registration)"] --> B["Sign in"]
  B --> C["Trust and moderation overview<br/>bounded counts"]
  C --> D["Users"]
  C --> E["Companies"]
  C --> F["Jobs"]
  C --> G["Platform analytics"]
  D --> H["Suspend / restore user<br/>reason required, version check"]
  E --> I["Hide / restore company<br/>(its jobs leave discovery)"]
  F --> J["Hide / restore job<br/>(new applications blocked)"]
  H --> K["Sessions revoked on suspend"]
  H --> L["Immutable audit event"]
  I --> L
  J --> L
  L --> M["Audit log view"]
  H -.->|"admins and self<br/>cannot be targeted"| X["Refused"]
```
