# Changelog

A running list of every change to MyeloTrack, newest first. Each pull request
adds its own entry here. PR numbers from #1 to #21 under "2026-07 to 2026-08"
refer to the original `peter-seidler/myelotrack` repository; everything from
2026-11-23 on is in `peterseidler-arch/myelotrack`.

## Unreleased

### Import a lab history file

- Labs → Import now also takes a MyeloTrack lab history file (JSON), so years
  of results from several labs come in at once. Like the PDFs, it is read on
  the device and reviewed before saving.
- Quest Diagnostics is a lab source, with its own color on charts and pills.
- Overlaps are safe: one result per test, per lab, per day, so a history file
  doesn't duplicate PDFs that were already imported.
- Large imports are sent in batches, and the review list shows the newest 100
  results with "Show all".
- Without a server (plain `npm run dev`), importing real results for a test now
  removes that test's sample values, so made-up numbers can't mix into a real
  trend.

### Ask your results (AI) — Labs

- New "Ask your results" box on the Labs screen. Ask a question in plain words
  ("When was my eGFR last under 60?") and get an answer built only from your
  own lab results and active medications.
- Each answer lists the results it used. Tap one to open that test's chart at
  that draw.
- Runs Claude (`claude-opus-5-6`) through Google Vertex AI inside the app's own
  Google Cloud project, so the request stays under the Google Cloud BAA. No
  Anthropic account or API key; the Cloud Run service account signs requests.
  If the main model declines a question, it is retried once on
  `claude-opus-4-8`.
- It reports what the records show and does not diagnose, judge risk or
  suggest treatment changes; it points those questions to the care team.
- Privacy: only lab results and the active medication list are sent (no
  symptoms, notes, photos, names or contact details). Questions and answers
  are not stored or logged. Limited to 30 questions per person per hour.
- Off by default. `scripts/enable-ask.sh` sets up Vertex AI, then
  `ASK_ENABLED=true bash scripts/deploy.sh` switches it on. See
  `docs/deploy.md`.
- Note: Claude Opus 5.6 needs Anthropic's standard 30-day data retention on
  Vertex too, so it can't run under a zero-data-retention arrangement.

### Sign-in through Google Cloud Identity Platform

- Email + password sign-in can now run on Google Cloud Identity Platform
  (chosen over Auth0 on 2026-12-28, because Auth0 signs a HIPAA agreement only
  on Enterprise plans while Identity Platform is under the existing Google
  Cloud BAA). Identity Platform stores the passwords; the app keeps its own
  session and its link from email to account.
- "Forgot password?" on the sign-in screen now emails a reset link. The answer
  is the same whether or not the email has an account.
- New accounts get a verify-your-email message.
- Existing accounts move over by themselves at their next sign-in or reset
  request, so nobody has to re-register.
- Deleting your account also deletes its Identity Platform record.
- Off until set up: `scripts/enable-identity.sh`, two console clicks, then a
  redeploy (see `docs/deploy.md`). Without it, passwords stay in the app's
  database as before, and the one-time reset links from #11 keep working
  either way.

## 2026-12-28

- **Password reset with one-time links** (#11): the app can't send email yet,
  so `scripts/reset-link.sh` in Cloud Shell prints a one-time link that lets
  the account holder choose a new password. Steps in `docs/deploy.md`.

- **Import panel Result Trends tables** (#9): MyChart's basic metabolic panel
  date-range table now imports, plus sodium, potassium, chloride, CO2, anion
  gap, glucose, calcium and the absolute lymphocyte, monocyte, eosinophil and
  basophil counts.

## 2026-12-27

- **Labs redesign** (#10): charts use real dates with year and month labels
  and a value scale; tap any point to inspect that draw; 3M / 1Y / 5Y / All
  range picker; tabs for Blood counts, Kidney, Chemistry, Liver and Other;
  history shows the latest 8 results with "Show all".

## 2026-12-05

- **More MyChart imports** (#8): RBC, hematocrit, MCV, MCH, MCHC, RDW,
  magnesium, tryptase and urine protein; reads "Normal value:" ranges and
  ranges written with `<=`, `>=` or "See Comment".

## 2026-11-30

- **Full account deletion** (#2): deleting an account removes all of its data
  and passkeys, and any session for a deleted account is rejected.

## 2026-11-24

- **Medications, trial dose diary, visit reports** (#7), with lb and °F units.
- **deploy.sh opens public access** by turning off Cloud Run's invoker check
  (#6), since org policy blocks granting `allUsers`; the app's own sign-in
  still guards every health-data route.
- **Email and password sign-in** alongside passkeys (#5); personal details
  removed from the sample data.

## 2026-11-23

- **Import labs from MyChart PDFs** (#3), read on the device; adds kidney,
  liver, LDH and uric acid tracking.
- **Multi-patient data layer on PostgreSQL** (#1): every record belongs to one
  account, enforced by row-level security; MongoDB removed; production refuses
  to start without sign-in turned on.

## 2026-07 to 2026-08 (original repository)

- Responsive layout with a left nav rail on tablet and desktop (#21).
- Google Cloud Storage backend for pallor images (#20).
- Google Cloud setup and deploy scripts (#19).
- Settings: "Your data" export and delete controls (#18), backed by account
  export and erasure endpoints (#17).
- Cloud Run foundation: one container serves the app and the API (#16).
- First-run onboarding and consent (#15).
- Fix: lab charts with a single data point (#14); optional local data
  override (#13).
- Trends tab for check-ins and labs over time (#12).
- Subtype-aware scoring and an editable clinical profile (#11); Score tab with
  DIPSS (#10).
- Light theme, MSK identity and Today sub-tabs (#9).
- Passkey (WebAuthn) sign-in (#8).
- Connect a care team with SMART on FHIR (#7), with lab sync and encrypted
  tokens (#4) and medication sync (#5).
- Pallor image upload to an encrypted object store (#6).
- Installable, offline-capable PWA (#3); web client wired to the API (#2);
  MongoDB path tested in CI (#1, later removed).
- Initial version: Vite web client, Express API and docs.
