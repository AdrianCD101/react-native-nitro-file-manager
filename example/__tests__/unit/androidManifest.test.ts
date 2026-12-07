import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@jest/globals";

/**
 * What the library's Android manifest merges into every app (ADR-0032). A user-initiated data
 * transfer job needs no foreground service, so nothing here makes an app file a Play Console
 * declaration or show a prompt.
 */
const manifest = readFileSync(
  join(__dirname, "../../../android/src/main/AndroidManifest.xml"),
  "utf8",
);

/** The FileProvider paths behind `File.contentUri()` and `Sharing.openWith()` (ADR-0039). */
const providerPaths = readFileSync(
  join(__dirname, "../../../android/src/main/res/xml/nitro_file_manager_provider_paths.xml"),
  "utf8",
);

/** The opening tag of the service with this name, attributes included. */
function serviceTag(name: string): string {
  return (
    [...manifest.matchAll(/<service\s[^>]*>/g)].find((match) =>
      match[0].includes(`android:name="${name}"`),
    )?.[0] ?? ""
  );
}

function permissions(): Array<string> {
  return [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
}

/** Every element inside `<paths>`, comments left out, with its `name` and `path`. */
function providerRoots(): Array<{ tag: string; name?: string; path?: string }> {
  const body = /<paths[^>]*>([\s\S]*)<\/paths>/.exec(
    providerPaths.replaceAll(/<!--[\s\S]*?-->/g, ""),
  );

  return [...(body?.[1] ?? "").matchAll(/<([\w-]+)([^>]*)\/?>/g)].map((match) => ({
    tag: match[1] ?? "",
    name: /\bname="([^"]*)"/.exec(match[2] ?? "")?.[1],
    path: /\bpath="([^"]*)"/.exec(match[2] ?? "")?.[1],
  }));
}

describe("The library's Android manifest", () => {
  it("merges the job permission and the network-state permission a job with a network constraint needs", () => {
    expect(permissions()).toEqual([
      "android.permission.INTERNET",
      "android.permission.RUN_USER_INITIATED_JOBS",
      "android.permission.ACCESS_NETWORK_STATE",
    ]);
  });

  it("declares the job service unexported and bound by the system only", () => {
    const service = serviceTag("com.margelo.nitro.nitrofilemanager.BackgroundDownloadJobService");
    expect(service).toContain('android:permission="android.permission.BIND_JOB_SERVICE"');
    expect(service).toContain('android:exported="false"');
  });

  it("declares only the job service and the photo picker backport request as services", () => {
    expect(
      [...manifest.matchAll(/<service\s+android:name="([^"]+)"/g)].map((match) => match[1]),
    ).toEqual([
      "com.margelo.nitro.nitrofilemanager.BackgroundDownloadJobService",
      "com.google.android.gms.metadata.ModuleDependencies",
    ]);
  });

  it("asks Google Play to install the photo picker backport with a disabled, unexported entry (ADR-0043)", () => {
    const service = serviceTag("com.google.android.gms.metadata.ModuleDependencies");
    expect(service).toContain('android:enabled="false"');
    expect(service).toContain('android:exported="false"');
    expect(service).toContain('tools:ignore="MissingClass"');
    expect(manifest).toContain('xmlns:tools="http://schemas.android.com/tools"');

    const body =
      /<service\s+android:name="com\.google\.android\.gms\.metadata\.ModuleDependencies"[\s\S]*?<\/service>/.exec(
        manifest,
      )?.[0] ?? "";

    expect(body).toContain(
      '<action android:name="com.google.android.gms.metadata.MODULE_DEPENDENCIES" />',
    );
    expect(body).toMatch(
      /<meta-data\s+android:name="photopicker_activity:0:required"\s+android:value="" \/>/,
    );
  });

  it("serves File.contentUri() and Sharing.openWith() from the app's own storage only", () => {
    // FileProvider skips a tag it does not know, so a misspelt root would fail only at runtime.
    expect(providerRoots()).toEqual([
      { tag: "files-path", name: "files", path: "." },
      { tag: "cache-path", name: "cache", path: "." },
      { tag: "external-files-path", name: "external_files", path: "." },
      { tag: "external-cache-path", name: "external_cache", path: "." },
    ]);
  });

  it("merges no foreground service, boot or notification permission, and no WorkManager", () => {
    for (const absent of [
      "FOREGROUND_SERVICE",
      "foregroundServiceType",
      "RECEIVE_BOOT_COMPLETED",
      "POST_NOTIFICATIONS",
      "androidx.work",
    ]) {
      expect(manifest).not.toContain(absent);
    }
  });
});
