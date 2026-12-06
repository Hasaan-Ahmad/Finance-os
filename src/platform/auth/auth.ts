// Better Auth configuration (Architecture §21). Created lazily so that
// `next build` does not need runtime secrets.
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";
import { getConfig } from "@/platform/config";
import { prisma } from "@/platform/db";
import { logger } from "@/platform/logger";
import { sendMail } from "@/platform/mail";
import { createWorkspace } from "@/modules/workspace/bootstrap";

// Better Auth's organization roles. Application permissions are decided by
// our own catalog (platform/authz/permissions.ts); these only govern Better
// Auth's built-in organization endpoints. "viewer" has no organization rights.
const ac = createAccessControl(defaultStatements);
const roles = {
  owner: ac.newRole({ ...ownerAc.statements }),
  admin: ac.newRole({ ...adminAc.statements }),
  member: ac.newRole({ ...memberAc.statements }),
  viewer: ac.newRole({ organization: [], member: [], invitation: [] }),
};

export const INVITATION_TTL_SECONDS = 48 * 60 * 60;

function createAuth() {
  const config = getConfig();
  return betterAuth({
    appName: "Finance OS",
    baseURL: config.APP_URL,
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [config.APP_URL, ...config.TRUSTED_ORIGINS],
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      requireEmailVerification: config.smtpEnabled,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        await sendMail({
          to: user.email,
          subject: "Reset your Finance OS password",
          text: `A password reset was requested for your account.\n\nReset it here (valid for 1 hour):\n${url}\n\nIf you did not request this, ignore this email.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: config.smtpEnabled,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendMail({
          to: user.email,
          subject: "Verify your email for Finance OS",
          text: `Confirm your email address:\n${url}`,
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 3 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Registration policy (AUTH-001). The first user bootstraps the instance.
          before: async (user) => {
            const existing = await prisma.user.count();
            if (existing === 0 || config.REGISTRATION_MODE === "open") return { data: user };
            if (config.REGISTRATION_MODE === "closed") {
              throw new APIError("FORBIDDEN", { message: "Registration is closed on this instance." });
            }
            const invitation = await prisma.invitation.findFirst({
              where: { email: user.email.toLowerCase(), status: "pending", expiresAt: { gt: new Date() } },
              select: { id: true },
            });
            if (!invitation) {
              throw new APIError("FORBIDDEN", { message: "Registration is by invitation only." });
            }
            return { data: user };
          },
          // Every user gets a personal workspace (WORKSPACE-001).
          after: async (user) => {
            const firstName = user.name.trim().split(/\s+/)[0] || "My";
            await createWorkspace({
              name: `${firstName}'s workspace`,
              ownerUserId: user.id,
              kind: "PERSONAL",
              defaultCurrency: "USD",
              timezone: "UTC",
            });
            logger.info({ kind: "user.registered", userId: user.id }, "User registered");
          },
        },
      },
    },
    plugins: [
      organization({
        ac,
        roles,
        allowUserToCreateOrganization: true,
        creatorRole: "owner",
        invitationExpiresIn: INVITATION_TTL_SECONDS,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: config.smtpEnabled,
        sendInvitationEmail: async (data) => {
          const link = `${config.APP_URL}/accept-invitation/${data.id}`;
          await sendMail({
            to: data.email,
            subject: `You're invited to ${data.organization.name} on Finance OS`,
            text: `${data.inviter.user.name} invited you to join "${data.organization.name}".\n\nAccept the invitation (valid for 48 hours):\n${link}`,
          });
        },
      }),
      nextCookies(), // must be last
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;
let instance: Auth | undefined;

export function getAuth(): Auth {
  instance ??= createAuth();
  return instance;
}
