# Samples sent to another laboratory

Which sample went where, what was asked for, when the answer is due, and the document that came back.

**The application ships no list of laboratories and no due times.** The name of the laboratory is typed in; those used
before are offered again. The due day is entered for every sending.

## Flow

1. **Send**: one or more samples, the laboratory, the indicators of the catalog (or a free request), and the due day. A
   rejected sample or one in the disposal log cannot be sent, nor the same indicator of a sample twice while its answer
   is awaited. The status of the sample does not change.
2. **Overdue**: from the day after the due day until the answer comes. The due day can be changed; the audit log keeps
   the old one.
3. **Answer**: when it came, number and date of the other laboratory's document, whether the rest of the sample came
   back. The document can be corrected until a result that names it is approved (`409 RESULT_APPROVED`).
4. **Result**: values are typed into the ordinary result or test protocol, so limits, critical values, comparison and
   two-person approval work as always. The source is added by itself, in the editor and on the PDF: "Boshqa
   laboratoriyada bajarilgan: …", with the laboratory and the document.

A sending is cancelled with a reason, only before the answer.

## How the source is found

- Patient result: through the samples of the same visit. A result without a visit shows no source; write it in the
  conclusion.
- Test protocol: through its own sample.
- Only answers received before the approval count, so an approved document never changes.

## Reagents

A service whose work is done by the other laboratory takes no reagents here, in the daily write-off and in the staff,
monthly and yearly reports (`registered-tests.ts`).

- **When.** Every active indicator of the service was sent with a sample of the same visit (for a site sample: the
  sample of the protocol). If only some of them were sent, the service still runs here and its norm counts in full.
  A free request without indicators, or a service with no indicators in the catalog, changes nothing.
- **Partly done here.** With analysis stages, the stage marked on «Bosqichlar» (or chosen in the protocol) still counts:
  the reagents up to that stage are used here. For a test done here in full and sent to confirm it, turn on "Tahlil
  bizda ham qilindi" (`doneHere`) when sending: nothing changes in the write-off.
- **After the day was deducted.** Sending, or cancelling a sending, re-counts that day at once with the same rule as a
  late stage mark: reagents go back to stock as an `IN` movement with source `NORM`, or are taken. It is audit-logged
  (`LabReferralUsage`) and reported to the security chat (`REFERRAL_RECOUNTED`). Days older than 31 days are not
  re-counted.
- **Samples sent before this rule** are kept as done here too, so their days stay as they were.

The comparison of analyzer counters with registered tests does not know about sent samples.

`LAB_REFERRALS_MANAGE` sends and receives; `SAMPLES_VIEW` and `SAMPLES_MANAGE` can read. The Excel list is the
application's own layout, not an official form.
