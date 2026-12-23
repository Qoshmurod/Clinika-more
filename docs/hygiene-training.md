# Hygiene training ("sanitary minimum")

Groups of people take hygiene training, pass a test and get a certificate. `Admin → Hygiene training`.

**The application ships no pass mark, no validity period and no certificate form.** The organization enters its own in a
program. No official source for them was found, so nothing is assumed.

## Program (`HYGIENE_TRAINING_APPROVE`)

- Name, who it is for, hours.
- Pass mark in percent. Empty: the trainer marks who passed.
- Validity in months. Empty: the certificate has no end date.
- Certificate title and text. Without a title no certificate can be issued (`CERTIFICATE_FORM_MISSING`).

## Group (`HYGIENE_TRAINING_MANAGE`)

1. A group takes a program, an organization (by contract or by name; empty for individuals), a trainer and the dates. The
   name, hours and pass mark are copied, so a later edit of the program does not change the group.
2. Participants are typed or pasted from a spreadsheet: name, birth date, job, one person per line, up to 200.
3. For each person: attended or not, and right answers out of the number of questions. Exactly at the pass mark is a pass.
   An absent person never passes.
4. `Submit` needs an outcome for everyone and a training that has ended.
5. A second person approves (`HYGIENE_TRAINING_APPROVE`). Everyone who passed gets a number (`0001/2026`, new each year,
   no gaps), the date and the end date. The certificate title, text and validity are taken from the program at that moment.

An approved group cannot be edited or deleted. A wrong certificate is revoked with a reason: its number is not used again
and the register shows it as revoked.

## Register

All certificates by number, name or organization, with a state: valid, ends within 30 days, expired, revoked. The second
one is the list of people to call for a new training. Certificates print one per A5 page.

## Not included

- Payment: a group is not linked to a payment. An organization pays by its contract, an individual at the cash desk.
- The test questions. Only the score is kept.

## To confirm

- The certificate form, its validity, the pass mark and who signs it.
- Whether people and results must also be entered in a state system.
