import { forwardRef, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, space } from "./theme";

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

export function Row({ label, value, onPress }: { label: string; value?: ReactNode; onPress?: () => void }) {
  const content = (
    <View style={styles.row}>
      <Text style={{ color: colors.text, fontSize: 14, flexShrink: 1 }}>{label}</Text>
      {typeof value === "string" || typeof value === "number" ? <Text style={{ color: colors.muted, fontSize: 14 }}>{value}</Text> : value}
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

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <View style={{ alignItems: "center", padding: space.xl, gap: 6 }}>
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

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: "700", color: colors.text },
  sub: { fontSize: 13, color: colors.muted },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  section: { fontSize: 12, fontWeight: "700", color: colors.subtle, textTransform: "uppercase", letterSpacing: 0.8, marginTop: space.sm },
  button: { borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: colors.text, minHeight: 48 },
  chip: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.surface },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingVertical: 12 },
});
