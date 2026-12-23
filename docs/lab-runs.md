# ELISA and PCR runs

`Admin → Laboratory → ELISA and PCR`. Module `backend/src/modules/lab-runs`.

**The application ships no cut-off, control limit or Ct limit.** They differ between kits and batches, so the laboratory
copies them from the instruction of the kit it uses.

## Assay setup (`LAB_TESTS_MANAGE`)

One assay is one kit used for one indicator that is answered in words (text or choice). It holds:

- **Controls**: code, name, how many wells are needed, and the allowed optical density or Ct. For PCR also whether a
  signal is expected. An empty limit is not checked. A PCR control without an expected signal may have a lower limit:
  a Ct from that value on is not counted as a failure.
- **ELISA cut-off** = factor × mean of a control + constant, or a fixed number. Whether a density above or below it is
  positive. Optionally a grey zone, as density / cut-off.
- **PCR limits**: positive up to a Ct, optionally grey up to a Ct, optionally the internal control Ct a negative needs.
- **Answers** for positive, negative and grey. Without a grey answer, a grey sample is repeated.
- Optionally the kit in the warehouse, so its batches are offered, and the name of the instruction.

A reading exactly on the cut-off, or exactly on the positive end of the grey zone, is positive.

## A run (`LAB_REPORTS_ENTER`)

1. Choose the assay. Its control wells are placed first. Add samples by scanner or all that are waiting: samples whose
   visit has a service linked to the indicator, or whose draft result has it empty.
2. Type the readings or paste them from the device: a plate table fills wells by position, a single column fills them in
   the order of the list. For PCR, `-` means no signal.
3. Saving reads the plate with the current setup of the assay. If a control is missing or out of its limits, samples get
   no outcome.
4. Completing closes the run and freezes the setup it was read with.
   - Controls in order: each answer goes to the draft result of the same visit, or to a new draft. The result is then
     sent and approved by two people as usual; the run alone never releases anything to a patient.
   - Controls failed: nothing is handed over and the samples wait again.

An answer is **not** handed over when the sample is grey without an answer or invalid (to be repeated), when it is a site
sample (enter it in the test protocol), when the draft already holds a different value, or when the visit's result with
this indicator was already sent or approved. The run shows the reason. An existing value is never overwritten.

The result editor shows the run, kit batch and answer under the indicator, and marks a value that differs from it.

## Cancelling (`LAB_REPORTS_APPROVE`)

A completed run that turned out wrong is cancelled with a reason. Its answers are cleared from drafts, unless someone
changed them since. If a result with one of its answers was already sent or approved, cancelling is refused with the
sample numbers: return or revoke those results first.

An open run can be deleted. Every step is in the audit log. The run sheet can be exported to Excel.

## Limits

- One indicator per run. A multiplex PCR kit is entered as one run per target.
- An expired kit is shown as a warning, it does not stop the run.
- Runs do not deduct reagents. Control wells are still entered as control runs in laboratory control, see
  [warehouse-norms.md](warehouse-norms.md).
- One sample has one well in a run. Enter the mean when the kit asks for duplicates.
