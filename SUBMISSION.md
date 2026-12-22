# Devpost submission: The Recall

**Project name:** The Recall
**Tagline:** When a business claim stops being true, find it everywhere and fix it.
**Category:** Business Teams
**Bonus prizes:** Best Agents (Rovo agent, four actions: tested on the live site). Best MCP app only if you have checked the MCP tools work: they are deployed but were not tested.
**Code:** https://github.com/nkimajie/the-recall

## Inspiration

Companies approve a claim once and repeat it for years. When the facts change, nobody has a list of every place it was used. Manufacturers have a process for faulty products: a recall. We built one for faulty claims.

## What it does

The Recall links each business claim, such as "99.9% uptime", to the Jira or Confluence proof that makes it true, and to the places it's used. When the proof changes, it shows every recorded place that's now wrong. One click gives each owner a Jira task with the approved wording. Closing the task isn't enough: for Confluence pages, the app checks that the claim is really gone, and a task closed on a page that still makes the claim is flagged "Task closed, claim still there". Outside places such as a website or a sales deck need a link or note as proof, and are always shown separately from fixes the app verified. When every place is fixed, the recall closes with a record of what changed, who fixed it and when. A Rovo agent answers "Can I still say this?" with the proof.

## How we built it

Forge, UI Kit, Forge KVS, the Jira and Confluence REST APIs, product triggers for page and issue changes, an hourly scheduled sweep, a Rovo agent with four actions, and an MCP server with three read-only tools. Fixed rules, not a language model, decide whether a claim is true and whether a place is fixed, so every verdict can be explained. The core matching rules and the whole recall flow are covered by automated tests that run against in-memory storage and a fake Jira and Confluence.

## How it meets the technology requirement

It's built entirely on Forge and works across Jira, Confluence and Rovo. It uses connected context: proof in one place, claims in another, owners and tasks in a third. It sends nothing outside Atlassian.

## Challenges we ran into

- A false "fixed" is worse than no answer, so the app never guesses. If a proof page can't be read, a label is missing or a number appears twice with different values, the claim is "Can't verify", never "No longer true" and never "Still true".
- Closing a ticket says nothing about whether a page changed. We recheck the page itself after every edit and count a place as fixed only when every phrasing of the claim is gone.
- Confluence search can lag behind new pages, so every search hit is opened and confirmed, and pages can also be added by link.
- Events can arrive late, twice or out of order, so every handler reloads the current page and is safe to run again. Locks stop a double click from starting two recalls or creating duplicate tasks.
- Our backend failed on its first deploy because of how the bundler handles CommonJS packages in an ES module project. Our unit tests passed because plain Node handles it differently, so only testing on the live site caught it.

## What we learned

Telling "checked by the app" apart from "confirmed by a person" matters more to legal and compliance reviewers than the number of places fixed. Keeping AI out of the verdict, and using Rovo only to explain results, made every answer traceable to a page or an issue.

## What's next

Checking public web pages automatically, more languages, and reading claims from PDFs and slide decks.

## Limits

- Outside places are added by hand and confirmed by a person, not checked automatically.
- It matches recorded wordings and doesn't understand every paraphrase.
- It reports whether recorded proof supports a claim. It isn't legal advice.

## Testing instructions for judges

1. Open the installation link and install into Jira, then into Confluence on the same site. The app's Settings tab shows whether Confluence is connected.
2. In Jira, open Apps → The Recall.
3. Click Load sample data and choose a Confluence space and a Jira project. Sample data uses Northwind Cloud, a fictional company.
4. Click Break the proof. The "99.9% uptime" claim turns red, "No longer true", with six places.
5. Click Start recall, enter "99.5% uptime", and click Create 6 tasks and start recall.
6. In Confluence, edit "Pricing page copy (sample)", change 99.9% to 99.5% and publish. Its card turns green: "Fixed, checked by The Recall".
7. Move another page's task to Done without editing its page. Its card shows "Task closed, claim still there" and the task gets one comment. Open The Recall panel on the task (from the issue's Apps button) to see the warning.
8. For an outside place, click Confirm fixed and add a link or note. The recall closes only when every place is fixed.
9. If Rovo is enabled, choose The Recall agent and ask: "Can I still say we have 99.9% uptime?"
