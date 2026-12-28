import { Lexend_300Light, Lexend_400Regular, Lexend_500Medium, Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold, useFonts } from "@expo-google-fonts/lexend";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "@/lib/auth";
import { LogoTile } from "@/ui/kit";
import { gradient } from "@/ui/theme";

/** Shown for a moment while the saved sign-in and the fonts load. */
function Splash() {
  return (
    <LinearGradient {...gradient} style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 28 }}>
      <LogoTile height={40} />
      <ActivityIndicator color="#FFFFFF" />
    </LinearGradient>
  );
}

function Gate() {
  const { status } = useAuth();
  if (status === "loading") return <Splash />;
  return (
    <Stack screenOptions={{ headerShown: false, animation: "fade" }}>
      <Stack.Protected guard={status === "signedOut"}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={status === "signedIn"}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  // One cache for the whole app. A failed request is tried once more, then shown.
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } } }));
  const [fontsReady, fontError] = useFonts({ Lexend_300Light, Lexend_400Regular, Lexend_500Medium, Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold });
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <StatusBar style="light" />
          {fontsReady || fontError ? <Gate /> : <Splash />}
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
