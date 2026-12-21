import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import type { ReactNode } from "react";
import DeviceInfo from "react-native-device-info";
import { getLayoutSize } from "../constants/layout";
import { SectionTitle } from "../components/SectionTitle";

const SUPPORT_URL = "https://ati-inc.co/contact.html";
const COMPANY_URL = "https://ati-inc.co/";
const SUPPORT_PHONE = "617-275-2468";

// Read from the installed binary: EAS auto-increments the build number
// remotely, so app.json does not hold it, and OTA updates do not change it.
const APP_VERSION = `Version ${DeviceInfo.getVersion()} (${DeviceInfo.getBuildNumber()})`;

/** Readable line length on iPad and landscape. */
const MAX_CONTENT_WIDTH = 720;

function Card({ children }: { children: ReactNode }) {
  return (
    <View className="gap-2 rounded-xl border border-brand-border bg-brand-card p-4 shadow-sm">
      {children}
    </View>
  );
}

function Section({
  title,
  isLargeLayout,
  children,
}: {
  title: string;
  isLargeLayout: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <SectionTitle isLargeLayout={isLargeLayout}>{title}</SectionTitle>
      <Card>{children}</Card>
    </>
  );
}

function BodyText({ children }: { children: ReactNode }) {
  return (
    <Text className="text-base leading-6 text-brand-text-secondary">
      {children}
    </Text>
  );
}

function LinkButton({ label, url }: { label: string; url: string }) {
  const handlePress = () => {
    Linking.openURL(url).catch((error) => {
      console.error("[about] Failed to open URL:", error);
    });
  };

  return (
    <Pressable
      className="items-center rounded-xl bg-brand-primary px-5 py-3 shadow-sm active:opacity-80"
      onPress={handlePress}
      accessibilityRole="link"
      accessibilityLabel={label}
    >
      <Text className="text-base font-bold text-white">{label}</Text>
    </Pressable>
  );
}

export default function AboutPrivacyScreen() {
  const { height: windowHeight } = useWindowDimensions();
  const isLargeLayout = getLayoutSize(windowHeight) === "large";
  const headerSize = isLargeLayout
    ? { width: 390, height: 123 }
    : { width: 260, height: 82 };

  return (
    <ScrollView
      className="flex-1 bg-brand-bg"
      contentContainerClassName={isLargeLayout ? "px-6 pt-6 pb-12" : "px-3 pt-4 pb-8"}
    >
      <View
        className="w-full self-center"
        style={{ maxWidth: MAX_CONTENT_WIDTH }}
      >
        <Card>
          <View className="items-center">
            <Image
              source={require("../assets/images/brakewise-header.png")}
              style={headerSize}
              resizeMode="contain"
              accessibilityLabel="BrakeWise"
            />
            <Text className="mt-2 text-center text-sm text-brand-text-secondary">
              Brake inspection capture and scoring by Automated Tire, Inc.
            </Text>
            <Text className="mt-1 text-center text-sm text-brand-text-secondary">
              {APP_VERSION}
            </Text>
          </View>
        </Card>

        <Section title="Support" isLargeLayout={isLargeLayout}>
          <BodyText>
            For app support, inspection-data questions, privacy requests, or
            deletion requests, contact Automated Tire, Inc.
          </BodyText>
          <BodyText>Phone: {SUPPORT_PHONE}</BodyText>
          <View className="mt-1 flex-row flex-wrap gap-3">
            <LinkButton label="Open Support" url={SUPPORT_URL} />
            <LinkButton label="Company Site" url={COMPANY_URL} />
          </View>
        </Section>

        <Section title="Privacy Policy" isLargeLayout={isLargeLayout}>
          <BodyText>
            This in-app notice describes the data BrakeWise collects and sends
            during inspections. A hosted privacy-policy URL must be published by
            Automated Tire, Inc. before App Store submission.
          </BodyText>
        </Section>

        <Section title="Data Collected" isLargeLayout={isLargeLayout}>
          <BodyText>
            BrakeWise stores inspection photos, processed brake-analysis results,
            vehicle identifiers such as license plate, internal ID, or VIN, vehicle
            make, model, year, mileage, wheel lock key location, vehicle location
            notes (for example a parking spot), tire make, model, year, and size,
            inspection timestamps, failure reasons or notes, per-wheel
            measurement metadata, and inspection notes written by technicians
            with any photos attached to them.
          </BodyText>
          <BodyText>
            When location permission is granted, BrakeWise records the inspection
            site at session creation using device coordinates and a geohash.
          </BodyText>
          <BodyText>
            Inspections also include a persistent device ID so backend sync can
            distinguish inspection devices.
          </BodyText>
        </Section>

        <Section title="How Data Is Used" isLargeLayout={isLargeLayout}>
          <BodyText>
            Photos are sent over HTTPS to the BrakeWise backend for automated
            scoring. Inspection metadata is sent over HTTPS, including while an
            inspection is still being edited, for reporting, sync, support,
            quality review, and service analytics.
          </BodyText>
          <BodyText>
            When you scan a license plate, VIN, tire or tire DOT code, the photo
            is sent over HTTPS to Google Cloud Vision to read the text. The photo
            is deleted from this device after the scan and is not stored by
            BrakeWise. A license plate scan fills in only the plate number. Tire
            details are looked up in tables kept by BrakeWise; nothing from a tire
            scan is sent to NHTSA.
          </BodyText>
          <BodyText>
            When a VIN is scanned or typed in, only the VIN is sent over HTTPS to
            the U.S. National Highway Traffic Safety Administration (NHTSA) vPIC
            service to look up the vehicle make, model, and year. No other
            inspection or customer data is sent to NHTSA.
          </BodyText>
        </Section>

        <Section title="Retention And Deletion" isLargeLayout={isLargeLayout}>
          <BodyText>
            Inspection records and photos remain on this device until deleted in
            the app or removed during device maintenance. Backend inspection data is
            retained for service history, support, analytics, and product-quality
            review unless a deletion request is approved and processed.
          </BodyText>
          <BodyText>
            In-app deletion removes the inspection from this device. To request
            deletion from backend systems, contact support with enough inspection
            context to identify the record.
          </BodyText>
        </Section>

        <Section title="Consent Withdrawal" isLargeLayout={isLargeLayout}>
          <BodyText>
            Camera access is required to capture brake inspection photos. Location
            access is optional; if it is denied or later disabled in iOS Settings,
            BrakeWise continues inspections without recording the inspection site.
          </BodyText>
        </Section>

        <Section title="Not Collected" isLargeLayout={isLargeLayout}>
          <BodyText>
            BrakeWise does not collect payment data, contact lists, health data, or
            user account credentials in the current app.
          </BodyText>
        </Section>
      </View>
    </ScrollView>
  );
}
