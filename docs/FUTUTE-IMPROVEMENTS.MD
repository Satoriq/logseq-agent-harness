# Future improvements

These proposals build on the [current improvements](CURRENT-IMRPOVEMENTS.MD). They are backlog items.

## Privacy-filtered database queries

The plugin already checks access when reading blocks, tasks, page outlines and property values. Add a structured query tool for questions like “How many experiments failed per month, grouped by method?”

- Accept a small validated set of filters, groupings and aggregate functions. Compile them to fixed local queries. Keep raw Datalog and the native endpoint out of model access.
- Check the current model's permissions, page and ancestor rules, property definitions, references, app exclusions and text restrictions before grouping. Count only visible rows. A hidden category must leave no label, count or hint in the response.
- Report the counting unit, date field, scope and whether the scan finished. Test a visible-only graph against the same graph with hidden rows added. The answers should be identical.

## Automatic skill creation

Allow Codex and Claude Code to add skills automatically.

## Drill-down

Click **March · 7 failed experiments** to see the seven contributing records, the filters used, and links to the exact blocks. Reapply the same query and current permissions on click. If the graph changed, show the new count and explain the difference. Avoid storing a second copy of the note text.
