import { formatMileage, sanitizeMileageInput } from "../utils/mileage";
import { FormattedInput, type FormattedInputProps } from "./FormattedInput";

type MileageInputProps = Omit<
  FormattedInputProps,
  "label" | "sanitize" | "format"
>;

/** Numbers-only mileage: "48210" while editing, "48,210" after. */
export function MileageInput(props: MileageInputProps) {
  return (
    <FormattedInput
      label="Mileage"
      placeholder="e.g. 48,210"
      keyboardType="number-pad"
      accessibilityLabel="Vehicle mileage"
      {...props}
      sanitize={sanitizeMileageInput}
      format={formatMileage}
    />
  );
}
