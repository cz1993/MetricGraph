# Workspace-scope onboarding

1. Sign in to Studio as an administrator. Open **Connections**. Review **What gets shared** and inspect the scanner policy.
2. Enter exact display names and choose **Resolve and check access**, or follow the [CLI import instructions](CONNECTIONS.md#import-a-workspace-list).
3. Resolve duplicate names by selecting the intended stable ID. Treat not-found names as access/name corrections; never substitute a similar workspace silently.
4. Run **Run capability preflight**. Review workspace, model and report counts. Verify actual visual evidence after the scan. Changing a selection clears the review.
5. Start the initial scan. The job is asynchronous and safe to leave; its stages and terminal state remain queryable.
6. Arrange the separate metadata scope grant for each authorized reader. Review explicit gaps, classifications, and generated reconciliation cases. Assign human owners before approving any KPI contract.

The saved IDs—not mutable names—define root scope. A thin report may cause a referenced external semantic model to be read as evidence only. Its hosting workspace does not join governed root scope until an administrator explicitly adds it and creates an audited scope revision.

The synthetic demo intentionally includes two `Regional Sales` workspaces to prove disambiguation and an encrypted/partial report to prove honest coverage behavior.

The planned live-query increment reuses this saved scope as the outer model allowlist, but authorization remains per user and per semantic model. Adding a workspace to scan scope does not automatically grant DAX, `INFO.VIEW`, SemPy, AI-result access, or report publication. See the [enterprise execution plan](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md).
