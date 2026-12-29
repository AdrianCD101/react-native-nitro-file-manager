# react-native-nitro-file-manager

A file system library for React Native on Nitro Modules. Besides plain file and directory work, it lets the user pick and export files, share files with other apps, save to and pick from the media library, and run plain-HTTP file transfers.

## Language

### Shared

**Request**:
One async call from start to finish, such as a **Pick**, **Share**, **Publish**, **Transfer**, copy, or hash.
_Avoid_: operation, job

**Cancel**:
Stopping a **Request** before it finishes, via the caller's `AbortSignal` or the Android background-transfer notification's Cancel. A **Request** that already finished stays finished.
_Avoid_: abort (for the outcome), dismiss

**Session**:
The time a system screen (**Chooser**, share sheet, or open-with menu) is showing. It can last longer than its **Request**.
_Avoid_: presentation, request

**Presentation gate**:
The single slot that only one **Session** can hold at a time.
_Avoid_: lock, UI slot

**Foreground app**:
The app is open and in front of the user, so it can show a system screen or start a **Background download** or **Background upload**.
_Avoid_: presenter, foreground host

**Dismissal**:
The user closing a system screen without a **Pick**, **Export**, or **Handoff**.
_Avoid_: cancel (that is a **Cancel** of the **Request**)

**Provider**:
The app or storage service that owns a file or directory outside this app, such as iCloud Drive or Google Drive.
_Avoid_: source app

**Foreign entry**:
A file or directory object that this library did not create.
_Avoid_: external object

**Sweep**:
Cleanup run by a later **Request** to remove library-owned leftovers (abandoned **Staging**, empty import folders, or expired **Share copies**).
_Avoid_: eviction, garbage collection

**Publish**:
Placing a copy of a file where the user can find it in the system file browser, with no prompt. Differs from an **Export**, where the user chooses the destination.
_Avoid_: download, save, export

**Media library**:
The device's shared store of photos and videos, browsed in the system photos app. The app can save into it (via `Gallery`) and **Pick** from it.
_Avoid_: photo library, camera roll, gallery (for the store itself; `Gallery` is the API root)

**Capture date**:
When a photo was taken, as the file's own EXIF `DateTimeOriginal` records it, with its UTC offset when recorded. `File.captureDate()` reads it.
_Avoid_: creation date, date taken, timestamp

**Capture location**:
Where a photo was taken, as the file's own EXIF GPS coordinates record it. `File.captureLocation()` reads it.
_Avoid_: geotag, place, device location (that is where the phone is now)

**Album**:
A named collection in the **Media library** that the system photos app shows: a folder on Android, a Photos album on iOS. `Gallery.save` saves into one with `android.album` or `ios.album`.
_Avoid_: collection, folder (for the user-facing grouping)

### Picker

**Pick**:
The user choosing existing files or a directory in a **Chooser** and giving them to the app.
_Avoid_: select, import (for the act itself)

**Chooser**:
The system screen for picking files or directories from storage, picking items from the **Media library**, or choosing an **Export** destination.
_Avoid_: picker dialog, file browser

**Copy mode**:
A file **Pick** that gives the app its own **Import**. This is the default.

**Open mode**:
A file **Pick** that gives the app the original file in place. Directories always open in place.
_Avoid_: reference mode

**Import**:
The app's own copy of a file made by a **Copy mode** or **Media library** **Pick**. It belongs to the caller once handed over.
_Avoid_: cached file, picked copy

**Staging**:
Unfinished Picker work (such as an in-progress **Import** or a renamed **Export** copy before the **Chooser**) owned by the library.
_Avoid_: temp, scratch

**Export**:
Saving a copy of a file to a destination the user chooses in a **Chooser**, returning that destination opened in place.
_Avoid_: save as, share

**Saved access**:
Lasting access to a picked, exported, or **Sandbox entry** file or directory across app restarts.
_Avoid_: bookmark, persisted URI

**Registration**:
The stored record for one **Saved access**, listed by `listRegistrations()`.

**Token**:
The opaque ID string of one **Registration**, returned by `persist()`.
_Avoid_: bookmark, key

**Grant**:
Permission from the OS or a **Provider** to read or write a file or directory outside the app.
_Avoid_: scope, permission (alone)

**Access lease**:
A hold on a **Grant** that keeps it alive while something still needs the file or directory.
_Avoid_: retain, reference

**Sandbox entry**:
A file or directory inside the app's own storage. It needs no **Grant**.
_Avoid_: local file

### Sharing

**Share**:
Sending **Share copies** of existing files out of the app through the share sheet.
_Avoid_: send, export

**Open with**:
Showing the open-with menu so another app can open the original file in place.
_Avoid_: open in, view

**Share copy**:
The library's own copy of a file being shared. Other apps read this, not the original.
_Avoid_: staged file, attachment

**Share cache**:
The app-private cache where **Share copies** live until a **Sweep** removes them.

**Preparation**:
Creating every **Share copy** before the share sheet shows.
_Avoid_: staging (Picker word)

**Handoff**:
The user choosing a target app in the share sheet or open-with menu. It does not mean the file arrived or was read.
_Avoid_: success, delivered, completed

### Network

**Transfer**:
A **Request** that moves one file's bytes between a file on the device and one URL: a **Download** or an **Upload**.
_Avoid_: task, network operation

**Download**:
A **Transfer** from a URL into a file.
_Avoid_: fetch, save

**Upload**:
A **Transfer** of a file's bytes to a URL.
_Avoid_: send, post

**Partial file**:
The bytes a foreground **Download** has received so far, kept on disk when `resumable` is enabled so it can resume.
_Avoid_: temp file, staging

**Resume data**:
The opaque text a resumable **Download** gives while it runs, and again on its error, so a later **Request** can continue from its **Partial file**, also after the app was killed.
_Avoid_: pause token, checkpoint

**Background download**:
A **Download** the system carries on after the app is suspended or killed. Its outcome waits until its **Request** settles or the app runs an **Attach**.
_Avoid_: background task, offline download

**Background upload**:
An **Upload** the system carries on after the app is suspended or killed. It sends a **Snapshot**, and its outcome waits until its **Request** settles or the app runs an **Attach**.
_Avoid_: background task, queued upload

**Snapshot**:
The library's own copy of a **Background upload**'s request body, written when the upload starts so the source can change or go away afterwards.
_Avoid_: staging file, temp file, body file

**Attach**:
A **Request** that joins an earlier **Background download** or **Background upload** by ID and settles with its live or stored outcome.
_Avoid_: resume (that continues a **Partial file**), reattach, collect
