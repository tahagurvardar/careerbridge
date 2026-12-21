import "dotenv/config";

import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type { ValidatedInterviewSchedule } from "@/features/interviews/schemas";

vi.mock("server-only", () => ({}));

// Phase 2 RBAC regression suite. It drives the same mutation and data
// functions the Server Actions and route handlers delegate to, against the
// disposable PostgreSQL database, and asserts that identity and ownership are
// enforced from server state — wrong role, wrong company, and non-owner
// members are all refused, and refusals leave the data untouched.

const testPrefix = `cb-rbac-${Date.now()}-${randomBytes(4).toString("hex")}`;
const databaseIntegrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true" &&
  Boolean(process.env.TEST_DATABASE_URL);
const databaseDescribe = databaseIntegrationEnabled
  ? describe.sequential
  : describe.skip;

type Role = "CANDIDATE" | "RECRUITER" | "ADMIN";
type Mutations = {
  jobs: typeof import("@/features/jobs/server/mutations");
  applications: typeof import("@/features/applications/server/mutations");
  interviews: typeof import("@/features/interviews/server/mutations");
  notes: typeof import("@/features/application-notes/server/mutations");
  team: typeof import("@/features/company-team/server/mutations");
  companies: typeof import("@/features/recruiter-company/server/mutations");
  documents: typeof import("@/features/candidate-documents/server/mutations");
  admin: typeof import("@/features/admin/server/mutations");
  appData: typeof import("@/features/applications/server/data");
  interviewData: typeof import("@/features/interviews/server/data");
  noteData: typeof import("@/features/application-notes/server/data");
};

let prisma: PrismaClient;
let m: Mutations;

const ids = {} as Record<
  | "candidateA"
  | "candidateB"
  | "recruiterA"
  | "recruiterB"
  | "memberA"
  | "admin"
  | "companyA"
  | "companyB"
  | "jobA"
  | "applicationA"
  | "interviewA"
  | "noteA"
  | "documentA"
  | "membershipMemberA"
  | "skillId",
  string
>;

const as = (userId: string, role: Role) => ({ userId, role }) as const;
const actors = () => ({
  candidateA: as(ids.candidateA, "CANDIDATE"),
  candidateB: as(ids.candidateB, "CANDIDATE"),
  recruiterA: as(ids.recruiterA, "RECRUITER"),
  recruiterB: as(ids.recruiterB, "RECRUITER"),
  memberA: as(ids.memberA, "RECRUITER"),
  admin: as(ids.admin, "ADMIN"),
});

const schedule = (hoursFromNow: number): ValidatedInterviewSchedule => {
  const startAt = new Date(Date.now() + (hoursFromNow + 24 * 40) * 3_600_000);
  return {
    title: "RBAC interview",
    format: "VIDEO",
    startAt,
    endAt: new Date(startAt.getTime() + 3_600_000),
    timeZone: "Europe/Istanbul",
    location: null,
    meetingUrl: "https://meet.example.test/rbac",
    instructions: null,
  };
};

const jobContent = {
  title: `${testPrefix} Job`,
  summary: "Summary",
  description: "Description",
  responsibilities: "Responsibilities",
  requirements: "Requirements",
  location: "Baku",
  employmentType: "FULL_TIME" as const,
  workplaceType: "HYBRID" as const,
  experienceLevel: "MID" as const,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: "",
  applicationDeadline: "",
};

async function snapshot() {
  const [job, application, interview, note, company] = await Promise.all([
    prisma.job.findUniqueOrThrow({ where: { id: ids.jobA } }),
    prisma.jobApplication.findUniqueOrThrow({
      where: { id: ids.applicationA },
    }),
    prisma.interview.findUniqueOrThrow({ where: { id: ids.interviewA } }),
    prisma.applicationNote.findUniqueOrThrow({ where: { id: ids.noteA } }),
    prisma.company.findUniqueOrThrow({ where: { id: ids.companyA } }),
  ]);
  const [jobSkills, interviews, notes, memberships, invitations] =
    await Promise.all([
      prisma.jobSkill.count({ where: { jobId: ids.jobA } }),
      prisma.interview.count({ where: { applicationId: ids.applicationA } }),
      prisma.applicationNote.count({
        where: { applicationId: ids.applicationA },
      }),
      prisma.companyMembership.count({ where: { companyId: ids.companyA } }),
      prisma.companyInvitation.count({ where: { companyId: ids.companyA } }),
    ]);
  return JSON.stringify({
    job,
    application,
    interview,
    note,
    company,
    jobSkills,
    interviews,
    notes,
    memberships,
    invitations,
  });
}

/** Asserts the call is refused with one of the codes AND changed nothing. */
async function expectDenied(
  run: () => Promise<unknown>,
  codes: string[] = ["FORBIDDEN", "NOT_FOUND"],
) {
  const before = await snapshot();
  await expect(run()).rejects.toMatchObject({
    code: expect.stringMatching(new RegExp(`^(${codes.join("|")})$`)),
  });
  expect(await snapshot()).toBe(before);
}

databaseDescribe("RBAC and ownership boundaries", () => {
  beforeAll(async () => {
    const [
      prismaModule,
      jobs,
      applications,
      interviews,
      notes,
      team,
      companies,
      documents,
      admin,
      appData,
      interviewData,
      noteData,
    ] = await Promise.all([
      import("@/lib/prisma"),
      import("@/features/jobs/server/mutations"),
      import("@/features/applications/server/mutations"),
      import("@/features/interviews/server/mutations"),
      import("@/features/application-notes/server/mutations"),
      import("@/features/company-team/server/mutations"),
      import("@/features/recruiter-company/server/mutations"),
      import("@/features/candidate-documents/server/mutations"),
      import("@/features/admin/server/mutations"),
      import("@/features/applications/server/data"),
      import("@/features/interviews/server/data"),
      import("@/features/application-notes/server/data"),
    ]);
    prisma = prismaModule.createPrismaClientForConnectionString(
      process.env.TEST_DATABASE_URL!,
    );
    m = {
      jobs,
      applications,
      interviews,
      notes,
      team,
      companies,
      documents,
      admin,
      appData,
      interviewData,
      noteData,
    };

    const roles: [keyof typeof ids, Role][] = [
      ["candidateA", "CANDIDATE"],
      ["candidateB", "CANDIDATE"],
      ["recruiterA", "RECRUITER"],
      ["recruiterB", "RECRUITER"],
      ["memberA", "RECRUITER"],
      ["admin", "ADMIN"],
    ];
    for (const [label, role] of roles) {
      const user = await prisma.user.create({
        data: {
          id: `${testPrefix}-${label}`,
          name: `RBAC ${label}`,
          email: `${testPrefix}-${label}@example.test`,
          role,
          // Invitations require a verified address.
          emailVerified: true,
        },
        select: { id: true },
      });
      ids[label] = user.id;
    }

    const company = (name: string) => ({
      name: `${testPrefix} ${name}`,
      tagline: "Builds useful tools",
      description: "A complete integration-test company profile.",
      industry: "Technology",
      headquarters: "Baku",
      websiteUrl: "https://example.test/",
      companySize: "ELEVEN_TO_FIFTY" as const,
      foundedYear: 2020,
    });
    const a = await companies.createRecruiterCompany(
      prisma,
      as(ids.recruiterA, "RECRUITER"),
      company("A"),
    );
    const b = await companies.createRecruiterCompany(
      prisma,
      as(ids.recruiterB, "RECRUITER"),
      company("B"),
    );
    ids.companyA = a.id;
    ids.companyB = b.id;
    await companies.publishRecruiterCompany(
      prisma,
      as(ids.recruiterA, "RECRUITER"),
      ids.companyA,
    );

    const membership = await prisma.companyMembership.create({
      data: { userId: ids.memberA, companyId: ids.companyA, role: "MEMBER" },
      select: { id: true },
    });
    ids.membershipMemberA = membership.id;

    const job = await jobs.createJob(prisma, as(ids.recruiterA, "RECRUITER"), {
      companyId: ids.companyA,
      ...jobContent,
    });
    ids.jobA = job.id;
    await jobs.addJobSkill(
      prisma,
      as(ids.recruiterA, "RECRUITER"),
      ids.jobA,
      `${testPrefix} skill`,
    );
    await jobs.transitionJob(
      prisma,
      as(ids.recruiterA, "RECRUITER"),
      ids.jobA,
      "publish",
    );

    const documentRow = await prisma.candidateDocument.create({
      data: {
        candidateId: ids.candidateA,
        storageKey: `${testPrefix}/resume.pdf`,
        originalFilename: "resume.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        sha256: "a".repeat(64),
      },
      select: { id: true },
    });
    ids.documentA = documentRow.id;

    const application = await prisma.jobApplication.create({
      data: {
        jobId: ids.jobA,
        candidateId: ids.candidateA,
        status: "UNDER_REVIEW",
        resumeDocumentId: ids.documentA,
      },
      select: { id: true },
    });
    ids.applicationA = application.id;

    const interview = await m.interviews.scheduleInterview(
      prisma,
      as(ids.recruiterA, "RECRUITER"),
      ids.applicationA,
      schedule(1),
    );
    ids.interviewA = interview.id;

    const note = await m.notes.createApplicationNote(
      prisma,
      as(ids.recruiterA, "RECRUITER"),
      ids.applicationA,
      "Private recruiter note",
    );
    ids.noteA = note.id;
  }, 90_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.company.deleteMany({
      where: { name: { startsWith: testPrefix } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: testPrefix } },
    });
    await prisma.skill.deleteMany({
      where: {
        name: { startsWith: testPrefix },
        candidates: { none: {} },
        jobs: { none: {} },
      },
    });
    await prisma.$disconnect();
  }, 60_000);

  describe("vertical privilege escalation: wrong role", () => {
    it("refuses recruiter-only job operations to Candidates and Admins", async () => {
      const { candidateA, admin } = actors();
      for (const actor of [candidateA, admin]) {
        await expectDenied(() =>
          m.jobs.createJob(prisma, actor, {
            companyId: ids.companyA,
            ...jobContent,
          }),
        );
        await expectDenied(() =>
          m.jobs.transitionJob(prisma, actor, ids.jobA, "archive"),
        );
        await expectDenied(() =>
          m.jobs.updateJob(prisma, actor, ids.jobA, {
            ...jobContent,
            title: "hijacked",
          }),
        );
        await expectDenied(() =>
          m.jobs.addJobSkill(prisma, actor, ids.jobA, "injected skill"),
        );
      }
    });

    it("refuses application pipeline and interview control to Candidates and Admins", async () => {
      const { candidateA, admin } = actors();
      for (const actor of [candidateA, admin]) {
        await expectDenied(() =>
          m.applications.transitionApplicationByRecruiter(
            prisma,
            actor,
            ids.applicationA,
            "OFFER",
          ),
        );
        await expectDenied(() =>
          m.interviews.scheduleInterview(
            prisma,
            actor,
            ids.applicationA,
            schedule(10),
          ),
        );
        await expectDenied(() =>
          m.interviews.cancelInterview(prisma, actor, ids.interviewA, 1),
        );
        await expectDenied(() =>
          m.notes.createApplicationNote(prisma, actor, ids.applicationA, "x"),
        );
        await expectDenied(() =>
          m.companies.updateRecruiterCompany(prisma, actor, ids.companyA, {
            name: "hijacked",
          } as never),
        );
        await expectDenied(() =>
          m.team.createCompanyInvitation(prisma, actor, ids.companyA, {
            email: "someone@example.test",
          } as never),
        );
      }
    });

    it("refuses candidate-only operations to Recruiters and Admins", async () => {
      const { recruiterA, admin } = actors();
      const { slug: jobSlug } = await prisma.job.findUniqueOrThrow({
        where: { id: ids.jobA },
        select: { slug: true },
      });
      for (const actor of [recruiterA, admin]) {
        await expect(
          m.applications.createJobApplication(prisma, actor, jobSlug, "cover"),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          m.applications.withdrawJobApplication(
            prisma,
            actor,
            ids.applicationA,
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          m.interviews.respondToInterview(
            prisma,
            actor,
            ids.interviewA,
            1,
            "ACCEPTED" as never,
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
    });

    it("refuses admin moderation to Candidates and Recruiters, and never targets admins", async () => {
      const { candidateA, recruiterA, admin } = actors();
      const input = {
        targetId: ids.recruiterB,
        reasonCode: "SPAM",
        reasonNote: null,
        expectedVersion: 1,
      } as never;
      for (const actor of [candidateA, recruiterA]) {
        await expect(
          m.admin.moderateUserAccount(
            prisma,
            { ...actor, accountStatus: "ACTIVE" },
            "SUSPEND",
            input,
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      // The target is still active: no refusal changed it.
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { id: ids.recruiterB } }))
          .accountStatus,
      ).toBe("ACTIVE");

      // An admin cannot suspend themself or another admin.
      for (const target of [ids.admin]) {
        await expect(
          m.admin.moderateUserAccount(
            prisma,
            { ...admin, accountStatus: "ACTIVE" },
            "SUSPEND",
            {
              targetId: target,
              reasonCode: "SPAM",
              reasonNote: null,
              expectedVersion: 1,
            } as never,
          ),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      }
    });

    it("refuses a SUSPENDED admin", async () => {
      await expect(
        m.admin.moderateUserAccount(
          prisma,
          { ...actors().admin, accountStatus: "SUSPENDED" },
          "SUSPEND",
          {
            targetId: ids.recruiterB,
            reasonCode: "SPAM",
            reasonNote: null,
            expectedVersion: 1,
          } as never,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  });

  describe("horizontal escalation and IDOR: other company's recruiter", () => {
    it("treats another company's job, application, interview and notes as nonexistent", async () => {
      const { recruiterB } = actors();
      await expectDenied(() =>
        m.jobs.updateJob(prisma, recruiterB, ids.jobA, {
          ...jobContent,
          title: "hijacked",
        }),
      );
      await expectDenied(() =>
        m.jobs.transitionJob(prisma, recruiterB, ids.jobA, "archive"),
      );
      await expectDenied(() =>
        m.jobs.addJobSkill(prisma, recruiterB, ids.jobA, "injected skill"),
      );
      await expectDenied(() =>
        m.jobs.createJob(prisma, recruiterB, {
          companyId: ids.companyA,
          ...jobContent,
        }),
      );
      await expectDenied(() =>
        m.applications.transitionApplicationByRecruiter(
          prisma,
          recruiterB,
          ids.applicationA,
          "REJECTED",
        ),
      );
      await expectDenied(() =>
        m.interviews.scheduleInterview(
          prisma,
          recruiterB,
          ids.applicationA,
          schedule(20),
        ),
      );
      await expectDenied(() =>
        m.interviews.cancelInterview(prisma, recruiterB, ids.interviewA, 1),
      );
      await expectDenied(() =>
        m.interviews.rescheduleInterview(
          prisma,
          recruiterB,
          ids.interviewA,
          1,
          schedule(30),
        ),
      );
      await expectDenied(() =>
        m.interviews.completeInterview(prisma, recruiterB, ids.interviewA, 1),
      );
      await expectDenied(() =>
        m.notes.createApplicationNote(
          prisma,
          recruiterB,
          ids.applicationA,
          "cross-company note",
        ),
      );
      await expectDenied(() =>
        m.notes.editApplicationNote(
          prisma,
          recruiterB,
          ids.applicationA,
          ids.noteA,
          1,
          "tampered",
        ),
      );
      await expectDenied(() =>
        m.notes.deleteApplicationNote(
          prisma,
          recruiterB,
          ids.applicationA,
          ids.noteA,
          1,
        ),
      );
      await expectDenied(() =>
        m.companies.updateRecruiterCompany(prisma, recruiterB, ids.companyA, {
          name: "hijacked",
        } as never),
      );
    });

    it("does not leak other-company records through read paths", async () => {
      const { recruiterB, recruiterA } = actors();
      expect(
        await m.appData.getRecruiterApplication(
          prisma,
          recruiterB.userId,
          ids.applicationA,
        ),
      ).toBeNull();
      expect(
        await m.interviewData.getRecruiterInterview(
          prisma,
          recruiterB.userId,
          ids.interviewA,
        ),
      ).toBeNull();
      expect(
        await m.noteData.getApplicationNotes(
          prisma,
          recruiterB.userId,
          ids.applicationA,
        ),
      ).toBeNull();

      // Positive controls: the rightful owner sees all three.
      expect(
        await m.appData.getRecruiterApplication(
          prisma,
          recruiterA.userId,
          ids.applicationA,
        ),
      ).not.toBeNull();
      expect(
        await m.interviewData.getRecruiterInterview(
          prisma,
          recruiterA.userId,
          ids.interviewA,
        ),
      ).not.toBeNull();
      expect(
        (
          await m.noteData.getApplicationNotes(
            prisma,
            recruiterA.userId,
            ids.applicationA,
          )
        )?.active.length,
      ).toBeGreaterThan(0);
    });
  });

  describe("non-owner company MEMBER", () => {
    it("cannot mutate jobs, applications, interviews, notes or the team", async () => {
      const { memberA } = actors();
      await expectDenied(() =>
        m.jobs.transitionJob(prisma, memberA, ids.jobA, "archive"),
      );
      await expectDenied(() =>
        m.jobs.updateJob(prisma, memberA, ids.jobA, {
          ...jobContent,
          title: "member edit",
        }),
      );
      await expectDenied(() =>
        m.applications.transitionApplicationByRecruiter(
          prisma,
          memberA,
          ids.applicationA,
          "OFFER",
        ),
      );
      await expectDenied(() =>
        m.interviews.cancelInterview(prisma, memberA, ids.interviewA, 1),
      );
      await expectDenied(() =>
        m.notes.createApplicationNote(
          prisma,
          memberA,
          ids.applicationA,
          "member note",
        ),
      );
      await expectDenied(() =>
        m.companies.updateRecruiterCompany(prisma, memberA, ids.companyA, {
          name: "member edit",
        } as never),
      );
    });

    it("cannot promote themself, invite, or remove others", async () => {
      const { memberA } = actors();
      await expectDenied(() =>
        m.team.promoteCompanyMember(
          prisma,
          memberA,
          ids.companyA,
          ids.membershipMemberA,
        ),
      );
      await expectDenied(() =>
        m.team.transferCompanyOwnership(
          prisma,
          memberA,
          ids.companyA,
          ids.membershipMemberA,
        ),
      );
      await expectDenied(() =>
        m.team.createCompanyInvitation(prisma, memberA, ids.companyA, {
          email: `${testPrefix}-someone@example.test`,
        } as never),
      );
      const stored = await prisma.companyMembership.findUniqueOrThrow({
        where: { id: ids.membershipMemberA },
      });
      expect(stored.role).toBe("MEMBER");
    });

    it("an invitation can only be answered by the invited account", async () => {
      const invitation = await m.team.createCompanyInvitation(
        prisma,
        actors().recruiterA,
        ids.companyA,
        { email: `${testPrefix}-recruiterB@example.test` } as never,
      );
      const { invitationId } = invitation;

      // Another recruiter (and the inviting owner) cannot accept it.
      for (const intruder of [actors().memberA, actors().recruiterA]) {
        await expect(
          m.team.acceptCompanyInvitation(prisma, intruder, invitationId),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          m.team.declineCompanyInvitation(prisma, intruder, invitationId),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      }
      // A candidate account cannot either.
      await expect(
        m.team.acceptCompanyInvitation(
          prisma,
          actors().candidateA,
          invitationId,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      // The recruiter of company B cannot revoke company A's invitation.
      await expect(
        m.team.revokeCompanyInvitation(
          prisma,
          actors().recruiterB,
          ids.companyA,
          invitationId,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });

      const stored = await prisma.companyInvitation.findUniqueOrThrow({
        where: { id: invitationId },
      });
      expect(stored.status).toBe("PENDING");

      // Positive control: the invited recruiter accepts exactly once, as MEMBER.
      const accepted = await m.team.acceptCompanyInvitation(
        prisma,
        actors().recruiterB,
        invitationId,
      );
      expect(accepted.companyId).toBe(ids.companyA);
      const membership = await prisma.companyMembership.findFirstOrThrow({
        where: { userId: ids.recruiterB, companyId: ids.companyA },
      });
      expect(membership.role).toBe("MEMBER");
      await expect(
        m.team.acceptCompanyInvitation(
          prisma,
          actors().recruiterB,
          invitationId,
        ),
      ).rejects.toMatchObject({ code: "INVITATION_NOT_ACTIVE" });
    });
  });

  describe("horizontal escalation: other candidates", () => {
    it("lets candidates see and change only their own applications and interviews", async () => {
      const { candidateB, candidateA } = actors();

      expect(
        await m.appData.getCandidateApplication(
          prisma,
          candidateB.userId,
          ids.applicationA,
        ),
      ).toBeNull();
      expect(
        await m.interviewData.getCandidateInterview(
          prisma,
          candidateB.userId,
          ids.interviewA,
        ),
      ).toBeNull();

      await expect(
        m.applications.withdrawJobApplication(
          prisma,
          candidateB,
          ids.applicationA,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        m.interviews.respondToInterview(
          prisma,
          candidateB,
          ids.interviewA,
          1,
          "ACCEPTED" as never,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        m.documents.attachCurrentResumeToApplication(
          prisma,
          candidateB,
          ids.applicationA,
        ),
      ).rejects.toBeDefined();

      const stored = await prisma.jobApplication.findUniqueOrThrow({
        where: { id: ids.applicationA },
      });
      expect(stored.status).toBe("UNDER_REVIEW");
      expect(stored.resumeDocumentId).toBe(ids.documentA);

      // Positive control.
      expect(
        await m.appData.getCandidateApplication(
          prisma,
          candidateA.userId,
          ids.applicationA,
        ),
      ).not.toBeNull();
    });
  });

  describe("private CV downloads", () => {
    it("authorizes only the owner and the owning company's recruiter", async () => {
      const a = actors();
      const decision = (actor: ReturnType<typeof as> | null) =>
        m.documents.authorizeDocumentDownload(prisma, actor, ids.documentA);

      expect(await decision(null)).toBeNull();
      expect(await decision(a.candidateB)).toBeNull();
      expect(await decision(a.recruiterB)).toBeNull();
      expect(await decision(a.memberA)).toBeNull();
      expect(await decision(a.admin)).toBeNull();

      expect(await decision(a.candidateA)).toMatchObject({
        accessType: "OWNER_DOWNLOAD",
      });
      expect(await decision(a.recruiterA)).toMatchObject({
        accessType: "RECRUITER_APPLICATION_DOWNLOAD",
        applicationId: ids.applicationA,
      });
    });

    it("stops a recruiter reading a CV that was never attached to their application", async () => {
      const unattached = await prisma.candidateDocument.create({
        data: {
          candidateId: ids.candidateA,
          storageKey: `${testPrefix}/other.pdf`,
          originalFilename: "other.pdf",
          mimeType: "application/pdf",
          sizeBytes: 10,
          sha256: "b".repeat(64),
        },
        select: { id: true },
      });
      expect(
        await m.documents.authorizeDocumentDownload(
          prisma,
          actors().recruiterA,
          unattached.id,
        ),
      ).toBeNull();
    });
  });

  describe("state transitions cannot be user-controlled", () => {
    it("rejects illegal recruiter transitions and WITHDRAWN via the recruiter path", async () => {
      const { recruiterA } = actors();
      for (const target of ["HIRED", "SUBMITTED", "WITHDRAWN"] as const) {
        await expect(
          m.applications.transitionApplicationByRecruiter(
            prisma,
            recruiterA,
            ids.applicationA,
            target as never,
          ),
        ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
      }
      expect(
        (
          await prisma.jobApplication.findUniqueOrThrow({
            where: { id: ids.applicationA },
          })
        ).status,
      ).toBe("UNDER_REVIEW");
    });

    it("applies concurrent identical recruiter transitions at most once", async () => {
      const application = await prisma.jobApplication.create({
        data: {
          jobId: ids.jobA,
          candidateId: ids.candidateB,
          status: "UNDER_REVIEW",
        },
        select: { id: true },
      });
      const outcomes = await Promise.allSettled(
        [1, 2, 3, 4].map(() =>
          m.applications.transitionApplicationByRecruiter(
            prisma,
            actors().recruiterA,
            application.id,
            "INTERVIEW",
          ),
        ),
      );

      expect(
        outcomes.filter(({ status }) => status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        await prisma.applicationStatusHistory.count({
          where: { applicationId: application.id, toStatus: "INTERVIEW" },
        }),
      ).toBe(1);
    });
  });
});
