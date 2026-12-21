import { useState, type ComponentProps } from "react";

import { LabeledInput } from "./LabeledInput";

export type FormattedInputProps = Omit<
  ComponentProps<typeof LabeledInput>,
  "value" | "onChangeText"
> & {
  /** The raw value being edited, e.g. "48210". */
  value: string;
  onChangeText(value: string): void;
  /** Cleans each keystroke, e.g. keep digits only. */
  sanitize(text: string): string;
  /** Display form once editing is done, e.g. "48,210 mi". */
  format(value: string): string;
};

/**
 * A LabeledInput that shows the raw value while editing and a formatted value
 * (units, separators) once the user leaves it. Only the raw value is saved.
 */
export function FormattedInput({
  value,
  onChangeText,
  sanitize,
  format,
  onFocus,
  onBlur,
  ...props
}: FormattedInputProps) {
  const [isEditing, setIsEditing] = useState(false);

  return (
    <LabeledInput
      {...props}
      value={isEditing ? value : format(value)}
      onChangeText={(text) => onChangeText(sanitize(text))}
      onFocus={(event) => {
        setIsEditing(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setIsEditing(false);
        onBlur?.(event);
      }}
    />
  );
}
