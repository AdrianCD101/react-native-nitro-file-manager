import React from "react";
import { Text, View } from "react-native";

import { theme } from "../theme";
import type { LogEntry } from "./usePickerRunner";

/** A card of pre-formatted `tag field: value` lines; `testID` scopes the card, `lineTestID` each row. */
export function LineCard({
  testID,
  lines,
  lineTestID,
}: {
  testID: string;
  lines: Array<string>;
  lineTestID?: (index: number) => string;
}): React.JSX.Element | null {
  if (lines.length === 0) {
    return null;
  }

  return (
    <View testID={testID} style={theme.directoryList}>
      <View style={theme.directory}>
        {lines.map((line, index) => (
          <Text key={line} testID={lineTestID?.(index)} selectable style={theme.path}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** A record rendered as `<tag> <field>: <value>` rows with `<prefix>-<field>` test IDs. */
export function RecordCard({
  prefix,
  tag,
  title,
  rows,
}: {
  prefix: string;
  tag: string;
  title: string;
  rows: Array<[string, string]>;
}): React.JSX.Element {
  return (
    <View testID={prefix} style={theme.directory}>
      <Text style={theme.directoryTitle}>{title}</Text>
      {rows.map(([field, value]) => (
        <Text
          key={field}
          testID={`${prefix}-${field.replaceAll(" ", "-")}`}
          selectable
          style={theme.path}
        >
          {tag} {field}: {value}
        </Text>
      ))}
    </View>
  );
}

export function RunLog({ log }: { log: Array<LogEntry> }): React.JSX.Element | null {
  if (log.length === 0) {
    return null;
  }

  return (
    <View style={[theme.directoryList, { marginTop: 16 }]}>
      {log.map((entry, index) => (
        <View key={entry.key} style={[theme.directory, index > 0 && theme.divider]}>
          <Text style={theme.directoryTitle}>{entry.title}</Text>
          {entry.lines.map((line, lineIndex) => (
            <Text key={lineIndex} selectable style={[theme.path, entry.error && theme.error]}>
              {line}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}
