# Security policy

[Report a vulnerability privately on GitHub](https://github.com/chibisafe/chibisafe/security/advisories/new).

Please keep the details out of public issues, pull requests, and Discord. We'll use the private report to ask follow-up questions and coordinate disclosure with you.

We aim to acknowledge security reports within 14 days of submission. Resolution times depend on the severity and complexity of the vulnerability.

## Supported versions

We accept security reports for chibisafe v7 and later. Earlier versions are no longer supported.

## What to report

We welcome reports about vulnerabilities in chibisafe, including its API, official container images, and deployment defaults. Examples include a user modifying another user's files without permission or an expired folder share still listing its contents.

Actions that fall within an administrator's intended permissions are out of scope. Vulnerabilities that allow administrators to exceed those permissions, including gaining unauthorized access to the underlying host, remain in scope.

If the problem is specific to how someone configured their instance, contact the operator privately. If our defaults or setup instructions caused the exposure, please tell us.

## What to include

- The chibisafe version, image tag, or commit you tested and how you deployed it.
- Any settings, account roles, or permissions needed to reproduce the issue.
- The shortest steps you can give us to reproduce it, ideally on a fresh instance.
- What you expected, what happened, and what an attacker could access or change.

Only test on instances you own or have explicit permission to test. Use test accounts and files. Remove credentials, API keys, private links, and personal data from any logs or screenshots.

## Scanner and AI-assisted reports

Please verify findings yourself before submitting them. A scanner alert, dependency version, or AI-generated description alone doesn't tell us how chibisafe users are affected. Include the behavior you observed and its impact. If confirming the impact would put someone else's data at risk, stop and explain what you observed so far.
