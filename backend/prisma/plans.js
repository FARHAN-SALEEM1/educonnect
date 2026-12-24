/**
 * The subscription plans, in one place because two things create them.
 *
 * `prisma/seed.js` writes them into a development database alongside the
 * demo schools. `scripts/bootstrap-production.js` writes them into a live
 * one, where the seed refuses to run — and signup reads them: a school
 * choosing a plan on the pricing page is looking at these rows, so a
 * deployment without them cannot take its first school.
 *
 * Kept here rather than copied into both, because the copy that is not in
 * front of you is the one that goes stale. Prices and limits are billing
 * figures; a deployment quietly offering a different Growth tier than the
 * pricing page is not a cosmetic difference.
 *
 * Every feature line names something that exists. SMS, API access,
 * multi-branch and white-label were advertised here once and are not built.
 */
export const PLANS = [
  {
    id: "starter",
    name: "Starter",
    price: 29999,
    maxStudents: 200,
    color: "#2563EB",
    features: [
      "Up to 200 students", "Attendance tracking", "Fee management",
      "Parent & Teacher portals", "Reports & CSV exports", "Email support",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    price: 49999,
    maxStudents: 800,
    color: "#1B4332",
    popular: true,
    features: [
      "Up to 800 students", "Everything in Starter", "Performance insights",
      "Advanced fee management", "Bulk student import", "Priority support",
    ],
  },
  {
    id: "elite",
    name: "Elite",
    price: 79999,
    maxStudents: 9999,
    color: "#7C3AED",
    features: [
      "Unlimited students", "Everything in Growth", "Full insight suite",
      "Institute logo & colours", "Dedicated account manager",
    ],
  },
];
