# Comparison with the previous result

When a result is entered or approved, the patient's previous approved value of each indicator is shown next to the new
one, with its date and the difference.

**The application ships no limits.** The laboratory sets them per indicator in the test catalog; empty means no warning:

| Field | Meaning |
|---|---|
| `deltaPercent` | largest difference, % of the previous value |
| `deltaAbsolute` | largest difference in the unit of the indicator; when both are set, passing either one warns |
| `deltaDays` | a previous result older than this gives no warning |
| `deltaAnswer` | for answers in words: warn when the answer is not the same |

- A large difference is marked while typing. Sending for approval and approving ask for one more confirmation; they do
  not refuse the result.
- A previous value in another unit is shown but not compared.
- Only approved results entered in the application count; uploaded files have no values.
- An account that sees only its own queue is shown only results of that queue. Whoever holds `LAB_REPORTS_ENTER` or
  `LAB_REPORTS_APPROVE` sees all.
- The comparison is not printed on the patient's result.
