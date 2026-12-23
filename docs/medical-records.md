# Medical records

What a doctor writes about a visit, who can read it, and how it is kept unchanged.

## Visit note

* One note per visit: complaint, history, findings, diagnosis, diagnosis code, recommendations. At least one must be filled.
* Only the doctor of the visit writes it, from the start of the visit on. A super admin cannot write or change notes.
* A **draft** can be changed any number of times and is visible to its author only. Unsigned drafts are listed in the doctor's cabinet.
* Each save carries the version the editor was opened with. A second window gets `409 NOTE_CHANGED` instead of overwriting.
* **Signing** makes the note final. The API answers `409 NOTE_SIGNED` to any later change, and database triggers refuse
  `UPDATE` and `DELETE` of a signed note, also from outside the application.
* A correction is an **addendum** by the author or the doctor of the visit. It is final at once and shown under the note.

Signing here means confirming under one's own login. It is not a qualified electronic signature.

Texts typed when a visit was completed before notes existed (`visits.complaint / diagnosis / notes`) are kept as they are
and shown in the record next to newer notes.

## Who can read

| Who | Sees |
|---|---|
| Doctor | Patients of their own queue: own visits and visits of the departments of their services |
| `MEDICAL_RECORDS_VIEW` | Visits of the departments set on the role or the account; none without a department |
| `MEDICAL_RECORDS_VIEW_ALL`, super admin | Signed notes of every department |
| Everyone else, the reception included | No texts. `GET /patients/:id/history` lists only the dates of visits |

A visit of another department stays in the list, without its text, so that a doctor knows whom to ask.
`PATIENTS_VIEW` opens the patient card but gives no access to medical texts.

## Journal

Opening a patient's record is logged as `VIEW` (user, patient, number of visits shown); if the entry cannot be written, the
record is not shown. Drafts, signatures (`SIGN`) and addenda are logged with the names of the changed fields, never the text.

## Templates

Ready texts for the note, for one department or for all. `MEDICAL_TEMPLATES_MANAGE` holders edit them (Note templates page);
doctors are offered the shared ones and those of the departments of their services. A template is copied into the note: it
adds to what is typed and never replaces it, and changing or deleting a template changes no note. None are shipped.

## Printable summary

A signed note can be printed (A4 PDF, in Uzbek) by anyone who may read it: patient, visit, note, addenda, a line for the
handwritten signature. Every print is logged as `EXPORT`. Drafts cannot be printed.

## Diagnosis codes

The code is typed by hand and only its shape is checked (`I10`, `J45.0`). No ICD-10 list is included: the
[WHO terms](https://www.who.int/about/licensing/classifications/en/) require a licence for the classification in software
and do not allow its plain redistribution.

The record and the printed summary follow no official paper form.
