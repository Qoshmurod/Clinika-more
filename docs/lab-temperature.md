# Temperature log

Readings of fridges, freezers and thermostats against the range the laboratory set. The devices come from the equipment
list; a device with several chambers has several measuring points.

**The application ships no ranges, reading times or number of readings per day.** The head of the laboratory
(`EQUIPMENT_MANAGE`) sets them on **Equipment → Temperature log → Measuring points**, and `TEMPERATURE_ENTER` writes the
readings.

## States of a reading

| State | Meaning |
|---|---|
| `WAITING` | its time has not passed yet |
| `OK` / `OUT` | measured, inside / outside the range (the limits themselves are allowed) |
| `NOT_MEASURED` | nobody measured, and the reason is written down (repair, holiday) |
| `MISSED` | its time passed without an entry; worked out when the page is read, nothing is stored |

## Rules

- A reading keeps the range it was judged by.
- Changed rules apply from today, or from tomorrow when today already has a reading. Earlier days keep their rules.
- A missed reading can still be entered. It is marked as late, with the time it was written.
- A correction needs a reason; the audit log keeps the old value.
- A reading out of the range asks what was done about it and sends a message to the staff Telegram chat when that is
  configured (device, value, range; nothing about patients).
- A closed point expects nothing from that day on. Opened again, the days in between are not missed.
- The monthly Excel is one sheet per point on one A4 page. It is the application's own layout, not an official form.
