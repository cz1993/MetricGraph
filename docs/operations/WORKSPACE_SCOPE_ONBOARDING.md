# Workspace-scope onboarding

1. Open **Connections** and retain the Microsoft Fabric provider.
2. Paste one exact display name per line and choose **Resolve and check access**.
3. Resolve duplicate names by selecting the intended stable ID. Treat not-found names as access/name corrections; never substitute a similar workspace silently.
4. Review semantic-model/report counts and visual-evidence coverage. Partial visual coverage is acceptable only when the limitation is understood.
5. Start the initial scan. The job is asynchronous and safe to leave; its stages and terminal state remain queryable.
6. Review explicit gaps, classifications, and generated reconciliation cases. Assign human owners before approving any KPI contract.

The saved IDs—not mutable names—define root scope. A thin report may cause a referenced external semantic model to be read as evidence only. Its hosting workspace does not join governed root scope until an administrator explicitly adds it and creates an audited scope revision.

The synthetic demo intentionally includes two `Regional Sales` workspaces to prove disambiguation and an encrypted/partial report to prove honest coverage behavior.
