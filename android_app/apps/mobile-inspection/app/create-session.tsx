import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import ngeohash from "ngeohash";

import { AutocompleteInput } from "../components/AutocompleteInput";
import { KeyboardAwareScrollView } from "../components/KeyboardAwareScrollView";
import { LabeledInput } from "../components/LabeledInput";
import { MileageInput } from "../components/MileageInput";
import { ScanButton } from "../components/ScanButton";
import { ScanModal, type ScanMode } from "../components/ScanModal";
import { getLayoutSize } from "../constants/layout";
import { searchVehicleLocations } from "../constants/vehicleLocations";
import { searchWheelLockKeyLocations } from "../constants/wheelLockKeyLocations";
import {
  createSession,
  searchVehicleMakes,
  searchVehicleModels,
} from "../db/queries";
import type { VehicleModel } from "../db/schema";
import {
  decodeVin,
  type PlateScanResult,
  type VinDetails,
  type VinScanResult,
} from "../services/vehicleScan";
import {
  isValidLicensePlate,
  normalizeLicensePlate,
} from "../utils/licensePlate";
import { parseMileage } from "../utils/mileage";
import { parseVehicleYear, sanitizeYearInput } from "../utils/vehicleYear";
import { hasValidVinCheckDigit, isValidVin, normalizeVin } from "../utils/vin";

export default function CreateSessionScreen() {
  const router = useRouter();
  const { height: windowHeight } = useWindowDimensions();
  const isLargeLayout = getLayoutSize(windowHeight) === "large";
  const locationRef = useRef<{
    latitude: number;
    longitude: number;
    geoHash: string;
  } | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [licensePlate, setLicensePlate] = useState("");
  const [vin, setVin] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [mileage, setMileage] = useState("");
  const [wheelLockKeyLocation, setWheelLockKeyLocation] = useState("");
  const [vehicleLocation, setVehicleLocation] = useState("");
  const [scanMode, setScanMode] = useState<ScanMode | null>(null);
  const [hasTyped, setHasTyped] = useState(false);
  const [isDecodingVin, setIsDecodingVin] = useState(false);
  // The last VIN looked up (or scanned), so the same VIN isn't decoded twice.
  const decodedVinRef = useRef<string | null>(null);

  useEffect(() => {
    let isActive = true;

    const captureLocation = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted" || !isActive) return;
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!isActive) return;
        locationRef.current = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          geoHash: ngeohash.encode(
            position.coords.latitude,
            position.coords.longitude,
            6,
          ),
        };
      } catch (error) {
        console.warn("[location] Session location unavailable:", error);
      }
    };

    void captureLocation();

    return () => {
      isActive = false;
    };
  }, []);

  // VIN details overwrite the form; details the decode missed keep their value
  function applyVinDetails(details: VinDetails) {
    if (details.make) setMake(details.make);
    if (details.model) setModel(details.model);
    if (details.year !== null) setYear(String(details.year));
  }

  // A VIN typed in by hand gets the same vPIC make/model/year lookup a scan
  // does. Only a complete, well-formed VIN is sent; scanned VINs were already
  // decoded by the scan.
  useEffect(() => {
    if (!isValidVin(vin)) return undefined;
    const normalized = normalizeVin(vin);
    if (decodedVinRef.current === normalized) return undefined;

    decodedVinRef.current = normalized;
    let isActive = true;
    setIsDecodingVin(true);
    decodeVin(normalized)
      .then((details) => {
        if (isActive) applyVinDetails(details);
      })
      .catch((error: unknown) => {
        // decodeVin never rejects; log without the VIN (PII) just in case.
        console.warn(
          "[vin-decode] Manual VIN lookup failed:",
          error instanceof Error ? error.name : "Unknown error",
        );
      })
      .finally(() => {
        if (isActive) setIsDecodingVin(false);
      });

    return () => {
      isActive = false;
      setIsDecodingVin(false);
      // Edited mid-lookup: let this VIN be looked up again if re-entered.
      if (decodedVinRef.current === normalized) decodedVinRef.current = null;
    };
  }, [vin]);

  const hasValidIdentifier = identifier.trim().length >= 2;
  const hasValidPlate = isValidLicensePlate(licensePlate);
  const hasVinInput = vin.trim().length > 0;
  const hasValidVin = isValidVin(vin);
  const hasRequiredIdentity =
    hasValidIdentifier || hasValidPlate || hasValidVin;
  const isVinValidOrEmpty = !hasVinInput || hasValidVin;
  const yearNumber = parseVehicleYear(year);
  const isYearValidOrEmpty = year.length === 0 || yearNumber !== null;
  const mileageNumber = parseMileage(mileage);
  const isFormValid =
    hasRequiredIdentity &&
    isVinValidOrEmpty &&
    isYearValidOrEmpty;
  const rowClassName = isLargeLayout ? "mb-4" : "mb-3";

  const markTyped = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setHasTyped(true);
  };

  const handleSelectModel = (item: VehicleModel) => {
    if (!make.trim()) setMake(item.make);
  };

  // Plate OCR fills the plate only; vehicle details never come from a plate.
  const handlePlateScan = (result: PlateScanResult) => {
    setLicensePlate(result.licensePlate);
    setHasTyped(true);
    setScanMode(null);
  };

  const handleVinScan = (result: VinScanResult) => {
    decodedVinRef.current = result.vin;
    setVin(result.vin);
    applyVinDetails(result);
    setHasTyped(true);
    setScanMode(null);
  };

  const handleCreate = () => {
    setHasTyped(true);
    if (!isFormValid) return;

    const now = Date.now();
    const session = createSession(
      {
        id: Crypto.randomUUID(),
        licensePlate: hasValidPlate ? normalizeLicensePlate(licensePlate) : null,
        identifier: hasValidIdentifier ? identifier.trim() : null,
        vin: hasValidVin ? normalizeVin(vin) : null,
        make: make.trim() || null,
        model: model.trim() || null,
        year: yearNumber,
        mileage: mileageNumber,
        wheelLockKeyLocation: wheelLockKeyLocation.trim() || null,
        vehicleLocation: vehicleLocation.trim() || null,
        createdAt: now,
        updatedAt: now,
      },
      locationRef.current ?? undefined,
    );

    router.replace(`/session/${session.id}`);
  };

  return (
    <View className="flex-1 bg-brand-bg">
      <KeyboardAwareScrollView
        className="flex-1"
        contentContainerClassName={
          isLargeLayout ? "px-6 pt-6 pb-8" : "px-3 pt-5 pb-6"
        }
        keyboardShouldPersistTaps="handled"
      >
        <Text
          className={`${isLargeLayout ? "mb-4 text-lg" : "mb-3 text-base"} px-1 font-bold text-brand-text-secondary`}
        >
          Enter at least one vehicle identifier.
        </Text>

        <LabeledInput
          className={rowClassName}
          isLargeLayout={isLargeLayout}
          label="Identifier"
          value={identifier}
          onChangeText={markTyped(setIdentifier)}
          placeholder="Customer or internal ID"
          autoCorrect={false}
          returnKeyType="next"
          accessibilityLabel="Vehicle identifier"
        />

        <LabeledInput
          className={rowClassName}
          isLargeLayout={isLargeLayout}
          label="License"
          value={licensePlate}
          onChangeText={markTyped(setLicensePlate)}
          placeholder="License plate"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="next"
          accessibilityLabel="License plate"
          rightElement={
            <ScanButton
              isLargeLayout={isLargeLayout}
              accessibilityLabel="Scan license plate"
              testID="scan-plate-button"
              onPress={() => setScanMode("plate")}
            />
          }
        />

        <LabeledInput
          className={rowClassName}
          isLargeLayout={isLargeLayout}
          label="VIN"
          value={vin}
          onChangeText={markTyped(setVin)}
          placeholder="17 letters or numbers"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="next"
          accessibilityLabel="VIN"
          error={
            hasVinInput && !hasValidVin
              ? "VIN must be 17 letters or numbers (no I, O or Q)."
              : null
          }
          warning={
            hasValidVin && !hasValidVinCheckDigit(vin)
              ? "VIN check digit doesn't match. Double-check it before continuing."
              : null
          }
          rightElement={
            <ScanButton
              isLargeLayout={isLargeLayout}
              accessibilityLabel="Scan VIN"
              testID="scan-vin-button"
              onPress={() => setScanMode("vin")}
            />
          }
        />

        {isDecodingVin ? (
          <Text
            className="-mt-1 mb-3 px-1 text-sm font-semibold text-brand-text-secondary"
            testID="vin-decode-status"
          >
            Looking up vehicle details…
          </Text>
        ) : null}

        {hasTyped && !hasRequiredIdentity && !hasVinInput ? (
          <Text className="-mt-1 mb-3 text-sm font-semibold text-red-600">
            Enter an identifier, license plate, or VIN.
          </Text>
        ) : null}

        <AutocompleteInput
          className={rowClassName}
          label="Make"
          accessibilityLabel="Vehicle make"
          placeholder="Enter vehicle make"
          value={make}
          isLargeLayout={isLargeLayout}
          search={searchVehicleMakes}
          onChange={setMake}
        />

        <AutocompleteInput
          className={rowClassName}
          label="Model"
          accessibilityLabel="Vehicle model"
          placeholder="Enter vehicle model"
          value={model}
          isLargeLayout={isLargeLayout}
          search={(query) => searchVehicleModels(query, make)}
          onChange={setModel}
          onSelect={handleSelectModel}
          secondaryText={(item) => item.make}
        />

        <View className={`${rowClassName} flex-row gap-3`}>
          <LabeledInput
            className="flex-1"
            isLargeLayout={isLargeLayout}
            label="Year"
            value={year}
            onChangeText={(text) => setYear(sanitizeYearInput(text))}
            placeholder="YYYY"
            keyboardType="number-pad"
            maxLength={4}
            returnKeyType="next"
            accessibilityLabel="Vehicle year"
            error={isYearValidOrEmpty ? null : "Year must be 4 digits."}
          />
          <MileageInput
            className="flex-1"
            isLargeLayout={isLargeLayout}
            value={mileage}
            onChangeText={setMileage}
            returnKeyType="next"
          />
        </View>

        {/* The two locations suggest the usual places as soon as they're
            tapped; any text goes. */}
        <AutocompleteInput
          className={rowClassName}
          label="Wheel lock key location"
          accessibilityLabel="Wheel lock key location"
          placeholder="e.g. Trunk"
          value={wheelLockKeyLocation}
          isLargeLayout={isLargeLayout}
          search={searchWheelLockKeyLocations}
          minQueryLength={0}
          onChange={setWheelLockKeyLocation}
          autoCapitalize="sentences"
          returnKeyType="next"
        />

        <AutocompleteInput
          className={rowClassName}
          label="Vehicle location"
          accessibilityLabel="Vehicle location"
          placeholder="e.g. Spot 4"
          value={vehicleLocation}
          isLargeLayout={isLargeLayout}
          search={searchVehicleLocations}
          minQueryLength={0}
          onChange={setVehicleLocation}
          autoCapitalize="sentences"
          returnKeyType="done"
          onSubmitEditing={handleCreate}
        />

        <Pressable
          className={`mt-2 items-center rounded-xl shadow-sm ${
            isLargeLayout ? "py-4" : "py-3.5"
          } ${isFormValid ? "bg-brand-primary" : "bg-slate-400"}`}
          onPress={handleCreate}
          disabled={!isFormValid}
          accessibilityRole="button"
          accessibilityLabel="Start inspection"
        >
          <Text
            className={`${isLargeLayout ? "text-xl" : "text-lg"} font-bold text-white`}
          >
            Start Inspection
          </Text>
        </Pressable>
      </KeyboardAwareScrollView>

      <ScanModal
        mode="plate"
        visible={scanMode === "plate"}
        onClose={() => setScanMode(null)}
        onResult={handlePlateScan}
      />
      <ScanModal
        mode="vin"
        visible={scanMode === "vin"}
        onClose={() => setScanMode(null)}
        onResult={handleVinScan}
      />
    </View>
  );
}
