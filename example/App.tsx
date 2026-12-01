import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import React from "react";
import { StatusBar } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { fileSystemScreens } from "./src/fileSystem/FileSystemScreens";
import { galleryScreens } from "./src/gallery/GalleryScreens";
import { HomeScreen } from "./src/navigation/HomeScreen";
import { linking } from "./src/navigation/linking";
import { Stack } from "./src/navigation/stack";
import { networkScreens } from "./src/network/NetworkScreens";
import { pickerScreens } from "./src/picker/PickerScreens";
import { sharingScreens } from "./src/sharing/SharingScreens";
import { colors } from "./src/theme";

const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.background,
    card: colors.background,
    text: colors.text,
    primary: colors.accent,
    border: colors.border,
  },
};

/** Navigation only. Home lists the modules; a module's own screens live under `src/<module>/`. */
function App(): React.JSX.Element {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <NavigationContainer linking={linking} theme={navigationTheme}>
        <Stack.Navigator
          initialRouteName="Home"
          screenOptions={{ headerTintColor: colors.accent, headerBackButtonDisplayMode: "minimal" }}
        >
          <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
          {fileSystemScreens()}
          {pickerScreens()}
          {sharingScreens()}
          {galleryScreens()}
          {networkScreens()}
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

export default App;
