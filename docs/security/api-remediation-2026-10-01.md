# API authorization audit and fixes

This historical audit covers the original API and website deployment. Use the [Coolify runbook](../../ops/coolify/README.md) for this branch.

This patch addresses the confirmed API findings at baseline `ddfab259e238b9fb4156b12377429f96104b76e9` and applicable findings from the supplied `security-audit-2026-10-01.md`. Verification used disposable SQLite databases, synthetic accounts, and local HTTP servers. No existing database or deployed instance was changed.

| Supplied finding                      | Result in this repository                                                                                                                                                                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SA01: active uploaded documents       | Raw media now carries `Content-Security-Policy: sandbox`, including cache revalidation responses. Chromium ran the synthetic HTML script before the fix and blocked it afterward. The production website proxy preserves the header.                           |
| SA02: privileged impersonation        | The API rejects targets whose effective permissions exceed the actor's. Every impersonated request and SSE access check revalidates that relationship and the originating session.                                                                             |
| SA03: impersonated API-key management | Direct list, create, update, and delete requests now require a session for the caller's own account.                                                                                                                                                           |
| SA04: mixed-case administration gates | The described frontend is a different checkout. This website puts permission checks on individual matched routes, rather than a case-sensitive `/admin/` prefix. No equivalent prefix check needed changing.                                                   |
| SA05: client-address handling         | API proxy calls, server reads, and login/registration form handlers now use the same forwarding policy. Caller-supplied forwarding headers are removed and replaced with the validated address. Per-account password throttling supplements per-IP throttling. |
| SA06: capabilities in logs            | API request logs now record route templates rather than request URLs, omitting query values and capability path segments. Unknown routes use a generic response instead of echoing the URL. The report's separate frontend logger is absent here.              |
| SA07: redirect normalization          | Return paths are canonicalized before checking their final origin and slash prefix. External and backslash destinations are rejected; accepted results are idempotent.                                                                                         |
| SA08: logout during impersonation     | Impersonation records its originating session. Logout revokes that parent and its children in one transaction, even when only the active cookie arrives. Other device logins remain valid.                                                                     |
| SA09: private HTML headers            | Private/no-store HTML headers already existed. Root responses now also deny framing. Production HTTP checks confirmed both policies.                                                                                                                           |

Additional confirmed authorization defects are fixed:

- Removing the actor's management permission, promoting the target, expiring the parent session, or revoking it now prevents continued impersonation access.
- Impersonation cannot list or revoke the target's login sessions.
- An owner without `canCreateFolderLinks` cannot reactivate an expired share through PATCH.
- Role creation, permission edits, role assignment, and user creation with selected roles cannot grant permissions absent from the caller's effective permissions. This also respects API-key scope. This policy follows the report's requirement that management permissions remain separate.

The original escalation was reproduced end to end: a user manager was denied role assignment, impersonated an administrator, assigned itself the admin role, and then had administrative permissions in its own session. A separate reproduction created a target API key that still worked after the actor was banned. Regression tests now require those operations to be denied.

The API JSON body limit is reduced from 1 GiB to 1 MiB, and login strings have explicit bounds. A production-app test verifies rejection of oversized JSON while streaming a 2 MiB multipart file successfully. This is not a load-test assessment of every resource limit.

## Validation

### Follow-up findings

A second pass confirmed and fixed three additional defects:

- **Default-role privilege escalation:** user creation without selected roles bypassed the permission-grant ceiling. A manager could create a controllable account with permissions they lacked if an administrator had expanded the default role. Default-role grants now receive the same permission check as explicit grants.
- **Stale authorization during user creation:** password hashing yielded after authorization. Revoking the caller's session, removing their management permission, narrowing their API-key scope, or promoting the selected role during hashing could still allow creation. Immediately before inserting the account, a transaction revalidates the credential, effective permissions, and current role permissions, then inserts the user and memberships together.
- **Stale credentials during login:** resetting a password or banning an account while password verification was running could still issue a session based on the earlier account snapshot. Login now checks that the verified password hash remains current and the account remains unbanned in the transaction that creates the session.

Seven deterministic regression cases failed before these fixes and passed afterward. They pause real password hashing or verification to exercise the concurrent changes, and check that denied user creation leaves no account behind and denied login returns no session cookie. These findings do not establish that every asynchronous API operation is race-free.

Validation passed: 209 tests across 43 files. Both application typechecks and the production website build passed in the initial pass; the API typecheck was rerun for the API-only follow-up. Run the regression suites with:

```sh
pnpm test
pnpm --filter @files/api build:check
```

The focused authorization tests are in `apps/api/__tests__/routes/authorizationAudit.test.ts`. Migration tests verify preservation of normal sessions, removal of legacy impersonation sessions, and foreign-key deletion of related sessions. Existing account, ban, session, sharing, upload, and media tests remain part of verification.

An isolated production website with a synthetic upstream confirmed that both API proxy requests and login form requests forwarded `198.51.100.23` from the chain `203.0.113.99, 198.51.100.23` with one trusted edge hop. The client-prepended address was ignored. Unit tests also cover zero trusted hops, which ignores the entire incoming chain. Production HTML returned private/no-store and framing restrictions; proxied HTML media retained its sandbox.

## Deployment requirements and limits

Apply the `20261001113718_impersonation_parent_session` migration before starting the updated API. It invalidates existing impersonation sessions because their original login cannot be identified reliably. Normal login sessions remain intact.

`WEBSITE_TRUST_PROXY_HOPS` defaults to `0`. Configure it only when every request passes through that exact number of trusted proxies and direct access to the website server is restricted. Coolify Compose sets it to `1` for its edge proxy. The API must trust the website connection for the sanitized address to take effect; the existing Coolify API configuration uses `TRUST_PROXY=1` on its internal service. Other deployment topologies need their corresponding values. No deployed proxy chain was tested.

The patch prevents new impersonation-issued keys. It does not revoke previously issued target-account keys. Existing `api_key.created` audit records retain the initiating actor and `impersonatedUserId`; use those records when reviewing historical credentials.

The supplied dependency advisory counts concern another frontend and lockfile. They are not claimed as findings or fixed advisories in this repository. Historical secret scanning, external dependency auditing, resource-exhaustion testing, and full deployment testing remain outside this patch. The existing frontend session-cookie propagation was already covered by a passing regression test and was retained.
