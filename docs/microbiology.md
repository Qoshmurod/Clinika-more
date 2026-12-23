# Bacteriology results

A bacteriology result is an ordinary [lab report](api.md) with two additions: the microorganisms found with their antibiotic
sensitivity, and preliminary results issued while the culture is still in work.

## Set-up

`Laboratory → Test catalog → Bacteriology` (`LAB_TESTS_MANAGE`): the laboratory enters its microorganisms and antibiotics,
and which antibiotics it tests for each microorganism. **The application ships no lists and no breakpoints.**

## Entry

- Indicators ("growth", "Salmonella: found / not found") are entered as before.
- A microorganism is added with its amount, as the laboratory writes it, and its antibiotics are filled in from the set-up.
- For each antibiotic: inhibition zone (mm), MIC and S / I / R. **S / I / R is chosen by the laboratory, never calculated**,
  because breakpoints depend on the standard and its year. The document used is written in one field and printed. A
  measured antibiotic without S / I / R cannot be sent (`SENSITIVITY_INCOMPLETE`).
- Names are copies: renaming a catalog entry does not change earlier results.

## Preliminary and final result

1. `Preliminary result` sends what is known so far to the lab head. Empty indicators stay and print as "kutilmoqda".
2. A second person approves it. The PDF ("DASTLABKI TAHLIL NATIJASI") is stored exactly as issued and the report is a
   draft again.
3. The final result is sent and approved as before. Its PDF names the preliminary results it replaces.

- A preliminary result has no QR code and is **not sent to the patient's bot**; only staff who can see the report open it.
  The sample does not become ready. The payment rule for results applies to it too (`RESULT_UNPAID`).
- Several preliminary results can be issued. A report with one cannot be deleted.

## To confirm with the laboratory

- Whether a preliminary result may be given to the patient, and in what form.
- The standard used for sensitivity, and whether the printed form needs more fields.
