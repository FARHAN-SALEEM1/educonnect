# Report screenshots

Taken from the running app on 12 December 2026, against the shared demo school
(Beaconhouse School) so no real school's data appears in any figure. Desktop
figures are a 1280×800 browser; mobile figures are a 375×812 phone viewport.

## Figures

| Figure | File | What it shows |
| --- | --- | --- |
| 5.4 | `fig-5.4-landing-page.jpg` | Public landing page |
| 5.5 | `fig-5.5-registration-step1-institute.jpg` | Registration wizard, step 1 — institute details |
| 5.5 alt | `fig-5.5-alt-registration-step2-plan.jpg` | Registration wizard, step 2 — plan |
| 5.6 | `fig-5.6-login-page.jpg` | Login page |
| 5.7 | `fig-5.7-superadmin-dashboard.jpg` | Super Admin dashboard — institutes, plans, revenue |
| 5.8 | `fig-5.8-admin-dashboard.jpg` | Institute Admin dashboard |
| 5.9 | `fig-5.9-teacher-dashboard.jpg` | Teacher dashboard |
| 5.10 | `fig-5.10-parent-dashboard.jpg` | Parent dashboard — AI score, rank, attendance, subjects |
| 5.11 | `fig-5.11-parent-ai-insights.jpg` | AI Insights & Predictions |
| 5.12 | `fig-5.12-mobile-parent-dashboard.jpg` | Parent dashboard on a phone |
| 5.13 | `fig-5.13-mobile-teacher-attendance.jpg` | Teacher attendance on a phone |
| 7.1 | `fig-7.1-registration-step3-admin-account.jpg` | Wizard step 3 — admin account |
| 7.1 alt | `fig-7.1-alt-registration-step4-complete-registration.jpg` | Wizard step 4 — the "Complete Registration" button |
| 7.2 | `fig-7.2-login-quick-demo-box.jpg` | Login page, developer/demo sign-in box |
| 7.3 | `fig-7.3-students-add-student-form.jpg` | Students → Add Student |
| 7.4 | `fig-7.4-teachers-add-teacher-form.jpg` | Teachers → Add Teacher |
| 7.5 | `fig-7.5-parents-add-parent-form.jpg` | Parents → Add Parent |
| 7.6 | `fig-7.6-teacher-attendance-toggles.jpg` | Attendance with Present / Absent / Late / Leave set |
| 7.7 | `fig-7.7-teacher-gradebook.jpg` | Grade Book — scores, averages, grades, trend |
| 7.7 alt | `fig-7.7-alt-teacher-marks-entry.jpg` | Marks being entered on a new assessment |
| 7.8 | `fig-7.8-fee-manager.jpg` | Fee Management — invoices, Record Payment, Generate / Flag Overdue / Reminders |
| 7.9 | `fig-7.9-messages-compose.jpg` | Messages → compose |
| 7.10 | `fig-7.10-notices-post-notice.jpg` | Notice Board → Post New Notice |
| 7.11 | `fig-7.11-ai-insights-with-student-selector.jpg` | AI Insights with the child selector at the top |
| 7.12 | `fig-7.12-mobile-parent-grades-bottom-tabs.jpg` | Grades on a phone, bottom tabs visible |

## Two things to know before you caption these

**There is no separate mobile app in this project.** The three "mobile"
figures (5.12, 5.13, 7.12) are the same React app at a phone width — it is
responsive and lays itself out with bottom tabs below 768px. Caption them as
the responsive/mobile view of the web app, not as a native app.

**AI Insights is a parent-portal screen, not an admin one.** Figure 7.11 is
therefore the same screen as 5.11; the child selector is visible at the top of
it, which is what 7.11 asks for. If the report needs an admin-side analytics
figure instead, two are included:

- `fig-7.11-alt-admin-reports-at-risk.jpg` — Reports & Exports, including the
  At-Risk Students export the AI thresholds feed
- `fig-7.11-alt-admin-students-with-profile-panel.jpg` — the Students list with
  a pupil selected and their rank, average and subjects beside it

Also note the registration wizard has **four** steps, not three: the admin
account is step 3 and "Complete Registration" sits on step 4. Both are included
so the figure matches whichever the report text describes.
