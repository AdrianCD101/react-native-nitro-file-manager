# Example app

The React Native app used to test and QA `react-native-nitro-file-manager`. It is not a
showcase for consumers: the library README covers the public API.

## What is in it

Home links to five module screens. Each module owns a folder under `src/` with its screen,
its QA driver screens and the driver logic under `checks/`.

| Module  | Folder            | Purpose                                                                                              |
| ------- | ----------------- | ---------------------------------------------------------------------------------------------------- |
| Listing | `src/fileSystem/` | Storage locations, directory listing and metadata.                                                   |
| Pickers | `src/picker/`     | Import, multi-import, export, grant survival, Activity recreation, external providers, abort, death. |
| Sharing | `src/sharing/`    | Share sheet and "open in" scenarios: dismissal, background, recovery, foreign grants, viewers.       |
| Gallery | `src/gallery/`    | Media-library saves, permission and source checks.                                                   |
| Network | `src/network/`    | Background download and background upload across a process kill.                                     |

Driver screens render one verdict per action so an Argent e2e test can read it. Route names double
as `nav-<route>` and `screen-<route>` test IDs, and every screen has a deep link under the
`nitrofm://` scheme (see `src/navigation/routes.ts`).

`__tests__/` holds the on-device Harness suites (`*.harness.ts`) and the pure-JS Jest suites
under `unit/`.

## Running it

From the repository root:

```sh
bun install
bun run --cwd example ios        # or: bun run --cwd example android
bun run harness:ios              # or: bun run harness:android
bun run test                     # Jest
```

Harness runs against the app that is already installed; rebuild after native changes. Devices
default to the values in `rn-harness.config.mjs` (iPhone 18 Pro on iOS 27.2, `Pixel_10` on
Android); override them with `DEVICE_MODEL`, `IOS_VERSION`, `AVD_NAME` and the related
environment variables used there.

Device QA work is tracked in GitHub Issues (see `docs/agents/issue-tracker.md`).
