// Xcode 26 (Swift 6.3) cannot compile part of the Swift that Nitrogen generates for this module,
// so name the requirement instead of failing on generated code.
#if !compiler(>=6.4)
#error("react-native-nitro-file-manager needs Xcode 27 or later (Swift 6.4).")
#endif
