import { useState, type ReactNode } from "react";
import type { StyleProp, TextInputProps, ViewStyle } from "react-native";

import type { InstalledTireDetails } from "../../utils/installedTires";
import { formatTireSize } from "../../utils/tireSize";
import { parseVehicleYear, sanitizeYearInput } from "../../utils/vehicleYear";
import { AutocompleteInput } from "../AutocompleteInput";
import { LabeledInput } from "../LabeledInput";
import type { Suggestion } from "../SuggestionList";

export type InstalledTireField = keyof InstalledTireDetails;

type ParsedField = { value: string | number | null } | { error: string };

interface FieldRules {
  label: string;
  /** What a screen reader says, so it can't be mistaken for the current tire's field. */
  accessibilityLabel: string;
  inputProps: Partial<TextInputProps>;
  sanitize?(text: string): string;
  parse(text: string): ParsedField;
}

const text = (raw: string): ParsedField => ({ value: raw.trim() || null });

// Same rules as the current tires' fields on the inspection screen.
const FIELD_RULES: Record<InstalledTireField, FieldRules> = {
  make: {
    label: "Tire Make",
    accessibilityLabel: "Installed tire make",
    inputProps: { placeholder: "Type...", autoCapitalize: "words" },
    parse: text,
  },
  model: {
    label: "Tire Model",
    accessibilityLabel: "Installed tire model",
    inputProps: { placeholder: "Type...", autoCapitalize: "words" },
    parse: text,
  },
  dotYear: {
    label: "DOT Year",
    accessibilityLabel: "Installed tire DOT year",
    inputProps: { placeholder: "e.g. 2026", keyboardType: "number-pad", maxLength: 4 },
    sanitize: sanitizeYearInput,
    parse: (raw) => {
      if (!raw.trim()) return { value: null };
      const year = parseVehicleYear(raw);
      return year !== null ? { value: year } : { error: "Year must be 4 digits." };
    },
  },
  size: {
    label: "Size",
    accessibilityLabel: "Installed tire size",
    inputProps: {
      placeholder: "e.g. 225/45R17",
      autoCapitalize: "characters",
      autoCorrect: false,
    },
    sanitize: formatTireSize,
    parse: (raw) => ({ value: raw.trim().toUpperCase() || null }),
  },
};

function toDraft(value: string | number | null): string {
  return value == null ? "" : String(value);
}

/** Values to suggest as the tech types (make, model and size: the tire catalog). */
export interface InstalledTireSuggestions<T extends Suggestion> {
  search(query: string): T[];
  /** After one is picked; its name is already saved. */
  onSelect?(item: T): void;
  secondaryText?(item: T): string | undefined;
}

/**
 * One installed-tire detail as a text field. It saves as soon as what is
 * typed is valid and shows a problem only on blur, like the current tire's
 * fields. A value changed from outside (scan, copy, remove) replaces
 * the draft unless the draft already says the same thing.
 */
export function InstalledTireInput<T extends Suggestion>({
  field,
  value,
  onSave,
  showLabel = true,
  rightElement,
  containerStyle,
  isLargeLayout,
  suggestions,
}: {
  field: InstalledTireField;
  value: string | number | null;
  onSave(changes: Partial<InstalledTireDetails>): void;
  /** Off where a row or column heading already names the field. */
  showLabel?: boolean;
  rightElement?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  isLargeLayout: boolean;
  suggestions?: InstalledTireSuggestions<T>;
}) {
  const rules = FIELD_RULES[field];
  const [draft, setDraft] = useState(() => toDraft(value));
  const [error, setError] = useState<string | null>(null);
  const [shownValue, setShownValue] = useState(value);

  if (value !== shownValue) {
    setShownValue(value);
    const parsed = rules.parse(draft);
    if (!("value" in parsed) || parsed.value !== value) {
      setDraft(toDraft(value));
      setError(null);
    }
  }

  const handleChange = (raw: string) => {
    const next = rules.sanitize ? rules.sanitize(raw) : raw;
    setDraft(next);
    setError(null);
    const parsed = rules.parse(next);
    if ("value" in parsed && parsed.value !== value) {
      onSave({ [field]: parsed.value });
    }
  };

  const handleBlur = () => {
    const parsed = rules.parse(draft);
    setError("error" in parsed ? parsed.error : null);
  };

  if (suggestions) {
    return (
      <AutocompleteInput
        containerStyle={containerStyle}
        label={showLabel ? rules.label : undefined}
        accessibilityLabel={rules.accessibilityLabel}
        placeholder={rules.inputProps.placeholder ?? ""}
        autoCapitalize={rules.inputProps.autoCapitalize}
        value={draft}
        onChange={handleChange}
        onBlur={handleBlur}
        error={error}
        rightElement={rightElement}
        isLargeLayout={isLargeLayout}
        returnKeyType="done"
        search={suggestions.search}
        onSelect={suggestions.onSelect}
        secondaryText={suggestions.secondaryText}
      />
    );
  }

  return (
    <LabeledInput
      containerStyle={containerStyle}
      label={showLabel ? rules.label : undefined}
      {...rules.inputProps}
      accessibilityLabel={rules.accessibilityLabel}
      value={draft}
      onChangeText={handleChange}
      onBlur={handleBlur}
      error={error}
      rightElement={rightElement}
      isLargeLayout={isLargeLayout}
      returnKeyType="done"
    />
  );
}
