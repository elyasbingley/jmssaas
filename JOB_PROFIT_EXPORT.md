# Job profit export

**Jobs → Profit export** (desktop, admins). It shows what each job was charged, what it really cost, and whether you made or lost money. **Download Excel** saves the full report.

## Picking jobs
- **Last jobs** (e.g. the last 20), **All jobs**, **Created between** two dates, or **Invoiced between** two dates.
- **Status:** tick one or more job stages, or leave them all unticked for every stage.
- **Include jobs not invoiced yet:** uses the job's accepted quote instead of an invoice.
- **Target margin %:** jobs under it are marked "Below target". It starts at the target margin in Cost of Ops.

Your choices are remembered on that computer.

## How each job is worked out
- **Charged:** the job's invoices (not void), ex GST, after membership discounts. It's split into labour, materials, subcontractors and other, from every part of each invoice line: crew, materials, waste, contingency, tip fees, hire, travel and subbies.
- **Labour cost:** hours on the job from **timesheets**, at each person's cost per hour from Cost of Ops (the labour roster, linked to their login). Someone not on the roster is costed at the average rate. With no timesheet hours, it uses the hours charged at the average rate, and says so.
- **Materials cost:** approved **supplier bills** on the job. Without any, it uses the material costs on the invoice lines (an estimate).
- **Subcontractor cost:** from the invoice lines.
- **Profit and margin:** charged minus those costs. This is before overheads.
- **Result:**
  - **Lost money:** profit below $0.
  - **Below target:** margin under your target.
  - **On target.**
  - **Missing costs:** the lines have a price but no costs entered, so there's nothing to compare.

## Is labour priced right?
- **Hours charged vs hours worked:** a note shows when the crew worked noticeably more than was charged, and roughly how much labour went uncharged (the extra hours at the rate you charged).
- **Labour charged per hour worked vs break-even:** break-even is wages plus overheads per billable hour, from Cost of Ops. A job where labour came to less than that per hour worked is noted. Labour on those jobs isn't covering the business.

## The spreadsheet
- **Summary:** totals, the filters used and how it's worked out.
- **Jobs:** one row per job, with all the figures and notes. "Result" is coloured.
- **Invoice lines:** every line with its labour, materials and subcontractor charge and cost, and the profit and margin as priced. Use it to spot price book items that are priced too low.
- **Labour:** timesheet hours per person per job, with cost.

## Getting good numbers
- Make sure everyone **clocks time against the job** on the phone.
- Put staff in **Cost of Ops → Labour** and link each to their login, so their real cost is used.
- Enter **supplier bills** against jobs (Bills), so materials are the actual spend.
- Price lines from the price book or with a cost breakdown, rather than a typed-in total.
