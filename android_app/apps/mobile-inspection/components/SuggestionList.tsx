import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

export interface Suggestion {
  id: number;
  name: string;
}

/**
 * The most suggestions a list holds. It shows about four and scrolls to the
 * rest; past this many, typing more narrows them faster than scrolling.
 */
export const MAX_SUGGESTIONS = 50;

/**
 * What a field suggests for `query`: up to MAX_SUGGESTIONS of what `search`
 * finds, or none if they'd only repeat what's typed, exactly (tapping a
 * field that already says "Toyota" doesn't offer "Toyota"; "altimax rt45"
 * still offers ALTIMAX RT45, spelled as the scan spells it).
 */
export function suggestionsFor<T extends Suggestion>(
  search: (query: string) => T[],
  query: string,
): T[] {
  const typed = query.trim();
  const found = search(typed).slice(0, MAX_SUGGESTIONS);
  return found.every((item) => item.name === typed) ? [] : found;
}

interface SuggestionListProps<T extends Suggestion> {
  /** The field's label: the list is read as "<label> suggestions". */
  label: string;
  items: T[];
  isLargeLayout: boolean;
  /** "light" on the app's screens, "dark" on the camera's review screen. */
  tone: "light" | "dark";
  onSelect(item: T): void;
  /** A grey line under the name (a model's brand). */
  secondaryText?(item: T): string | undefined;
}

const TONE_CLASSES = {
  light: {
    list: "border-brand-border bg-brand-card",
    row: "active:bg-brand-bg",
    divider: "border-brand-border",
    name: "text-brand-text",
    detail: "text-brand-text-secondary",
  },
  dark: {
    list: "border-brand-border-dark bg-brand-dark-secondary",
    row: "active:bg-brand-dark-tertiary",
    divider: "border-brand-border-dark",
    name: "text-white",
    detail: "text-brand-light-secondary",
  },
} as const;

/**
 * The suggestions for a text field; tapping one uses it. About four rows
 * show (the next one cut off, to show there's more) and the rest scroll.
 * Fields float it over what's below them (FloatUnder), so it has a shadow.
 */
export function SuggestionList<T extends Suggestion>({
  label,
  items,
  isLargeLayout,
  tone,
  onSelect,
  secondaryText,
}: SuggestionListProps<T>) {
  const classes = TONE_CLASSES[tone];
  return (
    <View
      className="mt-1 rounded-xl"
      style={styles.floating}
      accessibilityLabel={`${label} suggestions`}
      // A touch that starts on the list and isn't a row's (its border, the
      // scroll bar, the space past the last row when it bounces) stays the
      // list's. Otherwise the screen takes it as a tap outside the field and
      // closes the keyboard, even while the list scrolls.
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
    >
      {/* The rows are clipped to the rounded corners here, so the shadow
          (outside the list) isn't. */}
      <View
        className={`overflow-hidden rounded-xl border ${classes.list} ${
          isLargeLayout ? "max-h-72" : "max-h-56"
        }`}
      >
        <ScrollView
          // Never closes the keyboard: the list only shows while its field
          // is being typed in, and the first tap on a row picks it.
          keyboardShouldPersistTaps="always"
          // Android: scroll the list, not the screen around it.
          nestedScrollEnabled
          persistentScrollbar
          indicatorStyle={tone === "dark" ? "white" : "black"}
        >
          {items.map((item, index) => {
            const detail = secondaryText?.(item);
            return (
              <Pressable
                key={item.id}
                className={`${isLargeLayout ? "px-5 py-4" : "px-4 py-3"} ${classes.row} ${
                  index < items.length - 1 ? `border-b ${classes.divider}` : ""
                }`}
                onPress={() => onSelect(item)}
                accessibilityRole="button"
                accessibilityLabel={`Use ${item.name}${detail ? `, ${detail}` : ""}`}
              >
                <Text className={`${isLargeLayout ? "text-lg" : "text-base"} ${classes.name}`}>
                  {item.name}
                </Text>
                {detail ? (
                  <Text className={`mt-0.5 text-xs ${classes.detail}`}>{detail}</Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Lifts the list off what it covers.
  floating: { boxShadow: "0 6px 16px rgba(15, 23, 42, 0.22)" },
});
