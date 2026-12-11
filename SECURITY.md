# Security policy

## Supported versions

Only the latest release of the Level Lock integration receives security fixes. Update
the integration from Gladys before reporting a problem.

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub: open the [Security tab](https://github.com/prohand/gladys-level-lock/security)
of this repository, then **Report a vulnerability**.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is published
once users can update.

## What the integration keeps

- The email and password of the Level account, in the Gladys configuration of
  the integration: the password also decrypts the key that signs the lock
  commands. Only a derived value is sent to Level, never the password itself.
- The Level session token, in `/data/level-session.json` (the integration's
  own volume).

Neither is ever written to the logs. A report showing otherwise is in scope.

## Scope

In scope: the code of this repository and the Docker image it publishes.

Out of scope: Gladys Assistant itself (report to
[GladysAssistant/Gladys](https://github.com/GladysAssistant/Gladys/security)) and
the third-party services and APIs this integration talks to (the Level cloud:
report to Level Home Inc.).
