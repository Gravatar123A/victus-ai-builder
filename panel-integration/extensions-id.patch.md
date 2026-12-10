# Panel patch — feature id `ai-builder`

The Builder tab is gated by the panel's extension system. Two small edits make `ai-builder` a valid
feature id; the backend catalogue change is in
[`PanelExtensionService.patch.md`](./PanelExtensionService.patch.md).

## 1. Client union — `resources/scripts/lib/extensions.ts`

Add `'ai-builder'` to the `PanelExtensionId` union (top of the file):

```ts
export type PanelExtensionId =
    | 'files'
    | 'domains'
    /* … existing ids … */
    | 'server-discovery'
    | 'ai-builder';            // ← add
```

That is all the client needs: `featureVisibleForServer()` already reads
`server.visibleFeatures` / `settings.victus.extensions['ai-builder']`, and the tab entry declares
`featureId: 'ai-builder'` (see [`routes.snippet.ts`](./routes.snippet.ts)).

> Do **not** add it to `BUILTIN_CLIENT_FEATURES` — the builder is opt-in per nest/egg/server, so it
> must go through the normal admin toggle, not the always-visible escape hatch.

## 2. Type of the route entry

`ServerRouteDefinition.featureId` is typed `PanelFeatureId`. With the union extended the entry
type-checks without a cast; keep the `as const` in `routes.snippet.ts` so the literal narrows.

## Verification

After applying both patches: `yarn build` (webpack) must stay clean, and
`GET /api/client/servers/{uuid}` should include `"ai-builder"` in `visible_features` for a server in
an enabled nest once an admin toggles the feature at `GET/PATCH /admin/extensions`.
