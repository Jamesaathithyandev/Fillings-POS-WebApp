# Module map

Only the shell and database opener exist. The following are reserved feature paths under app/modules/. Add a folder when work on that feature starts.

| Feature path | Agreed ownership |
| --- | --- |
| dashboard/ | Read-only owner metrics and detail views. First feature. See DASHBOARD.md. |
| sales/ | Itemised walk-in bills or local imports, modifiers, optional customer, guest checkout, cash/UPI, refunds, discounts, kitchen tickets, cash movements and daily close. |
| menu/ | Photos, categories, sizes, add-ons, combos, prices by channel, archived items and platform aliases. Timed or indefinite sold-out state. Manual partner-app update reminders. |
| delivery/ | Swiggy and Zomato daily uploads, preview, safe replacement, confirmed zero, closed or missing days. Settlement and bank-deposit matching with deductions and disputes. |
| customers/ | Walk-in directory, phone lookup, guest bills, later linking, duplicate merge, purchase history, marketing consent and overdue regulars. |
| loyalty/ | Qualifying stamps, reward redemption/cost, refund reversals, traceability to bill and second visit within 30 days. |
| expenses/ | Monthly PDF, local OCR for scans, page-level extraction, duplicate matching, category/vendor mapping, review and posting. Accept only detail present in source. |
| growth/ | Campaigns and promotion calendar, planned and actual spend, tracked orders and attribution method, offer codes, contribution-based break-even and evidence for next month's allocation within owner's budget. Match ad expenses across uploads. |
| inventory/ | Ingredient and packaging costs, recipes, stock counts, low-stock and waste reasons, purchase price changes and actual versus expected use. |
| reports/ | Sales register, channel and month comparison, CSV export, revenue, margin and operating profit, cost drivers, outstanding payouts and source coverage. |
| settings/ | Single-owner login and preferences, business-day cutoff in India time, loyalty rules, budget, backup/restore and history of corrections. |

## Data agreements for future work

Use integer paise for money and a cafe business date for reporting. Keep order time and source identity. Preserve prices and costs used for historical sales. Keep a daily status independent of the amount sold. Confirmed imports update their reports together and can be replaced without adding the same rows twice. Link one economic expense across Growth, Expenses and settlements. Count shared overhead at cafe level. Data-producing features own writes. Dashboard and Reports consume their definitions.
