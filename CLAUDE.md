# Property 101 Group — Body Corporate Management Portal

## IMPORTANT: Working Rules
- **Always ask the user's permission before making any code changes.** Describe the change and wait for approval first.
- **Before proposing any code change, read the Feature Registry** (`memory/feature_registry.md` in the auto-memory folder) and explicitly confirm which listed items the change affects. After the change is applied, re-read the relevant section and verify nothing was dropped.
- **After any code change that adds or removes a feature, tab, field, button, or function, update the Feature Registry** (`memory/feature_registry.md`) to reflect the new state. Do this immediately after the change is applied, before reporting the task as complete.
- **After any change, also update the project state note** (`memory/project_state.md`) with what changed and whether it is live. Template uploads and live data changes count too, for both this note and the Feature Registry. An automatic check (`.claude/hooks/check-notes.cjs`) catches code changes only, so template and data changes rely on this rule.
- **Name every updated Word template with the date, then the version**, e.g. `S147-Template 2027-01-01 v4.docx`.
- **Never update this file (`CLAUDE.md`) automatically.** Changes here always need Gary's approval.
- **Always test in the live portal before declaring a task done.** For every task — code changes, template uploads, config changes, anything — open the portal in the browser, go through the actual workflow, and visually confirm the result works end-to-end. Checking code or XML alone is not sufficient.
- **Never make Gary click Save during tests.** The built-in browser shows a save box for real downloads, so capture the Word file inside the page and read it there.
- **Exhaust all available tools before asking the user to do anything manually.** Try every browser tool, PowerShell command, COM automation, and file inspection approach available before asking Gary to perform a step. Gary is not a developer — manual workarounds should be a last resort, not a first response.

## Project Overview
Internal staff portal for Property 101 Group (NZ-based Body Corporate and Incorporated Society management company). Manages complexes, insurance workflows, meetings, contractors, document generation, and statutory disclosures.

## Tech Stack
- React 19 + TypeScript + Vite (SPA, port 3000 with `npm run dev`)
- Firebase Firestore (database) + Firebase Auth (authentication)
- Google Gemini AI via `services/geminiService.ts`
- lucide-react for all icons (no raw SVGs)
- NZ-centric locale (`en-NZ`) throughout

## Key Files
- `firebase.ts` — Firestore (`db`) and Auth (`auth`) exports
- `contexts/AuthContext.tsx` — Firebase Auth login (signInWithEmailAndPassword)
- `contexts/DataContext.tsx` — Firestore listeners + CRUD only
- `contexts/ThemeContext.tsx` — dark/light theme
- `contexts/DialogContext.tsx` — the portal's own confirm, notice and prompt windows
- `constants/defaults.ts` — workflow steps, categories, checklist, BWOF message
- `constants/defaultTemplates.ts` — older HTML default templates, plus the conflict register; the live disclosures and meeting documents use the .docx templates
- `utils/generateReminders.ts` — reminder generation logic
- `utils/waterCharges.ts` — how each complex charges water, and the S147 metered charges sentence
- `utils/portalUpdated.ts` — spots when the portal was updated while a page was open, and the "press F5" message used by Preview and PDF
- `utils/dates.ts` — calendar dates; never use `toISOString()` for a date, it can give yesterday in New Zealand
- `utils/schedules.ts` — when AGMs, levies, BWOFs and maintenance plans fall due
- `utils/insurance.ts` — the yearly insurance renewal steps
- `utils/jobs.ts` — job order, wording and links for the Dashboard and complex window
- `utils/dashboardFilter.ts` — whose complexes the Dashboard and menu badge count
- `utils/meetingDefaults.ts` — fills in a new AGM from the last one
- `utils/recordChanges.ts` — saves only the fields that changed, so colleagues' edits are kept
- `utils/missingDetails.ts` — what each complex still needs, shared by Missing Details and the disclosure reminder
- `utils/complexImport.ts` and `components/ComplexImport.tsx` — spreadsheet import (Admin Panel → Data)
- `utils/email.ts` and `components/EmailButtons.tsx` — Copy and Open in email buttons
- `constants/permissions.ts` — permission list and default roles
- `types.ts` — all TypeScript interfaces (BodyCorporate, Meeting, User, etc.)
- `services/geminiService.ts` — Gemini AI integration

## Pages
Dashboard, ComplexList, MissingDetails (Missing Details), ContractorList, Financials (Portfolio Overview), Financial (On-charge Invoices), Reports, MeetingDocsTest (Meeting Docs — .docx Docxtemplater), DisclosureGenerator (Disclosures), MeetingCalendar, ResponseLibrary, NewBusiness, UserGuide, AdminPanel, Login

`pages/DocumentGenerator.tsx` (old HTML-based NOI letters) still exists but has no menu link or route.

## Word Templates
- The .docx templates live only in Firestore (`templates_v2/{key}`), 750 KB limit. Replace them in Admin Panel → Templates. Do not use Firebase Storage for them: downloads are blocked from this PC's region.
- S147 metered charges: the portal builds the whole sentence (`{{Metered_Charges_Statement}}`), so wording changes go in `utils/waterCharges.ts`, not the Word file.
- It works out how water is charged from key words in the Water Rate Options (Admin Panel → Compliance): "on-charged", "utility agent", "own meter", "included in". Keep these words when rewording the options.
- `{{Gst_Text}}` already starts with a space, so put it straight after the amount: `{{Unit_Levy}}{{Gst_Text}}`.
- All three disclosures show a missing details reminder, which never stops the download; S147 also holds the Word download until the metered charges are complete. If a template gains a field from the complex, add it to that reminder (`missing` in `DisclosureGenerator.tsx`, with the rule in `MISSING` in `utils/missingDetails.ts`).
- Dates in documents use full month names (20 November 2026, not 20 Nov).
- Remove yellow highlighting from merge fields before uploading a template; it shows in the finished document.
- If a new template needs new portal code, publish the code first, have staff press F5, then upload the template.
- Downloading a Word disclosure adds a permanent log entry on the complex. Use Preview for testing, or remove test entries afterwards.

## Environment Variables
- `GEMINI_API_KEY` must be in `.env.local` — never commit this file
- Firebase config is in `firebase.ts` (project: `property-101-internal-portal`)

## Local Development
- `node_modules` IS installed locally (npm install was run 2026-05-24)
- **npm install requires SSL workaround on this machine:** `$env:NODE_OPTIONS="--use-system-ca"; npm install`
- TypeScript check: `npx tsc --noEmit`
- **Running the portal locally uses the live database.** Anything saved there changes real records

## Deployment
- Source code: https://github.com/garycheung007/Property-101-Internal-Webportal
- Live site: https://property-101-internal-portal.web.app (Firebase Hosting)
- Auto-deploys via GitHub Actions on every push to `main` (.github/workflows/deploy.yml)
- Browsers can keep the old version for up to an hour after a deploy; pressing F5 loads the new one
- Build command: `npm run build` → outputs to `dist/`
- GitHub secrets required: `FIREBASE_TOKEN`, `GEMINI_API_KEY`

## Authentication
- Uses Firebase Auth `signInWithEmailAndPassword`
- Username input is mapped to email: `username@prop101.co.nz` (or full email accepted)
- After login, user profile (name, role, title) is fetched from Firestore `users` collection
- Default roles: `admin`, `account_manager`, `support`, `accounts`. Custom roles and permissions are managed in Admin Panel → Roles; check access with `hasPermission()`, not role names
- Annual budget can be updated by admins, managers and support (`edit_complex_levy`). On Missing Details, the year end and bank account are admin only (`edit_complex_admin_fields`)
- **Creating users:** Use Admin Panel → Users → Add Staff — creates both the Firebase Auth account and Firestore profile in one step. No Firebase console needed.
- If "An account with this email already exists" error appears, the Firebase Auth account still exists — go to Firebase console → Authentication → Users and delete it first, then retry.

## Known Issues / Tech Debt
- None recorded at present
