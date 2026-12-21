import { View } from "react-native";

import { FIELD_ROW_STYLE, HALF_FIELD_STYLE } from "../../constants/layout";
import type {
  InstalledTireDetails,
  InstalledTires,
} from "../../utils/installedTires";
import {
  searchTireBrands,
  searchTireModels,
  searchTireSizes,
  type TireBrandSuggestion,
  type TireModelSuggestion,
  type TireSizeSuggestion,
} from "../../utils/tireCatalog";
import { ScanButton } from "../ScanButton";
import type { Suggestion } from "../SuggestionList";
import {
  InstalledTireInput,
  type InstalledTireSuggestions,
} from "./InstalledTireInput";
import { InstalledTiresLink } from "./InstalledTiresLink";

/**
 * The new tires' make, model, DOT year and size, laid out like Tire
 * Information (two per row, the scan button beside Tire Model). New tires are
 * often the same as the old ones, so all four can be copied over.
 */
export function InstalledTireFields({
  installedTires,
  currentTire,
  onSave,
  onScan,
  isLargeLayout,
}: {
  installedTires: InstalledTires;
  currentTire: InstalledTireDetails;
  onSave(changes: Partial<InstalledTireDetails>): void;
  onScan(): void;
  isLargeLayout: boolean;
}) {
  // Only what was entered for the current tires; the rest keeps its value.
  const currentValues: Partial<InstalledTireDetails> = Object.fromEntries(
    Object.entries(currentTire).filter(([, value]) =>
      typeof value === "string" ? value.trim() !== "" : value != null,
    ),
  );
  const hasCurrentTire = Object.keys(currentValues).length > 0;
  // The make, model and size suggest values from the lists the tire scan
  // matches against. A model names its brand: with no make entered, it
  // fills that in.
  const brandSuggestions: InstalledTireSuggestions<TireBrandSuggestion> = {
    search: searchTireBrands,
  };
  const modelSuggestions: InstalledTireSuggestions<TireModelSuggestion> = {
    search: (query) => searchTireModels(query, installedTires.make),
    onSelect: (item) => {
      if (!installedTires.make?.trim()) onSave({ make: item.brand });
    },
    secondaryText: (item) => item.brand,
  };
  const sizeSuggestions: InstalledTireSuggestions<TireSizeSuggestion> = {
    search: searchTireSizes,
  };
  const input = <T extends Suggestion>(
    field: keyof InstalledTireDetails,
    suggestions?: InstalledTireSuggestions<T>,
  ) => (
    <InstalledTireInput
      field={field}
      suggestions={suggestions}
      value={installedTires[field]}
      onSave={onSave}
      containerStyle={HALF_FIELD_STYLE}
      isLargeLayout={isLargeLayout}
      rightElement={
        field === "model" ? (
          <ScanButton
            isLargeLayout={isLargeLayout}
            accessibilityLabel="Installed tire scan"
            testID="scan-installed-tire-button"
            onPress={onScan}
          />
        ) : undefined
      }
    />
  );

  return (
    <>
      <View className="flex-row flex-wrap" style={FIELD_ROW_STYLE}>
        {input("make", brandSuggestions)}
        {input("model", modelSuggestions)}
        {input("dotYear")}
        {input("size", sizeSuggestions)}
      </View>
      {hasCurrentTire ? (
        <InstalledTiresLink
          label="Same as current tires"
          accessibilityLabel="Copy make, model, DOT year and size from the current tires"
          onPress={() => onSave(currentValues)}
          isLargeLayout={isLargeLayout}
        />
      ) : null}
    </>
  );
}
