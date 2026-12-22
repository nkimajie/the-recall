# Testing The Recall

It takes about five minutes. Sample data uses Northwind Cloud, a fictional company.

1. Open the installation link and install into **Jira**. Then install into **Confluence** on the same site (The Recall reads pages and rechecks fixes there). The app's **Settings** tab shows whether Confluence is connected.
2. In Jira, open **Apps → The Recall**.
3. Click **Load sample data** and choose a Confluence space and a Jira project. It creates six short pages and two claims. Everything is green.
4. Click **Break the proof**. Monthly uptime on the "Service metrics (sample)" page drops to 99.5%. The "99.9% uptime" claim turns red, **No longer true**, with six places.
5. Click **Start recall**, enter `99.5% uptime`, and click **Create 6 tasks and start recall**. One Jira task per place is created and assigned.
6. In Confluence, edit **Pricing page copy (sample)**, change 99.9% to 99.5%, and publish. Back in The Recall, its card turns green: **Fixed, checked by The Recall**. The screen refreshes every 5 seconds.
7. In Jira, move another page's task (for example Enterprise sales pitch) to **Done** without editing its page. Its card shows **Task closed, claim still there** and the task gets one comment. On the task, open **The Recall** panel (from the issue's Apps button if it isn't showing) to see the red warning.
8. For an outside place, click **Confirm fixed** and add a link or note. A recall closes only when every place is fixed.
9. If Rovo is enabled, open the Rovo chat, choose **The Recall** agent and ask: "Can I still say we have 99.9% uptime?"

To start again, use **Settings → Remove sample data**. It deletes only the sample pages and claims, and lists the sample Jira tasks for you to delete.
