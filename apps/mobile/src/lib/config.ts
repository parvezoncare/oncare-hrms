import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * Where the API lives. Set EXPO_PUBLIC_API_URL (for example http://192.168.1.20:4000/api/v1 while
 * developing on a phone, or the real address in production). The Android emulator reaches the
 * computer it runs on at 10.0.2.2.
 */
function defaultApiUrl(): string {
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  if (host && host !== "localhost" && host !== "127.0.0.1") return `http://${host}:4000/api/v1`;
  return Platform.OS === "android" ? "http://10.0.2.2:4000/api/v1" : "http://localhost:4000/api/v1";
}

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? defaultApiUrl()).replace(/\/$/, "");