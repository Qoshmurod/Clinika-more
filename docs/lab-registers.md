# Positive findings, journals and the yearly report

`Admin → Findings and journals`.

**The application ships no list of reportable results, no notification form or deadline, and no journal layout.** No
official source was confirmed for them, so the laboratory enters its own.

## What counts as a finding

- A test with text or choice answers: the laboratory lists its *positive answers* in the test catalog.
- A microorganism marked *positive finding* in the bacteriology catalog, when it is isolated.
- A site sample with an indicator that does not meet its requirement set. This needs no marking.

A numeric patient result never makes a finding by itself. Marks take effect at the next approval; results approved
earlier are not searched again.

## Life of a finding (`LAB_FINDINGS_MANAGE`)

1. Approving a result, preliminary or final, creates the finding. One report or protocol has one finding.
2. Staff record who was told, when, how and under what number. All of it is free text.
3. If a later approval changes what was found, the finding opens again and the earlier notifications stay visible.
4. If nobody has to be told, that is recorded with a reason.
5. A revoked result, or a final result that no longer has the finding, marks it as withdrawn. It is never deleted.

A notification entered by mistake can be removed; the audit log keeps it.

## Journals (`LAB_JOURNALS_VIEW`; layout: `LAB_TESTS_MANAGE`)

A journal has a name, the kind of samples (patients, sites, all), optionally the services it covers, and its columns:
which data, in what order, under which headings. Blank columns can be added for signatures. One row is one sample
received in the period, numbered from 1.

- Results come from approved reports and protocols. When a visit has several samples and the result is not linked to one
  of them, each of its samples shows the result.
- With services chosen, only the indicators linked to those services are shown.
- A rejected sample shows the reason instead of a result. An uploaded result file has no values to show.
- Excel export is for printing. It holds personal data, so every export is written to the audit log.

## Yearly report (`LAB_JOURNALS_VIEW`)

Approved results by month: patient indicators and positive ones, isolated microorganisms, site samples by kind and
their indicators, with those not meeting the requirement. A result counts in the month of its approval.

## To confirm

- Which results must be reported, to whom, in what form and by when.
- Names, numbers and columns of the journals.
- Which monthly and yearly forms go to the regional department.
