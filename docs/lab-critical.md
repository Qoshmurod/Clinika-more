# Critical results

`Laboratory → Critical results`.

**The application ships no critical limits.** The laboratory enters them per indicator in the test catalog, next to the
reference range. An indicator without critical limits never raises an alert.

## What happens

1. A value below the critical low or above the critical high limit raises an alert when the result is saved, before it is
   sent for approval. One report has one alert with all its critical values and the limits they passed.
2. People with the permission `LAB_CRITICAL_ACKNOWLEDGE`, and the doctor of the visit, see it at once: a message and a
   red strip that stays until the alert is acknowledged.
3. The staff Telegram chat (`SECURITY_TELEGRAM_*`) gets the visit number (the patient code when there is no visit) and a
   link, never the name, test or value. This can be switched off in the settings (`criticalResultTelegram`). A delivered message is noted on the alert.
4. Staff record who was told, how and when. The recipient is free text.
5. A responsible person acknowledges it, optionally writing what was done. Whoever entered the value cannot acknowledge it
   (a super admin may).

## Corrections

- Another critical value or another number opens the alert again; earlier entries stay visible.
- When the value is corrected and nothing critical is left, or the draft is deleted, the alert is marked as withdrawn.
- Alerts and what was done about them are never deleted, and every step is in the audit log.

## Limits

- Only numeric values. A positive answer in words is a finding, see [lab-registers.md](lab-registers.md).
- Uploaded result files have no values to check.
- Acknowledging does not approve the result, and approval does not wait for it.
- Results saved before the limits were entered are not checked again.

## To confirm

The critical limits, who is responsible, and within what time people have to be told.
