import { useRef, useState, type ReactNode } from "react";
import { View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";

import { FloatUnder } from "./FloatingLayer";
import { LabeledInput } from "./LabeledInput";
import { SuggestionList, suggestionsFor, type Suggestion } from "./SuggestionList";

interface AutocompleteInputProps<T extends Suggestion> {
  /** Off where a heading already names the field. */
  label?: string;
  /** What a screen reader calls the field ("Vehicle make"). */
  accessibilityLabel: string;
  placeholder: string;
  value: string;
  isLargeLayout: boolean;
  search(query: string): T[];
  /**
   * How much must be typed before suggestions show (default 2). 0 for a
   * short list: all of it shows as soon as the empty field is tapped.
   */
  minQueryLength?: number;
  onChange(value: string): void;
  onSelect?(item: T): void;
  secondaryText?(item: T): string | undefined;
  /** The field and its suggestions together (a half-width column holds both). */
  className?: string;
  containerStyle?: StyleProp<ViewStyle>;
  rightElement?: ReactNode;
  error?: string | null;
  onBlur?(): void;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  returnKeyType?: TextInputProps["returnKeyType"];
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
}

/**
 * A text field that suggests values as the tech types (2+ characters, or
 * `minQueryLength`), in a list that floats over what's below and scrolls;
 * tapping one fills the field. Anything else can still be typed. Its list
 * closes when the field loses focus.
 */
export function AutocompleteInput<T extends Suggestion>({
  label,
  accessibilityLabel,
  placeholder,
  value,
  isLargeLayout,
  search,
  minQueryLength = 2,
  onChange,
  onSelect,
  secondaryText,
  className,
  containerStyle,
  rightElement,
  error,
  onBlur,
  autoCapitalize = "words",
  returnKeyType,
  onSubmitEditing,
}: AutocompleteInputProps<T>) {
  const [suggestions, setSuggestions] = useState<T[]>([]);
  // The field (and its error), which the list floats under.
  const containerRef = useRef<View>(null);

  const refreshSuggestions = (query: string) => {
    setSuggestions(
      query.trim().length < minQueryLength ? [] : suggestionsFor(search, query),
    );
  };

  const handleChange = (nextValue: string) => {
    onChange(nextValue);
    refreshSuggestions(nextValue);
  };

  const handleSelect = (item: T) => {
    onChange(item.name);
    onSelect?.(item);
    setSuggestions([]);
  };

  // Tapping a suggestion doesn't blur the field first: the screens' scroll
  // views keep taps on their children (keyboardShouldPersistTaps="handled").
  const handleBlur = () => {
    setSuggestions([]);
    onBlur?.();
  };

  return (
    <View ref={containerRef} className={className} style={containerStyle}>
      <LabeledInput
        label={label}
        isLargeLayout={isLargeLayout}
        value={value}
        onChangeText={handleChange}
        onFocus={() => refreshSuggestions(value)}
        onBlur={handleBlur}
        placeholder={placeholder}
        autoCorrect={false}
        autoCapitalize={autoCapitalize}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        error={error}
        rightElement={rightElement}
        accessibilityLabel={accessibilityLabel}
      />
      {suggestions.length > 0 ? (
        <FloatUnder anchorRef={containerRef}>
          <SuggestionList
            label={label ?? accessibilityLabel}
            items={suggestions}
            isLargeLayout={isLargeLayout}
            tone="light"
            onSelect={handleSelect}
            secondaryText={secondaryText}
          />
        </FloatUnder>
      ) : null}
    </View>
  );
}
