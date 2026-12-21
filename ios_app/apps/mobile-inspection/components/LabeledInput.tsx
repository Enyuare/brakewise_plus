import { forwardRef, useContext, type ReactNode } from "react";
import {
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

import { KeyboardAwareContext } from "./KeyboardAwareScrollView";

interface FieldCardProps {
  /** Shown inside the card above the value; omit for a placeholder-only field. */
  label?: string;
  /** Red border + message under the field. */
  error?: string | null;
  /** Amber message under the field (non-blocking). */
  warning?: string | null;
  /** Rendered beside the field card, e.g. a scan button. */
  rightElement?: ReactNode;
  isLargeLayout?: boolean;
  className?: string;
  /** Style for the outer wrapper, e.g. flex sizing inside a wrapping row. */
  containerStyle?: StyleProp<ViewStyle>;
}

/**
 * The app's one input style: a white card with the label inside it, raised off
 * the light `brand-bg` surface by a border and a soft shadow. `children` is the
 * value: a TextInput (`LabeledInput`) or text (`PickerField`).
 */
export function FieldCard({
  label,
  error,
  warning,
  rightElement,
  isLargeLayout = false,
  className = "",
  containerStyle,
  children,
}: FieldCardProps & { children: ReactNode }) {
  return (
    <View className={className} style={containerStyle}>
      <View className="flex-row items-center">
        <View
          className={`flex-1 justify-center rounded-xl border bg-brand-card shadow-sm ${
            error ? "border-red-500" : "border-brand-border"
          } ${isLargeLayout ? "px-4 py-2" : "px-3 py-1.5"}`}
          style={{ minHeight: isLargeLayout ? 64 : 52 }}
        >
          {label ? (
            <Text
              className={`${isLargeLayout ? "text-sm" : "text-xs"} font-bold text-brand-text-tertiary`}
              numberOfLines={1}
            >
              {label}
            </Text>
          ) : null}
          {children}
        </View>
        {rightElement}
      </View>
      {error ? (
        <Text className="mt-1 text-xs font-semibold text-red-600">
          {error}
        </Text>
      ) : null}
      {!error && warning ? (
        <Text className="mt-1 text-xs font-semibold text-amber-600">
          {warning}
        </Text>
      ) : null}
    </View>
  );
}

type LabeledInputProps = FieldCardProps & TextInputProps;

/** A text field in the app's one input style (`FieldCard`). */
export const LabeledInput = forwardRef<TextInput, LabeledInputProps>(
  function LabeledInput(
    {
      label,
      error,
      warning,
      rightElement,
      isLargeLayout = false,
      className = "",
      containerStyle,
      ...inputProps
    },
    ref,
  ) {
    const scrollIntoView = useContext(KeyboardAwareContext);
    return (
      <FieldCard
        label={label}
        error={error}
        warning={warning}
        rightElement={rightElement}
        isLargeLayout={isLargeLayout}
        className={className}
        containerStyle={containerStyle}
      >
        {/* Font size only: text-base/text-lg also set a line height, which
            clips a single-line input's g, y and p. */}
        <TextInput
          ref={ref}
          className={`${isLargeLayout ? "text-[18px]" : "text-[16px]"} p-0 font-bold text-brand-text`}
          placeholderTextColor="#94A3B8"
          accessibilityLabel={label}
          {...inputProps}
          onFocus={(event) => {
            inputProps.onFocus?.(event);
            // Keyboard may already be open when moving between fields.
            scrollIntoView();
          }}
        />
      </FieldCard>
    );
  },
);
