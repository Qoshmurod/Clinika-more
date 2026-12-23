# Disposal log

What was made harmless, how, when and by whom: samples as a whole, cultures, and other material such as used media.

**The application ships no methods, conditions or retention periods.** The laboratory writes the method and the
conditions in its own words; those used before are offered again. "Finished at least N days ago" only filters the list
of samples and starts at 0.

## Rules

- A sample can be written down only when it is `READY` or `REJECTED`, and only once. Cultures grown from it can be
  written down any number of times, before or after the sample itself.
- A sample in the log cannot be moved back to analysis (`409 SAMPLE_DISPOSED`). The sample list shows the entry number.
- **Second person** (setting `disposalNeedsConfirmation`, off at first): the entry waits until someone other than its
  author confirms it. The rule is stored with the entry, so switching the setting does not change earlier ones.
- `performedBy` is for a person without an account; otherwise the author did it.
- Entries are never edited or deleted. One made by mistake is cancelled with a reason; it stays in the log with its
  number, and its samples can be written down again.
- The Excel log is the application's own layout, not an official form.

`LAB_DISPOSALS_ENTER` writes, confirms and cancels; `SAMPLES_VIEW` and `SAMPLES_MANAGE` can read.
