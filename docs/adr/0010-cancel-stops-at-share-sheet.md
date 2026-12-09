# Cancel stops working once the share sheet shows

Cancelling a share before the library commits to showing the share sheet rejects with `cancelled` and shows no sheet. Once committed—including while the system is still bringing the sheet up—cancel is ignored and the request settles from the share sheet. Force-closing an open Android share sheet can race with the user choosing a target app, so both platforms stop cancelling at the same commit point (ADR-0029).

## Considered options

- **Dismiss the open share sheet on cancel:** force-closing the Android share sheet races with the user choosing a recipient app and cannot behave reliably on both platforms.

## Proof

- Harness asserts that cancelling before the sheet shows rejects `cancelled` and starts no session (`example/__tests__/sharing/sharePresentation.harness.ts`).
- Untested: cancelling while a real share sheet is on screen and pending; saved late-cancel cases cancel after the native outcome is already known (`example/__tests__/sharing/shareReceiver.android.harness.ts`, `example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
