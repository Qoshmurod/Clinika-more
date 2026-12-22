# Sampling acts (samples from a site)

A sanitary laboratory tests more than patients: water, food, air, surface swabs and sterility checks are taken at
an organization's site. The **sampling act** records where, when and by whom they were taken and how they were
brought to the laboratory.

## Flow

1. `Laboratory → Sampling acts → New act` (`SAMPLES_MANAGE`). Choose an organization with a valid contract or type its
   name, then the site, both times, the sampler and the samples (up to 50).
2. Saving gives the act its number (`0007/2026`, counted per year) and each sample its barcode, and opens the labels.
3. The samples appear in the `Samples` tab next to patient samples and move through the same statuses. An unsuitable
   sample is rejected with a reason, which is printed on the act.
4. A repeat sample is registered with a new act.

The act can be printed from the list and signed by the sampler and the site's representative.

## Form

The fields follow the food sampling act of the Cabinet of Ministers
[Resolution No. 720 of 13 November 2025](https://lex.uz/docs/7840540). That resolution covers food and agricultural
products. The same act is used here for water, air, swabs and sterility; the laboratory should confirm that its own
forms for these do not differ.

## Rules

- A sample comes from a patient or from an act, never both (`chk_lab_samples_source`).
- `received_at` of the samples is the delivery time of the act, so turnaround counts from the delivery.
- The organization name is stored in the act; a later contract edit does not change it.
- A registered act is not edited or deleted.
- No limits, storage times or deadlines are built in.

Results are entered in the [test protocol](test-protocols.md).

## Not covered yet

- Reagent write-off for them: the daily deduction counts tests registered through the queue.
