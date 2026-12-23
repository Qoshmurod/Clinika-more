# SMS to patients

SMS goes out through [Eskiz](https://eskiz.uz/en/sms). It is off until the Eskiz account is in the server environment, and starts in test mode.

## What is sent

| Message | When | Not sent when |
|---|---|---|
| Result is ready | About 2 minutes after a result is released, or after its visit is paid | The Telegram bot already delivered the result, the visit is not paid, the result was deleted |
| Appointment reminder | A day before the visit | The Telegram bot already reminded the patient, or the booking was made less than a day before, moved or cancelled |

- A message never names the test, the result, the doctor or the patient. Anyone may be holding the phone.
- Several results released together are one message.
- Messages go out from 08:00 to 21:00 clinic time; the rest wait for the morning.
- Only Uzbek numbers (`+998`) are supported.
- The text and the two switches are in Settings, SMS messages. Eskiz checks message texts, so use the wording it approved.
- Latin letters keep a message at 160 characters per part; one Cyrillic letter makes it 70. Typographic quotes are replaced automatically.

## Reliability

Every message is a row in `sms_messages`, sent by a timer, so no request waits for the gateway.

- One event makes one message (`dedupe_key` is unique).
- When the gateway was not reached or asked to wait (429, 503), it is tried again, up to 5 times.
- When it is unknown whether a message went out (a timeout, a server restart), it is marked failed and not repeated: a patient should not get it twice.
- The delivery state is read back for 24 hours and shown next to the result. Settings show the last 7 days and the last error.
- Each sent or failed message is in the audit log, without the phone and the text.

## Settings

Put them in the server's environment file, never in the repository or a chat. Restart the backend after a change.

| Variable | Meaning |
|---|---|
| `ESKIZ_EMAIL`, `ESKIZ_PASSWORD` | the Eskiz account; empty = off |
| `ESKIZ_FROM` | sender name agreed with Eskiz; `4546` by default |
| `SMS_TEST_MODE` | `true` by default: patients get nothing |
| `SMS_TEST_PHONE` | in test mode this phone gets Eskiz's own test text instead; empty = nothing is sent |

To switch on: set the account, keep test mode, put your own phone in `SMS_TEST_PHONE`, release a result of a test patient and check that the text arrives. Then set `SMS_TEST_MODE=false`.

`backend/test/smoke/sms.smoke.mjs` runs the queue against a fake gateway on the same machine.

## Sources

Checked on 2026-12-22: [Eskiz prices and terms](https://eskiz.uz/en/sms), [Eskiz API](https://documenter.getpostman.com/view/663428/RzfmES4z). The request and answer formats were taken from published client libraries for this API, because the API page could not be read in full. Nothing was sent through the real gateway yet: the test message above is the first real check.
