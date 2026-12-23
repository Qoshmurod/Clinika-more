# Fiscal receipts (onlayn-kassa)

What the program does for fiscal receipts today, what it cannot do, and why. This is a technical summary, not legal advice: confirm the clinic's duties with its accountant or the tax office.

| Money | Who issues the fiscal receipt | State |
|---|---|---|
| Payme | Payme, from the items the program sends | Built, off until `PAYME_FISCAL=true` |
| Click | Click itself, from the codes the clinic gave it | Nothing to build; arrange it with Click |
| Cash and card at the desk | The clinic's own online cash register or virtual kassa | Not built: needs a contract first |

## The rule

Everyone who takes cash or card money from the public must use a registered online cash register or a virtual kassa with a fiscal module ([Resolution 943](https://lex.uz/docs/4603329), [UP-5813](https://lex.uz/ru/docs/4502384)). No exemption for medical organizations was found in these texts; their annexes were not checked. When the payment system issues the receipt with the clinic's tax number on it, the clinic does not issue a second one ([buxgalter.uz, 2022](https://buxgalter.uz/publish/doc/text183145)).

## Payme

1. In Payme Business, ask for fiscal receipts to be switched on for the clinic.
2. Fill in the MXIK code (17 digits) and the package code of every service: Services, Edit. Codes are looked up at [tasnif.soliq.uz](https://tasnif.soliq.uz).
3. Check the VAT rate in Settings (organization details). It is sent with every item.
4. Set `PAYME_FISCAL=true` in the server environment and restart the backend.

Then the program sends the services with every payment (`detail` in [CheckPerformTransaction](https://developer.help.paycom.uz/metody-merchant-api/checkperformtransaction/)). Payme reports the receipt back with [SetFiscalData](https://developer.help.paycom.uz/metody-merchant-api/setfiscaldata/); its QR code appears on the printed receipt, in the PDF and in the payment card. A return has its own fiscal receipt, shown in the payment card.

- While a charged service has no codes, no payment link is made (`ONLINE_FISCAL_CODES_MISSING`).
- The items always add up to the charged sum. A part payment is spread over the services in proportion to their price.
- A line keeps its quantity only when it is charged in full at its price. A part payment, a package share and a measured service (m², m³) are sent as one unit.

## Click

[Click's notice](https://click.uz/ru/clickofd) says that since 24 December 2022 it issues the electronic receipt for payments made through it, and asks merchants not to issue a second one. The clinic has to give Click its MXIK (IKPU) codes and the receipt type; without them Click uses placeholder codes. Contact: +998 71 231 08 80, info@click.uz.

So the program sends nothing to Click and does not show Click's receipt. The patient gets it from Click. Confirm two things with the Click manager:

1. The clinic's service receives these receipts with its own tax number and codes.
2. One code for all services is enough. If each service needs its own code, the program must send the items through Click's [fiscal data API](https://docs.click.uz/en/?p=554). Its public page does not say which SHOP-API field is `payment_id`, so ask for that too.

## Cash and card at the desk

A receipt here needs a registered cash register or virtual kassa with a fiscal module, in the clinic's name. No public tax-authority API for this was found, so nothing was built on a guess.

- [Register of virtual kassas](https://soliq.uz/page/virtual-kassa-reestri) and [online cash registers](https://soliq.uz/page/onlayn-nkm)
- A vendor with an API for other programs: [E-POS](https://epos.uz/en/products/api). Access comes with their contract

Until it is connected the cashier issues the fiscal receipt on that device, as a separate step. When a vendor is chosen, the receipt must carry the method of each movement in `payment_transactions`, never the method shown in reports.
