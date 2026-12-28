import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Where the sign-in tokens are kept. On a phone that is the secure storage of the system (Keychain
 * or Keystore). The browser has no such thing, so on the web build, which exists only for checking
 * the screens, they go in session storage and disappear when the tab closes.
 */
const web = Platform.OS === "web";

export const storage = {
  get: async (key: string): Promise<string | null> => (web ? globalThis.sessionStorage?.getItem(key) ?? null : SecureStore.getItemAsync(key)),
  set: async (key: string, value: string): Promise<void> => {
    if (web) globalThis.sessionStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  },
  remove: async (key: string): Promise<void> => {
    if (web) globalThis.sessionStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  },
};
