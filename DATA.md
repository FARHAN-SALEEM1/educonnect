# What EduConnect holds about people

This is a factual inventory, written from `backend/prisma/schema.prisma` and the
code that reads it. Every claim below is traceable to a model, a field or a
function.

**It is not a privacy policy.** A policy makes promises — who the data
controller is, how long records are kept, how someone exercises a right. Those
are a school's decisions and a lawyer's words, and none of them can be read out
of a schema. What a policy *needs first* is an accurate account of what is
actually collected, which is this document. Writing the policy from anything
else is writing fiction.

Read this before putting a real school's data in, and before asking a single
guardian for consent. You cannot ask someone's permission to hold data you
cannot describe.

---

## 1. Whose data, and exactly what

### Children

`Student` — the most sensitive records in the system, because the subjects are
minors who did not choose to be here.

| Field | Note |
|---|---|
| `name`, `code`, `rollNo` | |
| `grade`, `section` | |
| `dob` | optional |
| `gender` | optional |
| `bloodGroup` | optional — health data |
| `phone`, `address` | optional |
| `photoUrl` | optional — a photograph of a child |
| `status`, `admittedAt` | ACTIVE / GRADUATED / etc. |

Attached to each child, in their own tables: every **attendance** mark with its
date, status and optional remarks (`Attendance`), every **assessment score**
(`Assessment`, via `Enrollment`), every **fee challan** and what was paid
(`FeeInvoice`), and every **AI insight** generated about them (`AiInsight`).

Two of those carry free text a teacher typed about the child rather than a
number: `Attendance.remarks` and `Assessment.remarks`. They are as sensitive as
anything in the system and are the least likely to be remembered.

### Guardians

`Parent` — `name`, `email`, `phone`, `relation`, `occupation`, **`cnic`**,
`address`. The CNIC is a national identity number; it is optional in the schema
and a school should think hard before filling it.

### Staff

`Teacher` — `name`, `email`, `phone`, `designation`, `qualification`,
`joinedAt`.

### Anyone who signs in

`User` — `email`, `name`, `phone`, `avatarUrl`, `passwordHash`, `role`,
`lastLoginAt`. Passwords are stored only as a hash; the plaintext is never
written anywhere.

### The school itself

`Institute` — `name`, `city`, `email`, `phone`, `address`, plus its plan and
subscription state.

### Technical records that identify a person

Easy to forget, and they are personal data:

- `AuditLog` — who did what, to which record, **with their IP address**.
- `RefreshToken` — `userAgent` and `ip` for each session.
- `PasswordResetToken` — the `ip` the reset was requested from.
- `Message` — the full text of every message between staff and guardians,
  including whatever the sender typed about a child.

---

## 2. What the system works out on its own

Not given by anyone, derived from what is:

- **AI insights** (`AiInsight`) — a type, a message and a severity, per child,
  per subject. The text is generated and names the child's situation.
- **The AI score and its label** ("Excellent", "At risk") — not stored at all.
  Each client computes it from the insights; see `mobile/src/insight.ts` and
  `frontend/src/adapters/legacy.js`.
- **Attendance percentages and projections** — computed on read.

A school should know that a sentence like *"At risk"* about a named child is
produced by software, not by a teacher, and is shown to that child's guardian.

---

## 3. Where it lives

- **One PostgreSQL database.** Nothing is stored in a third-party service.
- **Backups** — `npm run db:backup` writes `pg_dump` files to
  `backend/backups/`. **These are not encrypted.** A dump of a school's
  database is a complete copy of everything above, in one file, readable by
  anyone who has it.
- **One cookie** — the refresh token (`auth.controller.js`). Nothing else is
  stored in the browser except the interface language.
- **No analytics, no trackers, no third-party scripts.** `frontend/index.html`
  loads the application and nothing else.
- **No push notifications**, so no device tokens exist anywhere.

---

## 4. How long it is kept

Honestly: **indefinitely**, with these exceptions.

| What | When it goes |
|---|---|
| Expired refresh tokens | swept (revoked ones kept 7 days — see `maintenance.service.js`) |
| Used / expired reset tokens | swept |
| Everything else | stays until someone deletes it |

There is **no retention policy** for attendance, marks, challans, messages or
audit logs. A register from four years ago is still there. For a school's
official record that is often correct; it should still be a decision somebody
made, not a default nobody noticed.

### Deleting is two doors, and only one of them erases

Removing a student, parent, teacher or branch sets `deletedAt`. **The row and
everything attached to it stay exactly where they were** — that is what lets a
restore from the recycle bin be honest.

Real erasure is `DELETE /api/students/:id/purge`, which refuses anyone not
already in the bin and then destroys the child's enrolments, attendance, fee
invoices, promotions and insights with them. An institute has the same door.

**One thing survives a purge.** `Message.studentId` is `SetNull`, not cascade —
so a message *about* a purged child remains, with the link broken, and its body
may still name them. If a guardian asks for a child's data to be erased, the
message threads have to be dealt with separately.

### There is no "everything about this child" export

Nothing produces a single file of one person's data on request. Answering a
guardian who asks for it means reading it out of the database by hand.

---

## 5. Who can see it inside the product

Every query is scoped by institute, so no school reads another school's
records; `backend/tests/access.test.js` is what holds that. Within a school,
access follows the role — `PARENT` sees their own children, `TEACHER` the
classes they teach, `ADMIN` the school. `SUPERADMIN` is the platform owner and
is the only role that can purge an institute.

Note what that last line means: whoever runs the platform can reach a school's
database. No amount of role checking changes that, and a school should be told
rather than left to assume otherwise.

---

## 6. What leaves the system, and to whom

| Goes out | Carries | When |
|---|---|---|
| **Email** (your SMTP provider) | guardian's address, and the body: child's name, absence date or fee amount | absence alerts, fee reminders, password resets |
| **SMS** (your gateway, if configured) | guardian's phone, and one line naming the child and the date | absence alerts, fee reminders |
| **Safepay** | `plan_id`, an auth token, the institute's id as `reference`, and return URLs — **no names, no emails, no phone numbers** | the school's own subscription checkout |
| **Sentry** (if configured) | an error and a user **id** only | a crash |

On SMS: the message is written to be readable by a stranger, because a phone
screen is. It never contains marks. See `backend/src/services/sms.service.js`.

On Sentry: the browser side strips the request body, the URL's query string,
all breadcrumbs and the IP before anything is sent, and identifies a user by id
with no name or email. That is pinned by `frontend/tests/sentry.test.js`, which
runs a guardian's email, a reset token and a typed child's name through the
real scrubber and fails if any of them survive.

With `PAYMENT_PROVIDER=manual` (the default) and no SMTP, no SMS gateway and no
Sentry DSN configured, **nothing leaves the server at all** — each one logs to
the console instead. That is the state this project ships in, and it is the
state to pilot in until each outbound channel is actually needed. Every one you
switch on is a new copy of a child's name somewhere you do not control.

---

## 7. What is never collected

Worth stating, because people assume otherwise: no location, no biometrics, no
device identifiers, no browsing or behavioural tracking, no card or bank
details (Safepay's own page takes those and this system never sees them), and
no plaintext password, ever.

---

## 8. What a school has to decide before a pilot

This system does not answer these, and nobody should pretend it does:

1. **Who is the data controller** — the school, or whoever runs the platform.
2. **Whether guardians are told and asked**, in what words, and when. Nothing
   in the product records a consent today: there is no policy page, no terms,
   and no stored acceptance anywhere.
3. **Whether to fill the optional fields at all** — `cnic`, `bloodGroup`,
   `photoUrl` and `dob` are the ones to argue about. Every one of them is
   optional in the schema. Not collecting something is the only guaranteed way
   to protect it.
4. **How long records are kept** after a child leaves, and who is allowed to
   press purge.
5. **Where backups go and who can read them** — they are unencrypted, and they
   are the easiest way for everything above to leave a building.
6. **Who to tell if it leaks**, and how fast.

---

*Written from the schema and the code, not from memory. If a field is added to
a person's record, it belongs in §1 of this file in the same commit.*
