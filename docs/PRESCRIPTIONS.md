# SmartCabin — Prescriptions

Status: 2026-11-26. Migration 0048. A doctor writes, signs, cancels, corrects and prints prescriptions
for their patients. **The doctor stays responsible for every clinical decision: SmartCabin proposes no
medication, no dose, no duration, and checks nothing** (no catalog, no interaction engine, no default).

## 1. Architecture audit (what existed, what was reused)

| Need | Existing piece reused | New |
| --- | --- | --- |
| Who may see clinical data | `medical_records.*` pattern (0035, MFA 0039), `private.require_patient_access`, `practitioner_only_clinics`, `my_doctor_patient_ids` | permissions `prescriptions.view` / `prescriptions.write` (owners and the doctor role, both held to MFA) |
| Tenant isolation | composite foreign keys `(clinic_id, id)`, `forbid_clinic_id_change` idea, RLS helpers | same on the 3 new tables |
| Immutability | `forbid_mutation` (append-only triggers) | `prescription_guard` / `prescription_item_guard` (a state machine, not a blanket ban) |
| Gapless numbers | `private.next_counter_value` (invoices) | `ORD-<year>-00001`, per clinic and year, assigned at signing |
| Audit | `audit_row_change` trigger, `audit_logs` | explicit `prescription.*` rows for every sensitive action |
| Print view | `/print/<clinic>/invoices/<id>` | `/print/<clinic>/prescriptions/<id>` |
| Private storage | none usable: Supabase Storage is not part of the local stack nor of the test database | documents in a private table (see §5) |
| PDF | none | `pdf-lib` 1.17.1 (pure JavaScript, no native code) |

## 2. Model

- `prescriptions`: one **version** of one prescription. Columns: patient, doctor, optional appointment,
  `root_id` + `version` + `previous_id` (the chain of corrections), `status` (`draft`, `signed`,
  `cancelled`, `archived`), `instructions`, `number`, `content_hash`, signing, cancellation (with reason)
  and archiving data. Constraints tie the number, hash, date and signer together; one open draft per
  prescription; one number per clinic.
- `prescription_items`: up to 20 lines: name (required), strength, form, dose, frequency, duration, advice.
- `prescription_documents`: the PDF of a signed prescription (size, SHA-256, who generated it).

### Life cycle

```
draft ──sign──▶ signed ──cancel──▶ cancelled ──archive──▶ archived
  │               │  └─archive──────────────────────────▶ archived
  └──cancel──▶ cancelled        └─correct──▶ new draft (version n+1) ──sign──▶ replaces version n (cancelled)
```

- **Draft**: incomplete allowed (a medication needs only its name). Editable by its author only.
- **Sign** (author, an active doctor of the clinic): needs the patient active, at least one line, and on
  every line a dose, a frequency and a duration. Sets the number, the signer, the date and the hash in one
  statement. A failed signature takes no number.
- **Signed = immutable.** A trigger refuses any change of content, number, hash, date, patient, doctor,
  version, even by the database owner; only the status moves on (`signed` to `cancelled` or `archived`,
  `cancelled` to `archived`; `archived` never changes). Items change only under a draft. Nothing is deleted.
- **Correction** = a new row, version n+1, copying the content as a draft. The signed version stays valid
  until the correction is signed; then it becomes `cancelled` with the reason "Remplacée par la version n"
  and `superseded_by`. The versions of a prescription are listed on its page.
- **Cancel** needs a reason (3 to 300 characters) and works on a draft or a signed prescription.

## 3. Permissions and isolation

| Who | View | Draft, sign, cancel, correct, archive |
| --- | --- | --- |
| Doctor role | own patients (those with an appointment with them) | own patients, as one of their own doctor records |
| Clinic owner | every patient of the clinic | only if the owner is also an active doctor of the clinic; only their own prescriptions |
| Admin, receptionist, accountant, platform admin | no | no |
| Another clinic | no (RLS and function checks) | no |

Both permissions require an aal2 session (🔐, like the medical record); without it the tab offers to set up
two-step verification. Suspended or expired clinics lose the write permission (the existing mechanism).
Only the **author** of a prescription changes it: another doctor, the owner included, gets `NOT_FOUND`.
`RBAC_PERMISSION_MATRIX.md` and the MFA test (now 10 marked permissions) are updated.

## 4. Audit

`audit_logs` rows, ids and field names only, never content: `prescription.created`, `.updated`, `.signed`,
`.superseded`, `.cancelled`, `.corrected`, `.archived`, `.viewed`, `.document_downloaded`, and
`patient.prescriptions_viewed` (opening the list), plus the generic row trigger (changed field names).

## 5. Documents

- **Content (A4, French).** Clinic identity (name, legal name, address, phone, e-mail, ICE), doctor
  (name, specialty, INPE), patient (name, date of birth, file number), date, number, version, each
  medication line, additional instructions, a box for the doctor's **handwritten signature and stamp**, an
  integrity reference (the start of the SHA-256) and the notice:
  *"Document établi électroniquement par le médecin. Il ne constitue pas une signature électronique
  qualifiée : la signature manuscrite et le cachet du médecin restent nécessaires à sa présentation."*
  **SmartCabin does not claim that this PDF, or any image of a signature, is a legally valid electronic
  signature.** The hash is a way to detect a later alteration, nothing more.
- **Cancelled prescriptions** are served stamped "ANNULÉE" (built on the fly; the stored copy is never
  rewritten), so a cancelled document never looks valid.
- **Private storage.** The PDF is stored once, as `bytea`, in `prescription_documents`: RLS on, no policy, no
  grant. Supabase Storage is not available in the local stack nor in the test database, and the document is
  small (tens of kilobytes), so the database is the private store; reads go through `prescription_get_document`
  (permission, MFA, own-patient scope, audit). Moving to an object store later only changes this table.
- **Signed URLs.** `createDocumentLink` returns `/api/prescriptions/<id>/document?u=&exp=&sig=`: HMAC-SHA256
  over the document, the person and the expiry, valid **two minutes**. The route also requires the signed-in
  session to be that same person, and the database checks their rights again. Without the secret
  `DOCUMENT_URL_SECRET` (32+ characters, see `.env.example`) nothing is served (503). No cache (`no-store`).
- **Arabic.** The PDF uses the standard Helvetica font: **Latin text only**. Characters it cannot draw
  (Arabic script) would become "?", so the form warns and points to **Imprimer**, the browser's print page,
  which shows every script right to left. A PDF with Arabic text needs an embedded font and text shaping
  (not done).

## 6. Interface

Patient file: a tab bar "Dossier / Ordonnances" (only for those who hold or could unlock the permission);
the Ordonnances tab lists the history (number, version, status, prescriber, date, document) and opens
`/new` or a prescription; a draft opens in the form (add or remove medications, save, sign after a
confirmation naming the doctor's responsibility); anything else is read-only with the actions its status
allows (download PDF, print, correct, cancel, archive) and its versions. The doctor's page lists the
doctor's own drafts (names and dates only). French and Arabic, right to left.

## 7. Tests

`tests/db/prescriptions.test.ts` (14: permissions and MFA, isolation, validation, authorship, numbering
and hash, immutability even for the database owner, cancel/archive, corrections and versions, documents,
audit without content, suspended clinic), `src/modules/prescriptions/prescriptions.test.ts` (10: signing
rules, PDF text and layout, signed links), `tests/e2e/prescriptions.spec.ts` (draft, signature, PDF through
the signed link, anonymous/forged/other-person refused, correction, cancellation, print page in French and
Arabic, an owner who is not a practitioner refused).

## 8. Not done, and why

- A PDF with Arabic text (font embedding and shaping).
- A qualified electronic signature (certificate, provider, legal framework): a product and legal decision.
- Medication catalog, allergy or interaction checks: deliberately absent (the doctor decides).
- Patient access to their prescriptions (portal), e-mailing or sharing a prescription.
- Object storage: the table is the private store for now (§5).
- No real patient data before the CNDP clearance (BR-D-05), as for the whole medical record.
