# react-native-nitro-file-manager

A file system library for React Native. Besides plain file work, it lets the user pick files, save files out, and send files to other apps through the system screens.

## Language

### Shared

**Request**:
One call that takes time to finish, such as a pick, a share, a publish, a copy or a hash, from start to finish.
_Avoid_: operation, job

**Cancel**:
The caller stopping a request before it finishes. A request that already finished stays finished.
_Avoid_: abort (for the outcome), dismiss

**Session**:
The time a system screen (picker, share sheet or open-with menu) is showing. It can last longer than its request.
_Avoid_: presentation, request

**Presentation gate**:
The single slot that only one session can hold at a time.
_Avoid_: lock, UI slot

**Foreground app**:
The app is open and in front of the user, so it can show a system screen.
_Avoid_: presenter, foreground host

**Provider**:
The app or storage service that owns a file outside this app, such as iCloud Drive or Google Drive.
_Avoid_: source app

**Foreign entry**:
A file or directory object that this library did not create.
_Avoid_: external object

**Sweep**:
A later request's cleanup of leftovers that the library owns.
_Avoid_: eviction, garbage collection

**Publish**:
Placing a copy of a file where the user can find it in the system file browser, with no prompt. Differs from an **Export**, where the user picks the place.
_Avoid_: download, save, export

**Media library**:
The device's shared store of photos and videos, which the user browses in the system photos app. The app can save into it and **Pick** from it.
_Avoid_: photo library, camera roll, gallery

### Picker

**Pick**:
The user chooses existing files or a directory in the chooser and gives them to the app.
_Avoid_: select, import (for the act itself)

**Chooser**:
The system screen for picking files from storage or the **Media library**, or for exporting files.
_Avoid_: picker dialog, file browser

**Copy mode**:
A pick that gives the app its own copy of the file. This is the default.

**Open mode**:
A pick that gives the app the original file, in place.
_Avoid_: reference mode

**Import**:
The app's own copy of a file made by a copy-mode pick. It belongs to the caller once handed over.
_Avoid_: cached file, picked copy

**Staging**:
Picker work that is not finished yet. It belongs to the library.
_Avoid_: temp, scratch

**Export**:
Saving a copy of an app file to a place the user picks outside the app.
_Avoid_: save as, share

**Saved access**:
Lasting permission to reach a picked file or directory again after the app restarts.
_Avoid_: bookmark, persisted URI

**Registration**:
The record the library keeps for one saved access. `listRegistrations` lists them.

**Token**:
The text ID of one saved access, as returned by `persist`.
_Avoid_: bookmark, key

**Grant**:
Permission from the OS or a provider to read or write a file outside the app.
_Avoid_: scope, permission (alone)

**Access lease**:
A hold on a grant that keeps it alive while something still needs the file.
_Avoid_: retain, reference

**Sandbox entry**:
A file or directory inside the app's own storage. It needs no grant.
_Avoid_: local file

### Sharing

**Share**:
Sending copies of existing files out of the app through the share sheet.
_Avoid_: send, export

**Open with**:
Handing the original file to another app that can open it.
_Avoid_: open in, view

**Share copy**:
The library's own copy of a file being shared. Other apps read this, not the original.
_Avoid_: staged file, attachment

**Share cache**:
Where share copies live until they are swept.

**Preparation**:
Making every share copy before the share sheet shows.
_Avoid_: staging (Picker word)

**Handoff**:
The user chose an app to receive the file. It does not mean the file arrived.
_Avoid_: success, delivered, completed

**Dismissal**:
The system screen closed without a handoff.
_Avoid_: cancel (that is the caller's abort)

### Network

**Transfer**:
A request that moves one file's bytes between a local file and a URL: a download or an upload.
_Avoid_: task, network operation

**Download**:
A transfer from a URL into a local file.
_Avoid_: fetch, save

**Upload**:
A transfer of a local file's bytes to a URL.
_Avoid_: send, post

**Partial file**:
The bytes a download has received so far, kept on disk so it can resume.
_Avoid_: temp file, staging

**Resume data**:
The text an interrupted resumable download hands back to continue from its partial file.
_Avoid_: pause token, checkpoint

**Background download**:
A download the system carries on after the app is suspended or killed. Its outcome waits until the app attaches.
_Avoid_: background task, offline download

**Background upload**:
An upload the system carries on after the app is suspended or killed. It sends a snapshot, and its outcome waits until the app attaches.
_Avoid_: background task, queued upload

**Snapshot**:
The library's own copy of a background upload's request body, made when the upload starts. The source can change or go away afterwards.
_Avoid_: staging file, temp file, body file

**Attach**:
A request that joins a background download or a background upload started earlier and settles with its outcome.
_Avoid_: resume (that continues a partial file), reattach, collect
