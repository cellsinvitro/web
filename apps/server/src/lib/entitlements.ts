import { HTTPException } from "hono/http-exception";
import { prisma } from "./prisma.js";
import { effectiveRole } from "./request-context.js";

/**
 * Which Lab Management Suite modules someone has paid for. Inside a lab, the
 * owner's purchase covers the members they invite (within their permissions).
 */

export type LmsSection = "lms_repo" | "lms_stock" | "lms_budget" | "lms_logbook";

export const SECTION_NAMES: Record<LmsSection, string> = {
  lms_repo: "the CryoSearch Repository",
  lms_stock: "Stock Management",
  lms_budget: "Budget Management",
  lms_logbook: "the Lab Logbook",
};

function activeAccess(sections: string[]) {
  return {
    section: { in: sections },
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
  };
}

/** True if this account bought the module, or is an administrator. */
export async function userHasSection(userId: string, section: LmsSection) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!user) return false;
  if (effectiveRole(user) === "ADMIN") return true;
  const access = await prisma.lmsAccess.findFirst({
    where: { userId, ...activeAccess([section, "lms_full"]) },
    select: { id: true },
  });
  return Boolean(access);
}

export async function requireSection(userId: string, section: LmsSection) {
  if (!(await userHasSection(userId, section))) {
    throw new HTTPException(403, {
      message: `Purchase ${SECTION_NAMES[section]} to use this feature.`,
    });
  }
}

/** Check the module for a lab: paid for by its owner, or used by an administrator. */
export async function requireLabSection(labId: string, userId: string, section: LmsSection) {
  const lab = await prisma.labWorkspace.findUnique({
    where: { id: labId },
    select: { ownerId: true },
  });
  if (!lab) throw new HTTPException(404, { message: "Lab workspace not found" });
  if (await userHasSection(lab.ownerId, section)) return;

  const caller = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (caller && effectiveRole(caller) === "ADMIN") return;

  throw new HTTPException(403, {
    message:
      lab.ownerId === userId
        ? `Purchase ${SECTION_NAMES[section]} to use this feature.`
        : `The lab owner has not purchased ${SECTION_NAMES[section]}.`,
  });
}

/** Modules a member can use because a lab they belong to has paid for them. */
export async function sectionsSharedWith(userId: string) {
  const owners = await prisma.labMember.findMany({
    where: { userId, lab: { ownerId: { not: userId } } },
    select: { lab: { select: { ownerId: true } } },
  });
  if (owners.length === 0) return [] as string[];

  const access = await prisma.lmsAccess.findMany({
    where: {
      userId: { in: owners.map((member) => member.lab.ownerId) },
      ...activeAccess(["lms_stock", "lms_logbook", "lms_full"]),
    },
    select: { section: true },
  });
  const shared = new Set<string>();
  for (const { section } of access) {
    if (section === "lms_full") shared.add("lms_stock").add("lms_logbook");
    else shared.add(section);
  }
  return [...shared];
}
