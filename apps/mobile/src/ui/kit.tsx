import { forwardRef, type ComponentProps, type ComponentRef, type ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradient, radius, shadow, space } from "./theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

/** A scrolling page with the standard padding. Pull down to refresh when `onRefresh` is given. */
export function Screen({ children, onRefresh, refreshing, padded = true, keyboard = false }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; padded?: boolean; keyboard?: boolean }) {
  const insets = useSafeAreaInsets();
  const body = (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: padded ? space.lg : 0, paddingBottom: space.xl + insets.bottom, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
    >
      {children}
    </ScrollView>
  );
  return keyboard ? (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {body}
    </KeyboardAvoidingView>
  ) : (
    body
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={styles.title}>
        {children}
      </Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.section}>{children}</Text>;
}

export function Body({ children, muted, bold, small }: { children: ReactNode; muted?: boolean; bold?: boolean; small?: boolean }) {
  return <Text style={[{ color: muted ? colors.muted : colors.text, fontSize: small ? 12 : 14, lineHeight: small ? 17 : 20 }, bold && { fontWeight: "600" }]}>{children}</Text>;
}

type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "primary";
const TONES: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: colors.surfaceMuted, fg: colors.muted },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  info: { bg: colors.infoSoft, fg: colors.info },
  primary: { bg: colors.primarySoft, fg: colors.primary },
};
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  const t = TONES[tone];
  return (
    <View style={{ backgroundColor: t.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" }}>
      <Text style={{ color: t.fg, fontSize: 12, fontWeight: "600" }}>{children}</Text>
    </View>
  );
}

export function Button({ title, onPress, loading, disabled, variant = "primary", small }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean; variant?: "primary" | "secondary" | "danger" | "ghost"; small?: boolean }) {
  const off = disabled || loading;
  const v = {
    primary: { bg: colors.primary, fg: colors.primaryText, border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.primary, border: colors.borderStrong },
    danger: { bg: colors.danger, fg: "#FFFFFF", border: colors.danger },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: v.bg, borderColor: v.border, opacity: off ? 0.55 : pressed ? 0.85 : 1, minHeight: small ? 40 : 48, paddingHorizontal: small ? 14 : 18 }]}
    >
      {loading ? <ActivityIndicator color={v.fg} /> : <Text style={{ color: v.fg, fontWeight: "600", fontSize: small ? 14 : 15 }}>{title}</Text>}
    </Pressable>
  );
}

/** What a ref to a text box points at. */
export type TextInputRef = ComponentRef<typeof TextInput>;

export const Field = forwardRef<TextInputRef, TextInputProps & { label: string; error?: string | null; hint?: string }>(function Field({ label, error, hint, style, ...rest }, ref) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput ref={ref} accessibilityLabel={label} placeholderTextColor={colors.subtle} style={[styles.input, error ? { borderColor: colors.danger } : null, style]} {...rest} />
      {error ? <Text style={{ color: colors.danger, fontSize: 12 }}>{error}</Text> : hint ? <Text style={{ color: colors.subtle, fontSize: 12 }}>{hint}</Text> : null}
    </View>
  );
});

/** A row of choices where exactly one is picked. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => onChange(o.value)} style={[styles.chip, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
              <Text style={{ color: on ? colors.primaryText : colors.text, fontSize: 13, fontWeight: "500" }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Row({ label, value, onPress, icon }: { label: string; value?: ReactNode; onPress?: () => void; icon?: IconName }) {
  const content = (
    <View style={styles.row}>
      {icon ? <IconTile name={icon} /> : null}
      <Text style={{ color: colors.text, fontSize: 15, flexShrink: 1, flexGrow: 1 }}>{label}</Text>
      {typeof value === "string" || typeof value === "number" ? <Text style={{ color: colors.muted, fontSize: 14 }}>{value}</Text> : value}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.subtle} /> : null}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {content}
    </Pressable>
  ) : (
    content
  );
}

export function Empty({ title, text, icon = "file-tray-outline" }: { title: string; text?: string; icon?: IconName }) {
  return (
    <View style={{ alignItems: "center", padding: space.xl, gap: 6 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.lavender, alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
        <Ionicons name={icon} size={24} color={colors.primary} />
      </View>
      <Text style={{ color: colors.text, fontWeight: "600", fontSize: 15 }}>{title}</Text>
      {text ? <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center" }}>{text}</Text> : null}
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ padding: space.xl, alignItems: "center" }}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ backgroundColor: colors.dangerSoft, borderColor: colors.danger, gap: 8 }}>
      <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 14 }}>
        {message}
      </Text>
      {onRetry ? <Button title="Try again" variant="secondary" small onPress={onRetry} /> : null}
    </Card>
  );
}

/** The official Oncare logo (purple and navy on transparent, so it needs a light surface). */
export function BrandLogo({ height = 32 }: { height?: number }) {
  return <Image source={require("../../assets/brand/logo.png")} accessibilityLabel="Oncare Cancer Care Centre" style={{ height, width: height * (810 / 227) }} resizeMode="contain" />;
}
/** The logo on a white rounded tile, for use on the purple gradient. */
export function LogoTile({ height = 26 }: { height?: number }) {
  return (
    <View style={{ backgroundColor: "#FFFFFF", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 }}>
      <BrandLogo height={height} />
    </View>
  );
}
/** A rounded lavender square holding a purple icon. */
export function IconTile({ name, size = 36 }: { name: IconName; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: 12, backgroundColor: colors.lavender, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name={name} size={size * 0.54} color={colors.primary} />
    </View>
  );
}
/** Initials on a purple disc. */
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?";
  return (
    <LinearGradient {...gradient} style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: size * 0.38 }}>{initials}</Text>
    </LinearGradient>
  );
}
/** A purple gradient block. Put greetings and key numbers on it. */
export function Hero({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <LinearGradient {...gradient} style={[{ borderRadius: radius.lg + 4, padding: space.lg + 2, gap: space.sm, overflow: "hidden" }, style]}>
      <View pointerEvents="none" style={{ position: "absolute", right: -40, top: -50, width: 160, height: 160, borderRadius: 80, backgroundColor: "rgba(255,255,255,0.08)" }} />
      <View pointerEvents="none" style={{ position: "absolute", right: 30, bottom: -60, width: 110, height: 110, borderRadius: 55, backgroundColor: "rgba(255,255,255,0.06)" }} />
      {children}
    </LinearGradient>
  );
}
export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: "800", color: colors.navyDeep, letterSpacing: -0.3 },
  sub: { fontSize: 13, color: colors.muted },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm, ...shadow },
  section: { fontSize: 12, fontWeight: "700", color: colors.subtle, textTransform: "uppercase", letterSpacing: 0.8, marginTop: space.sm },
  button: { borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: colors.text, minHeight: 48 },
  chip: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.surface },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingVertical: 12 },
});
