# Working on this repository

A Paseo plugin (TypeScript, `@getpaseo/plugin`). Read README.md first.

- Edit roles in `roles/<id>/ROLE.md` and skills in `skills/<name>/`, then run `npm run generate`.
  Never edit `server/generated/` by hand, and never add `ROLE.md` to a skill folder (it is
  generated).
- Run `npm run check` (typecheck and `node:test`) before proposing a change.
- Keep the runtime boundaries Paseo enforces: `client/` runs in the app (React Native primitives
  only, no DOM, no `node:` modules), `server/` runs on the daemon, `shared/` holds Zod contracts and
  plain values. No runtime dependencies beyond what Paseo provides (`@getpaseo/plugin`, `zod`,
  React, React Native, TanStack Query); the plugin has no build step.
- Imports use explicit `.ts`/`.tsx` extensions so the tests run under Node's type stripping.
- Roles stay provider-neutral: no provider, model, subscription or host names.
- Never commit real operational overlays, credentials or machine-specific absolute paths. Test
  overlays are synthetic and live in temporary folders.
- The plugin never writes to the overlay root and never changes provider configuration.
- Logs carry ids, hashes and lengths only, never instruction text, environment values or
  credentials.
