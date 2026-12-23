# Appointments

Advance booking of a doctor's time, next to the live queue.

## Free times

* Booking is **off** for every doctor until an administrator turns it on (Doctors → calendar button).
* Hours come from the doctor's weekly work schedule. A *special day* replaces them: a day off, leave or other hours.
* The day is cut into slots of `slotMinutes`; the optional break is left out.
* A visit takes the duration of the chosen service, rounded up to whole slots; without a service, one slot.
* Times that have passed, days beyond `horizonDays` and overlapping bookings are not offered.
* The doctor's "accepting patients" switch is about today's queue and does not affect future bookings.

The API checks the slot again when saving, and the database refuses overlapping bookings of one doctor
(`ex_appointments_doctor_time`), so two registrars cannot take the same time.

## Life of a booking

| Status | Meaning |
|---|---|
| `BOOKED` | Waiting for the day; the only status that can be moved or cancelled |
| `ARRIVED` | The patient was registered; the booking is linked to the patient and the payment |
| `NO_SHOW` | Set by the reception, or automatically the day after. A late patient can still arrive on the same day |
| `CANCELLED` | Cancelled, with an optional reason. The time is free again |

A booking may be made for a registered patient or for a caller, known only by name and phone. A caller becomes a
patient at check-in, where existing patients with the same phone are offered first.

Check-in is the normal checkout (`POST /registrations` with `appointmentId`), on the booked day only. The ticket keeps
the booked time and its place in the queue follows [queue-system.md](queue-system.md#booked-patients).

Changing a doctor's weekly hours, break or special days never moves or cancels bookings already made. After setting a
special day the screen says how many bookings no longer fit; the reception calls those patients and moves them.

## Booking in Telegram

The patient bot (`TELEGRAM_BOT_TOKEN`) shows **📅 Qabulga yozilish** while at least one doctor has online booking on.

* The patient must first share their number with Telegram's own button. A typed number is never enough.
* Steps: doctor, day, time, who comes, confirm. "Who" offers the patients registered with that number, or a typed name.
  The service is chosen later by the reception, so an online booking takes one slot.
* One number can hold 3 coming online bookings; one Telegram user can make 8 a day.
* **🗓 Yozilganlarim** lists the coming bookings of the number, also those made by the reception, and can cancel them.
* When the reception books, moves or cancels, chats verified with the booking's number get a message.
* Reminders go out within 24 hours (not between 21:00 and 08:00) and within 2 hours of the visit, once per booked time.
  "Kelaman" marks the booking as confirmed. Only patients who use the bot get them.

Every action checks the chat's verified number again; a button by itself gives no access.

## Access

Booking uses the reception permissions `APPOINTMENTS_VIEW` / `APPOINTMENTS_MANAGE`; booking settings need
`DOCTORS_MANAGE`. A doctor without them sees only their own bookings. Every change is written to the audit log.
