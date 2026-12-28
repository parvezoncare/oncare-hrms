import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/** A light tick under the finger. Silent on the web build and on devices without a motor. */
export function tap(): void {
  if (Platform.OS === "web") return;
  void Haptics.selectionAsync().catch(() => undefined);
}

/** A firmer thump for a result: a punch went through, a request was approved. */
export function success(): void {
  if (Platform.OS === "web") return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
