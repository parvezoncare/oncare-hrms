import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { ActivityIndicator, Animated, Image, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tap } from "@/lib/haptics";
import { Text, TextInput, type TextInputRef } from "./text";
import { buttonGradient, colors, dangerGradient, gradient, radius, shadow, shadowFloat, space } from "./theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

/* ------------------------------------------------------------------ pages */

/** A plain scrolling page with the standard padding. Used by the screens that open on top of the tabs. */
export function Screen({ children, onRefresh, refreshing, padded = true, keyboard = false }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; padded?: boolean; keyboard?: boolean }) {
  const insets = useSafeAreaInsets();
  const body = (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: padded ? space.lg : 0, paddingBottom: space.xl + insets.bottom, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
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

/**
 * The page every tab uses: a purple gradient header that scrolls away with the content, and a
 * rounded white sheet that slides up over it. Pulling down past the top reveals more gradient,
 * not a blank strip. `hero` replaces the plain title block (the home screen puts its greeting there).
 */
export function Page({ title, subtitle, right, hero, children, onRefresh, refreshing, tabBarSpace = true }: { title?: string; subtitle?: string; right?: ReactNode; hero?: ReactNode; children: ReactNode; onRefresh?: () => void; refreshing?: boolean; tabBarSpace?: boolean }) {
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(0)).current;
  const [headerH, setHeaderH] = useState(200);
  const onLayout = (e: LayoutChangeEvent) => setHeaderH(e.nativeEvent.layout.height);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Animated.View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: -700, height: 700 + headerH + 40, transform: [{ translateY: y.interpolate({ inputRange: [-1, 0, 2000], outputRange: [0, 0, -2000], extrapolateLeft: "clamp" }) }] }}>
        <View style={{ height: 700, backgroundColor: gradient.colors[0] }} />
        <LinearGradient {...gradient} style={{ height: headerH + 40 }} />
      </Animated.View>
      <Animated.ScrollView
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor="#FFFFFF" colors={[colors.primary]} progressBackgroundColor="#FFFFFF" progressViewOffset={insets.top} /> : undefined}
        contentContainerStyle={{ paddingBottom: tabBarSpace ? 112 + Math.max(insets.bottom, 10) : space.xl + insets.bottom }}
      >
        <View onLayout={onLayout} style={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 46 }}>
          {hero ?? (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text accessibilityRole="header" style={{ color: "#FFFFFF", fontSize: 28, fontWeight: "800", letterSpacing: -0.5 }}>
                  {title}
                </Text>
                {subtitle ? <Text style={{ color: "rgba(255,255,255,0.78)", fontSize: 13, lineHeight: 18 }}>{subtitle}</Text> : null}
              </View>
              {right}
            </View>
          )}
        </View>
        <View style={{ marginTop: -28, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 20, gap: 14, minHeight: 520 }}>{children}</View>
      </Animated.ScrollView>
    </View>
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

/* ------------------------------------------------------------------ surfaces */

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** A heading above a group of cards, with an optional link on the right. */
export function SectionLabel({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 }}>
      <Text style={styles.section}>{children}</Text>
      {action ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10}>
          <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "600" }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Body({ children, muted, bold, small }: { children: ReactNode; muted?: boolean; bold?: boolean; small?: boolean }) {
  return <Text style={[{ color: muted ? colors.muted : colors.text, fontSize: small ? 12 : 14, lineHeight: small ? 17 : 21 }, bold && { fontWeight: "600" }]}>{children}</Text>;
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
    <View style={{ backgroundColor: t.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.fg }} />
      <Text style={{ color: t.fg, fontSize: 12, fontWeight: "600" }}>{children}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ buttons and inputs */

export function Button({ title, onPress, loading, disabled, variant = "primary", small, icon }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean; variant?: "primary" | "secondary" | "danger" | "ghost"; small?: boolean; icon?: IconName }) {
  const off = disabled || loading;
  const solid = variant === "primary" || variant === "danger";
  const fg = solid ? "#FFFFFF" : colors.primary;
  const bg = variant === "secondary" ? colors.lavender : "transparent";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, minHeight: small ? 42 : 52, paddingHorizontal: small ? 16 : 20, opacity: off ? 0.55 : 1, transform: [{ scale: pressed ? 0.975 : 1 }] },
        solid && !off && { ...shadow, shadowColor: variant === "danger" ? colors.danger : colors.primary, shadowOpacity: 0.28 },
      ]}
    >
      {solid ? <LinearGradient {...(variant === "danger" ? dangerGradient : buttonGradient)} style={StyleSheet.absoluteFill} /> : null}
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={small ? 17 : 19} color={fg} /> : null}
          <Text style={{ color: fg, fontWeight: "600", fontSize: small ? 14 : 15 }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export type { TextInputRef };
export function Field({ label, error, hint, style, onFocus, onBlur, ref, ...rest }: TextInputProps & { label: string; error?: string | null; hint?: string; ref?: Ref<TextInputRef> }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={colors.subtle}
        selectionColor={colors.primary}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[styles.input, focused && styles.inputFocused, error ? { borderColor: colors.danger, backgroundColor: colors.dangerSoft } : null, style]}
        {...rest}
      />
      {error ? <Text style={{ color: colors.danger, fontSize: 12 }}>{error}</Text> : hint ? <Text style={{ color: colors.subtle, fontSize: 12 }}>{hint}</Text> : null}
    </View>
  );
}

/** A row of choices where exactly one is picked. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => {
                tap();
                onChange(o.value);
              }}
              style={[styles.chip, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}
            >
              <Text style={{ color: on ? "#FFFFFF" : colors.text, fontSize: 13, fontWeight: on ? "600" : "500" }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Pills that switch between a few views of the same list. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: colors.surfaceMuted, borderRadius: radius.pill, padding: 4 }} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[{ flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: radius.pill }, on && { backgroundColor: colors.surface, ...shadow }]}
          >
            <Text style={{ color: on ? colors.primary : colors.muted, fontSize: 13, fontWeight: "600" }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ rows, tiles, states */

export function Row({ label, value, onPress, icon, divider }: { label: string; value?: ReactNode; onPress?: () => void; icon?: IconName; divider?: boolean }) {
  const content = (
    <View style={[styles.row, divider && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
      {icon ? <IconTile name={icon} /> : null}
      <Text style={{ color: colors.text, fontSize: 15, fontWeight: "500", flexShrink: 1, flexGrow: 1 }}>{label}</Text>
      {typeof value === "string" || typeof value === "number" ? <Text style={{ color: colors.muted, fontSize: 14 }}>{value}</Text> : value ? <View style={{ alignSelf: "center" }}>{value}</View> : null}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.subtle} /> : null}
    </View>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  ) : (
    content
  );
}

/** A rounded lavender square holding a purple icon. */
export function IconTile({ name, size = 40, tone = "primary" }: { name: IconName; size?: number; tone?: Tone }) {
  const t = TONES[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: tone === "primary" ? colors.lavender : t.bg, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name={name} size={size * 0.52} color={t.fg} />
    </View>
  );
}

/** A big tappable tile with an icon and a label, for the home screen's shortcuts. */
export function ActionTile({ icon, label, hint, onPress }: { icon: IconName; label: string; hint?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.card, { width: "48.2%", gap: 10, padding: 14, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <IconTile name={icon} size={42} />
      <View style={{ gap: 1 }}>
        <Text style={{ color: colors.navyDeep, fontSize: 14, fontWeight: "600" }}>{label}</Text>
        {hint ? <Text style={{ color: colors.subtle, fontSize: 12 }}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A small number with a caption under it. */
export function Stat({ label, value, icon }: { label: string; value: string; icon?: IconName }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.lavender, borderRadius: radius.md, padding: 12, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        {icon ? <Ionicons name={icon} size={13} color={colors.primary} /> : null}
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "500" }}>{label}</Text>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: colors.navyDeep, fontSize: 17, fontWeight: "700" }}>
        {value}
      </Text>
    </View>
  );
}

/** A thin bar showing how much of something is used. `value` is 0 to 1. */
export function ProgressBar({ value, tone = "primary" }: { value: number; tone?: Tone }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: "hidden" }}>
      <View style={{ width: `${pct * 100}%`, height: 6, borderRadius: 3, backgroundColor: TONES[tone].fg }} />
    </View>
  );
}

export function Empty({ title, text, icon = "file-tray-outline" }: { title: string; text?: string; icon?: IconName }) {
  return (
    <View style={{ alignItems: "center", padding: space.xl, gap: 6 }}>
      <LinearGradient colors={["#F3EEFF", "#E6DAFF"]} style={{ width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 6 }}>
        <Ionicons name={icon} size={28} color={colors.primary} />
      </LinearGradient>
      <Text style={{ color: colors.navyDeep, fontWeight: "700", fontSize: 16 }}>{title}</Text>
      {text ? <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: "center" }}>{text}</Text> : null}
    </View>
  );
}

/** A grey shape that pulses while the real thing loads. */
export function Skeleton({ height = 16, width = "100%", radius: r = 8 }: { height?: number; width?: number | `${number}%`; radius?: number }) {
  const o = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(o, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(o, { toValue: 0.45, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View style={{ height, width, borderRadius: r, backgroundColor: colors.borderStrong, opacity: o }} />;
}

export function Loading() {
  return (
    <View style={{ gap: 12 }} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {[0, 1].map((i) => (
        <View key={i} style={[styles.card, { gap: 12 }]}>
          <Skeleton height={14} width="45%" />
          <Skeleton height={26} width="70%" radius={10} />
          <Skeleton height={12} width="55%" />
        </View>
      ))}
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={{ backgroundColor: colors.dangerSoft, borderRadius: radius.lg, padding: space.lg, gap: 10, flexDirection: "row", alignItems: "flex-start" }}>
      <Ionicons name="alert-circle" size={22} color={colors.danger} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 10 }}>
        <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 14, lineHeight: 20 }}>
          {message}
        </Text>
        {onRetry ? <Button title="Try again" variant="secondary" small onPress={onRetry} /> : null}
      </View>
    </View>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

/* ------------------------------------------------------------------ brand */

/** The official Oncare logo (purple and navy on transparent, so it needs a light surface). */
export function BrandLogo({ height = 32 }: { height?: number }) {
  return <Image source={require("../../assets/brand/logo.png")} accessibilityLabel="Oncare Cancer Care Centre" style={{ height, width: height * (810 / 227) }} resizeMode="contain" />;
}

/** The logo on a white rounded tile, for use on the purple gradient. */
export function LogoTile({ height = 26 }: { height?: number }) {
  return (
    <View style={{ backgroundColor: "#FFFFFF", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, ...shadow }}>
      <BrandLogo height={height} />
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
    <LinearGradient {...gradient} style={[{ borderRadius: radius.xl, padding: space.lg + 4, gap: space.sm, overflow: "hidden", ...shadowFloat }, style]}>
      <View pointerEvents="none" style={{ position: "absolute", right: -40, top: -50, width: 160, height: 160, borderRadius: 80, backgroundColor: "rgba(255,255,255,0.08)" }} />
      <View pointerEvents="none" style={{ position: "absolute", right: 30, bottom: -60, width: 110, height: 110, borderRadius: 55, backgroundColor: "rgba(255,255,255,0.06)" }} />
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: "800", color: colors.navyDeep, letterSpacing: -0.3 },
  sub: { fontSize: 13, color: colors.muted },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm, ...shadow },
  section: { fontSize: 17, fontWeight: "700", color: colors.navyDeep, letterSpacing: -0.2 },
  button: { borderRadius: radius.md, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, overflow: "hidden" },
  label: { fontSize: 13, fontWeight: "600", color: colors.navyDeep },
  input: { borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, paddingHorizontal: 16, paddingVertical: 13, fontSize: 15, color: colors.text, minHeight: 52 },
  inputFocused: { borderColor: colors.primary, backgroundColor: "#FDFBFF" },
  chip: { borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: colors.surface },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
});
