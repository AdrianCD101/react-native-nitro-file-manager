#pragma once

namespace margelo::nitro::nitrofilemanager {

/**
 * Registers the test-hook objects with Nitro, as Nitrogen's registerAllNatives() does for
 * autolinked objects. Compiled only when the example app sets NitroFileManager_testHooks
 * (ADR-0037). Call it after registerAllNatives(), which registers the hooks' JNI natives.
 */
void registerTestHooks();

} // namespace margelo::nitro::nitrofilemanager
