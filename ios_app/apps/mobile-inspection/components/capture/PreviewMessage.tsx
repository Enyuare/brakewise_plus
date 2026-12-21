import { Text, View, type ViewStyle } from "react-native";

/** A line of text on a dark panel, where a camera preview would be. */
export function PreviewMessage({
  message,
  style,
}: {
  message: string;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[
        {
          flex: 1,
          backgroundColor: "#1E1E1E",
          justifyContent: "center",
          alignItems: "center",
        },
        style,
      ]}
    >
      <Text style={{ color: "#E0E0E0", textAlign: "center" }}>{message}</Text>
    </View>
  );
}
