import React from "react";

import { Stack } from "../navigation/stack";
import { ListingScreen } from "./ListingScreen";
import { PublishScreen } from "./PublishScreen";

export function fileSystemScreens() {
  return (
    <>
      <Stack.Screen name="Listing" component={ListingScreen} />
      <Stack.Screen name="Publish" component={PublishScreen} />
    </>
  );
}
