# The Recall

**When a business claim stops being true, find it everywhere and fix it.**

Companies repeat claims such as "99.9% uptime" or "SOC 2 certified" on web pages, in sales decks and in proposals. Someone approves the claim once. When the facts change, nobody knows every place it was used, so the false version stays live.

The Recall treats a false claim like a faulty product: it runs a **recall**. It keeps the approved claim, the proof that makes it true, and every recorded place it's used. When the proof changes, it shows what is affected, gives each owner a Jira task, and counts a place as fixed only when the claim is really gone.

> Closing the Jira task isn't enough. The claim has to be gone.

Built on Atlassian Forge for Codegeist 2026 (Business Teams).

## What it does

- **Claims with proof.** Each claim is linked to the proof that makes it true: a number on a Confluence page ("Monthly uptime" must be at least 99.9), text on a page ("SOC 2 Type II: valid"), or the status of a Jira issue. Any proof can expire.
- **Where it's used.** The Recall searches Confluence for the claim and every other phrasing, opens each result and confirms the wording is really there. Outside places (websites, decks, proposals) are added by hand.
- **Rechecks.** Page edits, issue changes, an hourly sweep and a **Check now** button all recheck the proof. A claim is **Still true**, **No longer true**, **Can't verify**, **Being recalled** or **Retired**.
- **One-click recall.** **Start recall** asks for the approved new wording (or "remove it") and creates one Jira task per place, assigned to its owner.
- **Verified fixes.** Confluence pages are rechecked automatically. A page counts as fixed only when the old wording and every phrasing are gone. A closed task on a page that still has the claim shows **Task closed, claim still there** and gets one Jira comment.
- **Person-confirmed fixes.** Outside places need a link or note as proof, and are always shown separately from fixes the app verified.
- **Closing record.** When every place is fixed, close the recall to get a record of the old and new wording, the reason, each place, who fixed it and when.
- **Rovo agent.** Ask "Can I still say we have 99.9% uptime?" and get Yes, No or "I can't verify that", with the reason and the proof.
- **MCP server.** Three read-only tools let other AI tools check a claim before they repeat it.

## No AI in the verdict

Fixed rules decide whether a claim is true and whether a place is fixed, so every verdict can be explained. Rovo only explains the results in chat. If The Recall can't read or understand something, it says **Can't verify**. It never guesses.

## Screens

| Where | What |
|---|---|
| Jira, **Apps → The Recall** | Recall center: numbers at a glance, claims table, claim detail with a grid of place cards, recall progress, closing record and history. Settings tab. |
| Jira issue | **The Recall** panel on recall tasks: old wording, new wording, link to the place, current check result, **Check again** or **Confirm fixed**. |
| Confluence page byline | **Claims**: tracked claims found on the page, their state and, during a recall, the replacement wording and task. |
| Rovo | **The Recall** agent with four actions: check-claim, list-claim-uses, get-recall-status, start-recall (asks first). |
| MCP | check-claim, list-claim-uses, get-recall-status (read-only). |

## Try it

See [JUDGES.md](JUDGES.md). In short: install, open **Apps → The Recall** in Jira, click **Load sample data**, then **Break the proof**.

## How it's built

- Forge UI Kit (`@forge/react`) for every screen, so it matches Atlassian's look, including dark mode.
- Forge KVS (`@forge/kvs`): one record per claim and per place, locks with `FAIL_IF_EXISTS` so a double click can't start two recalls or create duplicate tasks.
- Jira REST v3 (bulk issue create, comments) and Confluence REST v2 (pages) plus CQL search.
- Product triggers (`avi:confluence:updated:page`, `avi:confluence:trashed:page`, `avi:jira:updated:issue`) and an hourly scheduled trigger.
- `rovo:agent` with four actions and `rovo:mcp` with three read-only tools.
- `src/core/claims.js` holds the pure matching and verdict rules. `test/` covers them and the full recall flow with in-memory storage and a fake Jira and Confluence: `npm test`.

```text
manifest.yml          modules, scopes, triggers
src/core/claims.js    pure rules: text matching, number reading, verdicts, place states
src/service.js        recheckClaim, findPlaces, startRecall, recheckPlace, closeRecall
src/views.js          what each screen may show (hides restricted pages)
src/resolvers.js      UI endpoints: check input, then call the service
src/actions.js        Rovo and MCP handlers
src/events.js         triggers and the hourly sweep
src/sample.js         sample data loader and reset
src/frontend/         Recall center, issue panel, Confluence byline
```

## Limits

- Outside places are added by hand and confirmed by a person, not checked automatically.
- It matches recorded wordings and doesn't understand every paraphrase.
- It reports whether recorded proof supports a claim. It isn't legal advice.

## Privacy

The Recall runs entirely on Atlassian Forge and sends nothing outside Atlassian. It stores, in Forge hosted storage on your site: the claims you add, their proof settings, the places where they're used (page IDs, titles, short quotes and links), recall records, a history of actions, and Atlassian account IDs of claim owners and of the people who start recalls and fix places. Page titles and quotes are shown only to people who can open the page. It does not log page content or claim text.

## Development

Needs Node.js 22.23.4+ (see `.nvmrc`) and the Forge CLI.

```bash
npm install
npm test
forge lint
forge deploy
forge install --upgrade
```
