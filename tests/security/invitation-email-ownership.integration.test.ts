import "dotenv/config";

import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";

vi.mock("server-only", () => ({}));

// Phase 6 regression. A company invitation is addressed by email but bound to
// the account that holds that address at creation time. While email
// verification is not enforced, anyone can register a Recruiter account with
// an address they do not control, so without a verified-address rule that
// account could receive, see and accept an invitation meant for the real
// owner of the mailbox and become a company member.

const prefix = `cb-invite-${Date.now()}-${randomBytes(4).toString("hex")}`;
const databaseIntegrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true" &&
  Boolean(process.env.TEST_DATABASE_URL);
const databaseDescribe = databaseIntegrationEnabled
  ? describe.sequential
  : describe.skip;

let prisma: PrismaClient;
let team: typeof import("@/features/company-team/server/mutations");
let teamData: typeof import("@/features/company-team/server/data");
let ownerId: string;
let squatterId: string;
let verifiedId: string;
let companyId: string;

const actor = (userId: string) => ({ userId, role: "RECRUITER" as const });
const emailOf = (label: string) => `${prefix}-${label}@example.test`;

async function pendingInvitationFor(inviteeUserId: string) {
  return prisma.companyInvitation.create({
    data: {
      companyId,
      inviteeUserId,
      invitedByUserId: ownerId,
      status: "PENDING",
      activeKey: `${companyId}:${inviteeUserId}`,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    },
    select: { id: true },
  });
}

databaseDescribe(
  "Invitations require an owned (verified) email address",
  () => {
    beforeAll(async () => {
      const [prismaModule, mutations, data, companies] = await Promise.all([
        import("@/lib/prisma"),
        import("@/features/company-team/server/mutations"),
        import("@/features/company-team/server/data"),
        import("@/features/recruiter-company/server/mutations"),
      ]);
      prisma = prismaModule.createPrismaClientForConnectionString(
        process.env.TEST_DATABASE_URL!,
      );
      team = mutations;
      teamData = data;

      const create = async (label: string, emailVerified: boolean) =>
        (
          await prisma.user.create({
            data: {
              id: `${prefix}-${label}`,
              name: `Invite ${label}`,
              email: emailOf(label),
              role: "RECRUITER",
              emailVerified,
            },
            select: { id: true },
          })
        ).id;
      ownerId = await create("owner", true);
      // The squatter registered someone else's address and never proved ownership.
      squatterId = await create("squatter", false);
      verifiedId = await create("verified", true);

      const company = await companies.createRecruiterCompany(
        prisma,
        actor(ownerId),
        {
          name: `${prefix} Co`,
          tagline: "Builds useful tools",
          description: "A complete integration-test company profile.",
          industry: "Technology",
          headquarters: "Baku",
          websiteUrl: "https://example.test/",
          companySize: "ELEVEN_TO_FIFTY",
          foundedYear: 2020,
        },
      );
      companyId = company.id;
    }, 60_000);

    afterAll(async () => {
      if (!prisma) return;
      await prisma.company.deleteMany({
        where: { name: { startsWith: prefix } },
      });
      await prisma.user.deleteMany({
        where: { email: { startsWith: prefix } },
      });
      await prisma.$disconnect();
    }, 60_000);

    it("refuses to invite an account whose email is not verified, like an unknown address", async () => {
      const beforeInvitations = await prisma.companyInvitation.count({
        where: { companyId },
      });
      const beforeNotifications = await prisma.notification.count({
        where: { recipientUserId: squatterId },
      });
      const beforeOutbox = await prisma.emailOutbox.count({
        where: { recipientUserId: squatterId },
      });

      await expect(
        team.createCompanyInvitation(prisma, actor(ownerId), companyId, {
          email: emailOf("squatter"),
        } as never),
      ).rejects.toMatchObject({ code: "INVITEE_NOT_ELIGIBLE" });
      // Indistinguishable from an address that has no account at all.
      await expect(
        team.createCompanyInvitation(prisma, actor(ownerId), companyId, {
          email: emailOf("nobody"),
        } as never),
      ).rejects.toMatchObject({ code: "INVITEE_NOT_ELIGIBLE" });

      expect(
        await prisma.companyInvitation.count({ where: { companyId } }),
      ).toBe(beforeInvitations);
      expect(
        await prisma.notification.count({
          where: { recipientUserId: squatterId },
        }),
      ).toBe(beforeNotifications);
      expect(
        await prisma.emailOutbox.count({
          where: { recipientUserId: squatterId },
        }),
      ).toBe(beforeOutbox);
    });

    it("does not let an unverified account see, accept or decline an invitation that already exists", async () => {
      // An invitation that predates the rule (or was created another way).
      const invitation = await pendingInvitationFor(squatterId);

      expect(await teamData.getIncomingInvitations(prisma, squatterId)).toEqual(
        [],
      );
      expect(
        await teamData.getPendingIncomingInvitationCount(prisma, squatterId),
      ).toBe(0);

      await expect(
        team.acceptCompanyInvitation(prisma, actor(squatterId), invitation.id),
      ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
      await expect(
        team.declineCompanyInvitation(prisma, actor(squatterId), invitation.id),
      ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

      expect(
        await prisma.companyMembership.count({
          where: { companyId, userId: squatterId },
        }),
      ).toBe(0);
      expect(
        (
          await prisma.companyInvitation.findUniqueOrThrow({
            where: { id: invitation.id },
          })
        ).status,
      ).toBe("PENDING");

      // Positive control: once the mailbox is proven, the same account can act.
      await prisma.user.update({
        where: { id: squatterId },
        data: { emailVerified: true },
      });
      expect(
        (await teamData.getIncomingInvitations(prisma, squatterId)).map(
          ({ id }) => id,
        ),
      ).toEqual([invitation.id]);
      const accepted = await team.acceptCompanyInvitation(
        prisma,
        actor(squatterId),
        invitation.id,
      );
      expect(accepted.companyId).toBe(companyId);
      expect(
        (
          await prisma.companyMembership.findFirstOrThrow({
            where: { companyId, userId: squatterId },
          })
        ).role,
      ).toBe("MEMBER");
    });

    it("still lets a verified recruiter be invited and accept (positive control)", async () => {
      const { invitationId } = await team.createCompanyInvitation(
        prisma,
        actor(ownerId),
        companyId,
        { email: emailOf("verified") } as never,
      );

      expect(
        (await teamData.getIncomingInvitations(prisma, verifiedId)).map(
          ({ id }) => id,
        ),
      ).toContain(invitationId);
      await team.acceptCompanyInvitation(
        prisma,
        actor(verifiedId),
        invitationId,
      );
      expect(
        await prisma.companyMembership.count({
          where: { companyId, userId: verifiedId },
        }),
      ).toBe(1);
    });

    it("an account that loses verification cannot act on a pending invitation", async () => {
      const extra = await prisma.user.create({
        data: {
          id: `${prefix}-revoked`,
          name: "Invite revoked",
          email: emailOf("revoked"),
          role: "RECRUITER",
          emailVerified: true,
        },
        select: { id: true },
      });
      const { invitationId } = await team.createCompanyInvitation(
        prisma,
        actor(ownerId),
        companyId,
        { email: emailOf("revoked") } as never,
      );
      await prisma.user.update({
        where: { id: extra.id },
        data: { emailVerified: false },
      });

      await expect(
        team.acceptCompanyInvitation(prisma, actor(extra.id), invitationId),
      ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    });
  },
);
