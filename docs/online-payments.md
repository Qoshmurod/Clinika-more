# Online payments: Payme and Click

A patient pays the amount left on a payment by scanning a QR code at the desk. Each provider is off until its values are in the server environment.

## How it works

1. The registrar saves the visit with nothing (or a part) paid and opens the QR codes: on the last checkout step or in the payment card.
2. The patient pays in Payme or Click. The provider calls the API, which checks the order, the amount and the state, and books the money.
3. The payment becomes `PAID` by itself. The desk sees it without reloading the page.

- The money is booked as a normal `CARD` movement in `payment_transactions` with the provider and its transaction number in the note, through the same code as the cash desk. Reports need no change, and the day close (cash only) is not affected.
- The patient sees a random 10-digit order number, not the receipt number.
- Only the exact amount left can be paid. Organization-contract and package-contract payments cannot be paid online.
- Repeated or parallel calls book the money once: the payment row is locked first, and `(provider, external_id)` is unique.
- Every step is in the audit log (`OnlinePayment`).

## While a patient is paying

The desk cannot take, refund, cancel, edit or delete that payment (`ONLINE_PAYMENT_PENDING`). The hold ends when the payment finishes, after 12 hours for Payme and 15 minutes for Click, or when an employee presses "Stop waiting". A released attempt is refused if the provider still tries to finish it, and the provider returns the money.

## Refunds

| | Where to refund | What happens here |
|---|---|---|
| Payme | Payme Business cabinet | Payme calls `CancelTransaction`; the refund is booked and waiting tickets are cancelled. A desk refund of this money is refused, so it cannot be booked twice |
| Click | Click cabinet first, then "Refund" on the payment | SHOP-API sends nothing about a refund, so an employee books it |

Payme's cancel is refused (`-31007`) when the desk has already given the money back.

## Settings

Put them in the server's environment file, never in the repository or a chat. Restart the backend after a change.

| Variable | From |
|---|---|
| `PAYME_MERCHANT_ID` | Payme Business cabinet: cash desk id |
| `PAYME_KEY` | the cash desk key |
| `PAYME_TEST_MODE`, `PAYME_TEST_KEY` | `true` and the test key: sandbox only |
| `PAYME_FISCAL` | `true`: Payme issues fiscal receipts, see [fiscal-receipts.md](fiscal-receipts.md) |
| `CLICK_MERCHANT_ID`, `CLICK_SERVICE_ID`, `CLICK_SECRET_KEY` | issued by Click at connection |

Addresses to give the providers (`https://<api host>` is the public address of the API):

| Provider | Address |
|---|---|
| Payme, Endpoint URL | `https://<api host>/api/v1/pay/payme` |
| Click, Prepare URL | `https://<api host>/api/v1/pay/click/prepare` |
| Click, Complete URL | `https://<api host>/api/v1/pay/click/complete` |

In the Payme cash desk create one account field named `order_id` and choose the one-time payment type.

## Test mode

With `PAYME_TEST_MODE=true` only the test key is accepted and links open Payme's sandbox. A test payment marks the payment as paid here, with `TEST` in the note, although no money moved. Use it on the test copy only. Click has no test key: its staff checks the two addresses with the real secret key.

`backend/test/smoke/online-payments.smoke.mjs` plays both providers against a local API.

## Sources

Checked on 2026-12-22.

- Payme Merchant API: [methods](https://developer.help.paycom.uz/metody-merchant-api/), [errors](https://developer.help.paycom.uz/metody-merchant-api/oshibki-errors/), [states and reasons](https://developer.help.paycom.uz/metody-merchant-api/tipy-dannykh/), [12-hour limit](https://developer.help.paycom.uz/metody-merchant-api/createtransaction/), [checkout link](https://developer.help.paycom.uz/initsializatsiya-platezhey/otpravka-cheka-po-metodu-get), [sandbox](https://developer.help.paycom.uz/pesochnitsa/); the login `Paycom` is from [Payme's own template](https://github.com/PaycomUZ/paycom-integration-php-template)
- Click SHOP-API: [Prepare and Complete](https://docs.click.uz/en/click-api-request/), [errors](https://docs.click.uz/en/?p=9), [payment link](https://docs.click.uz/en/click-button/)
