# A server set up for portal sign-in

`OMB_ADMIN_URL`, `OMB_ADMIN_WORKSPACE` and `OMB_ADMIN_MEMBERSHIP` name a sign-in
portal run by an operator. This repository has no client for such a portal, so a
server given any of the three, valid or not, closes every remote way in: pages
and paired sessions answer 503, and pairing and email sign-in answer 403. It
never falls back to email or QR sign-in.

Unproxied loopback without a session is a *service*, not the owner (see
[shared-workspace trust](shared-workspace-trust.md)): it keeps health, the
guarded message routes and the bots' capability routes, and every admin change
needs a session. For recovery an operator restarts with
`OMB_LOOPBACK_TRUST=owner`, or removes the three settings.

My Cloud and Team Cloud do not use these settings: a Cloud home refuses to start
when any of them is set.

## Isolated verification

Read [the verification entry point](README.md) first. Run only disposable
fixtures; do not point these tests at an existing app or workspace.

```sh
pnpm exec vitest run server/hosted-access.test.ts server/hosted-models-api.test.ts server/email-signin.test.ts server/sessions.test.ts server/request-auth.test.ts
```

The full-server fixture launches an owned server with a disposable home and
checks the closed doors, the owner's access on the machine, and what a local
service may call. The hosted-model fixture checks that only assigned models are
offered and that saved choices follow a changed assignment.
