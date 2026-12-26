import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";
import { env } from "../src/config/env.js";

/**
 * Sessions for a client with no cookie jar — the EduConnect mobile app.
 *
 * The web app keeps its refresh token in an httpOnly cookie, which is the
 * right answer for a browser and no answer at all for a phone: React Native
 * has no cookie store the app controls, so a session would die with the
 * fifteen-minute access token and the parent would be asked for a password
 * several times a day.
 *
 * `auth.controller.js` already said what the fix had to look like — "a real
 * non-browser client needs a deliberate auth flow, not a switch any caller
 * can flip" — because an earlier `?tokenInBody=1` let injected script in the
 * web app hand itself a seven-day credential read straight out of the cookie.
 *
 * So the flow here is deliberate in one specific sense, and that is what this
 * file exists to hold down: **the two channels never mix**. A caller that
 * announces itself with `X-EduConnect-Client: mobile` is read from the body
 * and its cookie is never consulted; every other caller is read from the
 * cookie and a token in its body is ignored. Asking for a body token at all
 * costs a password, which injected script does not have.
 *
 * Drop either half and the old hole is back, which is why both are tested
 * here from the attacker's side as well as the app's.
 */

const MARK = "MobileSession";
const PASSWORD = "MobileSpec!2026";
const MOBILE = ["X-EduConnect-Client", "mobile"];
const created = [];
let sa, email, seeded = true;

const cookieOf = (res) =>
  (res.headers["set-cookie"] ?? []).find((c) => c.startsWith(`${env.cookie.name}=`));

const browserLogin = () =>
  request(app).post("/api/auth/login").send({ email, password: PASSWORD });

const mobileLogin = () =>
  request(app).post("/api/auth/login").set(...MOBILE).send({ email, password: PASSWORD });

beforeAll(async () => {
  const su = await request(app).post("/api/auth/login").send({
    email: "sa@educonnect.io", password: "super123",
  });
  if (su.status !== 200) { seeded = false; return; }
  sa = su.body.data.accessToken;

  const n = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  email = `mobile.admin.${n}@example.com`;
  const res = await request(app).post("/api/auth/signup").send({
    name: `${MARK} School ${n}`,
    city: "Lahore",
    phone: "03001234567",
    email: `mobile.school.${n}@example.com`,
    planId: "elite",
    adminName: `${MARK} Admin`,
    adminEmail: email,
    adminPassword: PASSWORD,
  });
  if (res.status !== 201) { seeded = false; return; }
  created.push(res.body.data.institute.id);

  const live = await request(app)
    .patch(`/api/institutes/${res.body.data.institute.id}/status`)
    .set("Authorization", `Bearer ${sa}`)
    .send({ status: "ACTIVE" });
  if (live.status !== 200) seeded = false;
});

afterAll(async () => {
  if (!created.length) return;
  await prismaRaw.refreshToken
    .deleteMany({ where: { user: { instituteId: { in: created } } } })
    .catch(() => {});
  await prismaRaw.user.deleteMany({ where: { instituteId: { in: created } } });
  await prismaRaw.subscriptionInvoice
    .deleteMany({ where: { instituteId: { in: created } } })
    .catch(() => {});
  await prismaRaw.institute.deleteMany({ where: { id: { in: created } } });
});

const skip = () => requireSetup(seeded, "mobilesession");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(
    true
  );
});

describe("what each kind of client is handed at login", () => {
  it("still gives a browser a cookie and no token it can read", async () => {
    if (skip()) return;
    const res = await browserLogin();
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeUndefined();

    const cookie = cookieOf(res);
    expect(cookie, "the browser session must still ride in a cookie").toBeTruthy();
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it("gives the app the token itself, and sets no cookie", async () => {
    if (skip()) return;
    const res = await mobileLogin();
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(
      res.body.data.refreshToken,
      "the app has nowhere to keep a cookie — it needs the token"
    ).toBeTruthy();
    expect(
      cookieOf(res),
      "a cookie the app cannot read is dead weight on every later request"
    ).toBeFalsy();
  });
});

describe("the app keeping itself signed in", () => {
  it("trades its refresh token for a new session", async () => {
    if (skip()) return;
    const { refreshToken } = (await mobileLogin()).body.data;

    const res = await request(app)
      .post("/api/auth/refresh")
      .set(...MOBILE)
      .send({ refreshToken });

    expect(res.status, res.body?.message).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeTruthy();
    expect(res.body.data.user.email).toBe(email);
  });

  it("rotates it, so the one it just used stops working", async () => {
    if (skip()) return;
    const first = (await mobileLogin()).body.data.refreshToken;

    const again = await request(app)
      .post("/api/auth/refresh").set(...MOBILE).send({ refreshToken: first });
    expect(again.status).toBe(200);
    expect(again.body.data.refreshToken).not.toBe(first);

    const replay = await request(app)
      .post("/api/auth/refresh").set(...MOBILE).send({ refreshToken: first });
    expect(replay.status, "a spent token must not work twice").toBe(401);
  });

  it("treats a replayed token as a theft and ends every session", async () => {
    if (skip()) return;
    const spent = (await mobileLogin()).body.data.refreshToken;
    const live = (await request(app)
      .post("/api/auth/refresh").set(...MOBILE).send({ refreshToken: spent }))
      .body.data.refreshToken;

    await request(app).post("/api/auth/refresh").set(...MOBILE).send({ refreshToken: spent });

    const after = await request(app)
      .post("/api/auth/refresh").set(...MOBILE).send({ refreshToken: live });
    expect(
      after.status,
      "the session that followed the replayed one must fall with it"
    ).toBe(401);
  });

  it("signs the app out when it hands its token back", async () => {
    if (skip()) return;
    const { refreshToken } = (await mobileLogin()).body.data;

    const out = await request(app)
      .post("/api/auth/logout").set(...MOBILE).send({ refreshToken });
    expect(out.status).toBe(200);

    const after = await request(app)
      .post("/api/auth/refresh").set(...MOBILE).send({ refreshToken });
    expect(after.status).toBe(401);
  });
});

/**
 * The half that is easy to leave out. Each of these is a caller trying to
 * reach the other channel, and each must come back empty-handed.
 */
describe("the two channels not mixing", () => {
  it("does not read the cookie for a caller that asked to be read from the body", async () => {
    if (skip()) return;
    const cookie = cookieOf(await browserLogin());
    expect(cookie).toBeTruthy();

    const res = await request(app)
      .post("/api/auth/refresh")
      .set(...MOBILE)
      .set("Cookie", cookie)
      .send({});

    expect(
      res.status,
      "falling back to the cookie here is what `?tokenInBody=1` did"
    ).toBe(401);
  });

  it("does not read the body for a caller that did not ask", async () => {
    if (skip()) return;
    const { refreshToken } = (await mobileLogin()).body.data;

    const res = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken });

    expect(
      res.status,
      "a browser's token lives in its cookie; a body token from one is somebody else's"
    ).toBe(401);
    expect(res.body.data?.accessToken).toBeFalsy();
  });

  it("leaves a browser's cookie session alone when the app signs out", async () => {
    if (skip()) return;
    const cookie = cookieOf(await browserLogin());
    const mobile = (await mobileLogin()).body.data.refreshToken;

    await request(app).post("/api/auth/logout").set(...MOBILE).send({ refreshToken: mobile });

    const still = await request(app).post("/api/auth/refresh").set("Cookie", cookie).send({});
    expect(
      still.status,
      "signing out on the phone must not sign the school's office out"
    ).toBe(200);
  });
});
