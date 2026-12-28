import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import type { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { LayoutAnimation, Platform, Pressable, StyleSheet, UIManager, View } from "react-native";
import { tap } from "@/lib/haptics";
import { Text } from "./text";
import { buttonGradient, colors, radius, shadowFloat } from "./theme";

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];
type IconName = ComponentProps<typeof Ionicons>["name"];

if (Platform.OS === "android") UIManager.setLayoutAnimationEnabledExperimental?.(true);

/** Icon pair for each tab: filled when selected, outline otherwise. */
export const TAB_ICONS: Record<string, [IconName, IconName]> = {
  index: ["home", "home-outline"],
  leave: ["calendar", "calendar-outline"],
  payslips: ["wallet", "wallet-outline"],
  approvals: ["checkmark-done-circle", "checkmark-done-circle-outline"],
  more: ["grid", "grid-outline"],
};

/**
 * A floating pill bar. The selected tab opens up to show its label on a purple gradient;
 * the others are icons only, so five tabs fit without crowding.
 */
export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: TabBarProps) {
  const current = state.routes[state.index]?.key;
  const routes = state.routes.filter((r) => StyleSheet.flatten(descriptors[r.key]?.options.tabBarItemStyle)?.display !== "none");
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 16, bottom: Math.max(insets.bottom, 10) + 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radius.xl, padding: 8, gap: 4, borderWidth: 1, borderColor: colors.border, ...shadowFloat }}>
        {routes.map((route) => {
          const focused = route.key === current;
          const label = descriptors[route.key]?.options.title ?? route.name;
          const [on, off] = TAB_ICONS[route.name] ?? ["ellipse", "ellipse-outline"];
          const press = () => {
            const e = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (focused || e.defaultPrevented) return;
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.create(220, "easeInEaseOut", "opacity"));
            navigateToTab(route.key);
          };
          return (
            <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: focused }} onPress={press} style={{ flex: focused ? 2.5 : 1 }}>
              {focused ? (
                <LinearGradient {...buttonGradient} style={{ height: 48, borderRadius: radius.lg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }}>
                  <Ionicons name={on} size={21} color="#FFFFFF" />
                  <Text numberOfLines={1} style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "600" }}>
                    {label}
                  </Text>
                </LinearGradient>
              ) : (
                <View style={{ height: 48, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name={off} size={23} color={colors.subtle} />
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
