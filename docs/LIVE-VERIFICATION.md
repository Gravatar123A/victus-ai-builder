# Live verification — 10 December 2026

Target: `https://control.victuscloud.com/server/ed1887a0/ai-builder` (legacy URL), server
`ed1887a0-688d-40a6-9435-07f8ce93ec02`. This URL now redirects into AI Developer.

## Confirmed live before this change

- VictusBuilder loaded on the target Paper server and connected to the gateway.
- Gateway readiness reported healthy Postgres/Redis and the target server's socket.
- Authenticated server details, usage and library requests returned 200.
- A 3×3×3 scan returned 200; the test location at `(0,310,0)` was empty and unloaded.
- A nine-block build request was accepted, then failed before planning with provider HTTP 402.
  No test blocks were placed.
- OpenRouter's key allowance was approximately $79.80, but account credits were exhausted
  (`total_credits=20`, `total_usage≈20.197`). A key's remaining allowance is not funded account balance.

## Reliability and access changes

- AI Builder lives inside AI Developer. Minecraft eligibility comes from assigned egg/nest names,
  excluding generic Java images and customer-editable startup text. Backend gates run before
  session issuance or plugin installation; extension overrides cannot bypass eligibility.
- Browser JWTs carry the authorized server id. REST resources and WebSocket subscriptions check it,
  including admin browser sessions. Unscoped customer sessions must refresh. The trusted panel
  service retains its unscoped administrative JWT.
- Every provider request specifies an output budget; routing uses 256 tokens. Funding failures
  produce an actionable message displayed in the Build tab.
- Cancelling planning aborts the model request and prevents later placement. Stop-all covers planning
  as well as dispatched work. Failed database admission releases its concurrency slot.
- Plugin preparation/validation/protection refusals report a failed result. Unloaded target chunks
  are refused under the default loaded-chunk policy rather than waiting indefinitely.
- History requests wait for plugin acknowledgement, identify the exact job/world, and map panel
  accounts to distinct stable owners. Out-of-order requests fail explicitly. Owners can be offline.
- Editor/critic bounds use coordinates relative to the scanned anchor. Critic outages after placement
  emit a warning and release the completed job's concurrency slot.

## Acceptance still required

- Fund the configured provider account or explicitly configure another working provider credential;
  repeat real build → preview → placement → critic → edit → undo/redo on a loaded, disposable region.
- Verify the deployed AI Developer UI in a signed-in browser. The fresh automation browser was signed
  out; backend checks do not substitute for this UI test.
- Large-build confirmation needs a panel-side confirmation round-trip: the current plugin parks
  builds above `ai.confirmAboveBlocks` for in-game confirmation. This path is not yet accepted.
- In-game `job.submit` handling, pause/resume/progress forwarding, and history persistence across
  restarts still need acceptance work. Plugin history currently lives in memory.

Do not describe every feature as verified based only on healthy services or mocked pipeline tests.
