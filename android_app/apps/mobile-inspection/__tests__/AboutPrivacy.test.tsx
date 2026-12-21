import { render } from "@testing-library/react-native";

import AboutPrivacyScreen from "../app/about-privacy";

jest.mock("react-native-device-info", () => ({
  getVersion: () => "1.2.0",
  getBuildNumber: () => "42",
}));

describe("AboutPrivacyScreen", () => {
  it("shows the installed app version and build number on its own line", () => {
    const { getByText } = render(<AboutPrivacyScreen />);

    expect(
      getByText("Brake inspection capture and scoring by Automated Tire, Inc."),
    ).toBeTruthy();
    expect(getByText("Version 1.2.0 (42)")).toBeTruthy();
  });
});
