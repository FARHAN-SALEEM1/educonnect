/**
 * Prepares a live database for its first use: the subscription plans, and
 * the one super admin who runs the platform.
 *
 *   DATABASE_URL="…" BOOTSTRAP_EMAIL="you@school.pk" \
 *   BOOTSTRAP_NAME="Your Name" BOOTSTRAP_PASSWORD='…' \
 *   npm run db:bootstrap
 *
 * Why this exists
 * ───────────────
 * `prisma migrate deploy` creates the tables and nothing else, and the seed
 * refuses to run against a live database on purpose — its accounts have
 * passwords published in this repo. That left a deployed EduConnect with no
 * way to be used at all: signup asks a school to choose a plan and no plans
 * exist, and a school that does sign up is left PENDING for a super admin
 * who was never created. The seed's own refusal message says the first super
 * admin "is created by hand"; this is that hand, so it is done the same way
 * every time instead of being improvised through psql at the wrong hour.
 *
 * What it will not do
 * ───────────────────
 * It never touches an existing super admin. If one is already there it stops
 * and changes nothing, so re-running it after a redeploy cannot reset the
 * platform owner's password or quietly add a second owner. Plans are
 * upserted, so correcting a price here and re-running is safe.
 *
 * The password is read from the environment, never from an argument (shell
 * history) and never written to the output, not even masked.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";

import { PLANS } from "../prisma/plans.js";

dotenv.config();

const prisma = new PrismaClient();

const die = (message) => {
  console.error(`\n  ✖ ${message}\n`);
  process.exit(1);
};

const { BOOTSTRAP_EMAIL, BOOTSTRAP_NAME, BOOTSTRAP_PASSWORD } = process.env;

if (!BOOTSTRAP_EMAIL || !BOOTSTRAP_NAME || !BOOTSTRAP_PASSWORD) {
  die(
    "BOOTSTRAP_EMAIL, BOOTSTRAP_NAME and BOOTSTRAP_PASSWORD must all be set.\n" +
      "    Put the password in the environment, not in the command line —\n" +
      "    arguments are kept in your shell history."
  );
}

/**
 * The same bounds the API enforces everywhere else — `passwordField` in
 * src/validators/common.js. This account can reach every school on the
 * platform, so it is the last place to be more relaxed than the app.
 *
 * The upper bound is not arbitrary: bcrypt reads 72 bytes and silently
 * ignores the rest, so a longer password would be accepted here and then
 * rejected at the login screen, which looks like a broken deployment.
 */
if (BOOTSTRAP_PASSWORD.length < 8) {
  die("BOOTSTRAP_PASSWORD must be at least 8 characters.");
}
if (BOOTSTRAP_PASSWORD.length > 72) {
  die("BOOTSTRAP_PASSWORD must be at most 72 characters — bcrypt ignores the rest.");
}

const PUBLISHED = ["super123", "admin123", "teach123", "parent123", "change_me"];
if (PUBLISHED.includes(BOOTSTRAP_PASSWORD)) {
  die(
    "That password is one of the demo passwords published in this repo.\n" +
      "    Anyone who has read the README would have the whole platform."
  );
}

const run = async () => {
  const existing = await prisma.user.findFirst({
    where: { role: "SUPERADMIN" },
    select: { email: true },
  });

  if (existing) {
    console.log(
      `\n  This database already has a super admin (${existing.email}).\n` +
        "  Nothing was changed. To reset that password, use the app's own\n" +
        "  forgot-password flow rather than this script.\n"
    );
    return;
  }

  for (const plan of PLANS) {
    await prisma.plan.upsert({
      where: { id: plan.id },
      update: plan,
      create: plan,
    });
  }
  console.log(`\n  Plans ready: ${PLANS.map((p) => p.id).join(", ")}`);

  const user = await prisma.user.create({
    data: {
      email: BOOTSTRAP_EMAIL.trim().toLowerCase(),
      name: BOOTSTRAP_NAME.trim(),
      passwordHash: await bcrypt.hash(BOOTSTRAP_PASSWORD, 10),
      role: "SUPERADMIN",
      // Null by design: a super admin belongs to the platform, not a school.
      instituteId: null,
    },
    select: { email: true },
  });

  console.log(
    `  Super admin created: ${user.email}\n\n` +
      "  Sign in and approve your first school from the platform portal.\n"
  );
};

run()
  .catch((error) => {
    const known =
      error.code === "P2002"
        ? "A user with that email address already exists."
        : error.message.split("\n")[0];
    die(known);
  })
  .finally(() => prisma.$disconnect());
