import type { ComponentRef, Ref } from "react";
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from "react-native";
import { FONT_FAMILY } from "./theme";

/**
 * Lexend has one font file per weight, and React Native does not pick the right file from
 * `fontWeight` when a custom family is used. These two wrappers read the weight from the style
 * and set the matching family, so screens keep writing `fontWeight: "600"` as usual.
 */
function familyFor(style: TextProps["style"]): string {
  const raw = StyleSheet.flatten(style)?.fontWeight;
  const w = raw === "bold" ? 700 : raw === "normal" || raw == null ? 400 : Number(raw);
  if (FONT_FAMILY[w]) return FONT_FAMILY[w]!;
  // "100", "200", "900" and the like: use the closest weight we have.
  const keys = Object.keys(FONT_FAMILY).map(Number);
  const nearest = keys.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
  return FONT_FAMILY[nearest]!;
}

export function Text({ style, ref, ...rest }: TextProps & { ref?: Ref<ComponentRef<typeof RNText>> }) {
  return <RNText ref={ref} {...rest} style={[style, { fontFamily: familyFor(style), fontWeight: "normal" }]} />;
}

/** What a ref to a text box points at. */
export type TextInputRef = ComponentRef<typeof RNTextInput>;

export function TextInput({ style, ref, ...rest }: TextInputProps & { ref?: Ref<TextInputRef> }) {
  return <RNTextInput ref={ref} {...rest} style={[style, { fontFamily: familyFor(style), fontWeight: "normal" }]} />;
}
