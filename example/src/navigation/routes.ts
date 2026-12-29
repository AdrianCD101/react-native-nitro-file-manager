// Route names double as the `nav-<route>` / `screen-<route>` test IDs Argent e2e tests target.

export const moduleRoutes = ["Listing", "Pickers", "Sharing", "Gallery", "Network"] as const;

export const pickerTestRoutes = [
  "PickerImport",
  "PickerMultiImport",
  "PickerExport",
  "PickerGrantKill",
  "PickerRecreation",
  "PickerExternalProvider",
  "PickerChooserAbort",
  "PickerProcessDeath",
  "PickerInPlaceCopy",
  "PickerMediaImport",
  "PickerCaptureDate",
] as const;

export const galleryTestRoutes = ["GalleryPermission", "GallerySource", "GalleryAlbum"] as const;

export const networkTestRoutes = [
  "NetworkBackgroundDownload",
  "NetworkBackgroundUpload",
  "NetworkNotificationDenied",
  "NetworkResumeAfterKill",
] as const;

// SharingRecoveryChecks comes first so its link needs no scroll: AS-9 flows open it after every
// kill, and `scroll-to` sometimes flings on the Android emulator.
export const sharingTestRoutes = [
  "SharingRecoveryChecks",
  "SharingForeignGrantChecks",
  "SharingBackgroundChecks",
  "SharingOpenChecks",
  "SharingOpenViewerChecks",
  "SharingExclusionChecks",
  "SharingProgressChecks",
  "SharingSourceChecks",
  "SharingLifecycleChecks",
  "SharingDuplicateChecks",
  "SharingDismissalChecks",
  "SharingWindowChecks",
  "SharingChooserActionChecks",
  "SharingRecreationChecks",
  "SharingOpenExternalChecks",
  "SharingHiddenActivityChecks",
] as const;

export const routes = [
  "Home",
  "Publish",
  ...moduleRoutes,
  ...pickerTestRoutes,
  ...galleryTestRoutes,
  ...networkTestRoutes,
  ...sharingTestRoutes,
] as const;

export type ModuleRoute = (typeof moduleRoutes)[number];

export type PickerTestRoute = (typeof pickerTestRoutes)[number];

export type GalleryTestRoute = (typeof galleryTestRoutes)[number];

export type NetworkTestRoute = (typeof networkTestRoutes)[number];

export type SharingTestRoute = (typeof sharingTestRoutes)[number];

export type RouteName = (typeof routes)[number];

export type RootStackParamList = Record<RouteName, undefined>;

export const scheme = "nitrofm";

// `nitrofm://<path>` opens that screen directly.
export const routePaths: Record<RouteName, string> = {
  Home: "home",
  Listing: "listing",
  Publish: "filesystem/publish",
  Pickers: "pickers",
  PickerImport: "pickers/import",
  PickerMultiImport: "pickers/multi-import",
  PickerExport: "pickers/export",
  PickerGrantKill: "pickers/grant-kill",
  PickerRecreation: "pickers/recreation",
  PickerExternalProvider: "pickers/external-provider",
  PickerChooserAbort: "pickers/abort-under-chooser",
  PickerProcessDeath: "pickers/process-death",
  PickerInPlaceCopy: "pickers/in-place-copy",
  PickerMediaImport: "pickers/media-import",
  PickerCaptureDate: "pickers/capture-date",
  Sharing: "sharing",
  SharingOpenChecks: "sharing/open-checks",
  SharingOpenViewerChecks: "sharing/open-viewer-checks",
  SharingExclusionChecks: "sharing/exclusion-checks",
  SharingProgressChecks: "sharing/progress-checks",
  SharingSourceChecks: "sharing/source-checks",
  SharingLifecycleChecks: "sharing/lifecycle-checks",
  SharingRecoveryChecks: "sharing/recovery-checks",
  SharingForeignGrantChecks: "sharing/foreign-grant-checks",
  SharingBackgroundChecks: "sharing/background-checks",
  SharingDuplicateChecks: "sharing/duplicate-checks",
  SharingDismissalChecks: "sharing/dismissal-checks",
  SharingWindowChecks: "sharing/window-checks",
  SharingChooserActionChecks: "sharing/chooser-action-checks",
  SharingRecreationChecks: "sharing/recreation-checks",
  SharingOpenExternalChecks: "sharing/open-external-checks",
  SharingHiddenActivityChecks: "sharing/hidden-activity-checks",
  Gallery: "gallery",
  GalleryPermission: "gallery/permission",
  GallerySource: "gallery/source",
  GalleryAlbum: "gallery/album",
  Network: "network",
  NetworkBackgroundDownload: "network/background-download",
  NetworkBackgroundUpload: "network/background-upload",
  NetworkNotificationDenied: "network/notification-denied",
  NetworkResumeAfterKill: "network/resume-after-kill",
};

// What the screen is about first, the QA case code last.
export const routeLabels: Record<Exclude<RouteName, "Home">, string> = {
  Listing: "Listing metadata",
  Publish: "Publish in Files · FS-P1",
  Pickers: "Pickers",
  Sharing: "Sharing",
  Gallery: "Gallery",
  PickerImport: "Single import · AP-2",
  PickerMultiImport: "Multi-import, same names · AP-3",
  PickerExport: "Export a copy · AP-21",
  PickerGrantKill: "Picker grants survive a kill · AP-13",
  PickerRecreation: "Host recreation with the chooser up · AP-20",
  PickerExternalProvider: "Another app's storage (Preview) · AP-2/5/7/11/13-15, AL-3",
  PickerChooserAbort: "Abort under a real chooser · C2",
  PickerProcessDeath: "Recover an import after process death · C6",
  PickerInPlaceCopy: "Copy a folder picked in place · AP-23",
  PickerMediaImport: "Photos and videos through the photo picker · AP-24",
  PickerCaptureDate: "Capture dates and locations of picked photos · AP-25",
  SharingOpenChecks: "Open with, no handler · AS-20",
  SharingOpenViewerChecks: "Open viewer, dismiss and reopen · AS-18/AS-19",
  SharingExclusionChecks: "Competing UI exclusion · AS-4/AS-13/AS-21",
  SharingProgressChecks: "Share progress and saved copies · AS-7/AS-1",
  SharingSourceChecks: "Picked, extensionless and bundled sources · AS-5",
  SharingLifecycleChecks: "Host lifecycle while the chooser is open · AS-22",
  SharingRecoveryChecks: "Crash recovery and retained handoffs · AS-9",
  SharingForeignGrantChecks: "Recipient read after host restart · SH12",
  SharingBackgroundChecks: "Release preparation in the background · AS-14",
  SharingDuplicateChecks: "Duplicate names · AS-2",
  SharingDismissalChecks: "Dismissal and Print · AS-3",
  SharingWindowChecks: "Sheet windows · SH7/SH8/SH10/SH12",
  SharingChooserActionChecks: "Chooser Copy and Edit actions · AS-12",
  SharingRecreationChecks: "Host recreation with the chooser up · SH13",
  SharingOpenExternalChecks: "Open another app's file · AS-18 external",
  SharingHiddenActivityChecks: "Hidden share activities · AS-23",
  GalleryPermission: "Photos permission paths · AG-3",
  GallerySource: "Source backends and lifetime · AG-7",
  GalleryAlbum: "Photos albums: upgrade and Limited access · AG-9",
  Network: "Network",
  NetworkBackgroundDownload: "Background download across a kill · AN-1",
  NetworkBackgroundUpload: "Background upload across a kill · AN-2",
  NetworkNotificationDenied: "Background download with notifications denied · AN-3",
  NetworkResumeAfterKill: "Download resumed after a kill · AN-4",
};

export const routeDescriptions: Record<RouteName, string> = {
  Home: "Storage, directories and the module screens.",
  Publish:
    "Publish a copy without a chooser, inspect it in the file browser, then remove the fixture.",
  Listing: "Browse metadata snapshots from app directories with Directory.listInfo().",
  Pickers:
    "Manual file, image and directory pickers, persist/restore tokens, and the picker QA drivers.",
  Sharing: "Manual share sheet and open-with actions, plus the sharing QA drivers.",
  Gallery: "Manual Gallery.save of image and video fixtures, plus the gallery QA drivers.",
  PickerImport:
    "Pick one file in copy mode; the copy must be app-owned with matching bytes and the original untouched.",
  PickerMultiImport:
    "Pick two same-named files together; each copy gets its own parent and nothing is overwritten.",
  PickerExport:
    "Save an owned copy through the system chooser; bytes match, the source is untouched, the result opens in place.",
  PickerGrantKill:
    "Persist one picked file twice, kill and relaunch, restore both tokens and read the same bytes, then forget them independently.",
  PickerRecreation:
    "Recreate the Android host Activity with DocumentsUI up; select or dismiss, repeat after an abort in dismissal; one outcome, one presentation, gate free.",
  PickerExternalProvider:
    "Pick Preview's folder and files through Files: copy and open picks, an owned child, listInfo, persist across a kill, holders after forget, deletion.",
  PickerChooserAbort:
    "Abort while the chooser is visible; reject a competing pick, discard a late selection and import a fresh copy after dismissal.",
  PickerProcessDeath:
    "Kill an import before publication, inspect the abandoned staging after relaunch, then recover through another import.",
  PickerInPlaceCopy:
    "Pick an empty folder outside the app, copy it into the app, and refuse copying it into itself; run on a physical iPhone.",
  PickerMediaImport:
    "Pick photos and videos through the system photo picker; copies keep their format, onImportStart fires before loading, and cancel works mid-download.",
  PickerCaptureDate:
    "Pick photos through the system photo picker and read each copy's EXIF capture date and location; the 2030 test photo keeps its date and offset.",
  SharingOpenChecks:
    "Open a file with no installed handler (noHandler, nothing shown), then open one that has a viewer.",
  SharingOpenViewerChecks:
    "Open a PDF and an image with their sole installed viewer, then dismiss and reopen a chooser.",
  SharingExclusionChecks:
    "Competing shares and opens reject busy; Picker, share and open exclude each other.",
  SharingProgressChecks:
    "Share large, zero-byte and mixed batches with monotonic, throttled progress; saved copies outlive their originals.",
  SharingSourceChecks:
    "Share picked open-mode originals (SAF on Android, Files on iOS), owned extensionless and (Android) bundled sources; prepared copies keep MIME and bytes.",
  SharingLifecycleChecks:
    "Rotate, or leave and return, while the chooser is open; each request settles once and a follow-up share works.",
  SharingRecoveryChecks:
    "Kill mid-preparation, while armed and after handoff; abandoned batches are recovered, armed ones get a fresh 24-hour grace, handed-off ones are kept.",
  SharingForeignGrantChecks:
    "Share through the chooser to a separate Android app, replace the host process, then verify the recipient’s first read and clean up.",
  SharingBackgroundChecks:
    "Leave during held preparation, verify one foreground error without a late sheet, then return and share again.",
  SharingDuplicateChecks:
    "Share two same-named files with a repeated entry; the recipient gets three items with the right contents and names.",
  SharingDismissalChecks:
    "Dismiss the share sheet, or cancel Print on iOS; each request settles once as dismissed and a follow-up share works.",
  SharingChooserActionChecks:
    "Share text and back out, share an image and use the chooser Edit action; each request settles once with the gate released.",
  SharingWindowChecks:
    "Injected copy, cleanup and sweep faults; aborts after the presentation commit; a retry sheet releasing an old worker; a kill before the expiry write.",
  SharingRecreationChecks:
    "Recreate the Android host Activity with the share or open chooser up; each request settles once, the source stays intact and the gate frees.",
  SharingOpenExternalChecks:
    "Pick a file in Preview's folder through Files and open it in Preview; access is retained through and after the handoff.",
  SharingHiddenActivityChecks:
    "iOS: the share sheet offers Copy, then hides it when it is excluded; each request settles as dismissed.",
  GalleryPermission:
    "Save under the grant, deny and recovery paths of the Photos add-only permission.",
  GallerySource:
    "Save from local, content:// and asset:// sources (Android) or a picked provider file (iOS).",
  GalleryAlbum:
    "Save into a Photos album after add-only access is upgraded, or under Limited access, and read the album back.",
  Network: "Downloads and uploads over plain HTTP, and the network QA drivers.",
  NetworkBackgroundDownload:
    "Start a background download from the fixture server, end the process, relaunch and attach; the system finished it meanwhile.",
  NetworkBackgroundUpload:
    "Start a background upload to the fixture server, end the process, relaunch and attach; the system finished it meanwhile and the attach resolves with the reply's status.",
  NetworkNotificationDenied:
    "With the notification permission denied before launch, a background download still runs to its end and the permission stays denied.",
  NetworkResumeAfterKill:
    "Start a resumable download from the fixture server, end the process, relaunch and resume from the resume data stored while it ran.",
};

export const screenTestID = (route: RouteName) => `screen-${route}`;

export const navTestID = (route: RouteName) => `nav-${route}`;
