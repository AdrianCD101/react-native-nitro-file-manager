import React from "react";
import { Pressable, Text } from "react-native";

import { theme } from "../theme";

type Props = {
  title: string;
  testID?: string;
  disabled?: boolean;
  onPress: () => void;
};

export function ActionButton({
  title,
  testID,
  disabled = false,
  onPress,
}: Props): React.JSX.Element {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        theme.button,
        disabled && theme.buttonDisabled,
        pressed && theme.buttonPressed,
      ]}
    >
      <Text style={theme.buttonText}>{title}</Text>
    </Pressable>
  );
}
