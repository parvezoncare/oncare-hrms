import { useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "@/ui/text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/session";
import { Button, Card, ErrorBox, Field, Hero, LogoTile, Screen, type TextInputRef } from "@/ui/kit";
import { colors } from "@/ui/theme";

export default function LoginScreen() {
  const { signIn, verifyMfa } = useAuth();
  const insets = useSafeAreaInsets();
  const password = useRef<TextInputRef>(null);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (mfaToken) {
      if (!code.trim()) return setError("Enter the 6-digit code from your authenticator app.");
      setBusy(true);
      try {
        await verifyMfa(mfaToken, code);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!email.trim() || !pw) return setError("Enter your work email and password.");
    setBusy(true);
    try {
      const r = await signIn(email, pw);
      if (r.kind === "mfa") setMfaToken(r.mfaToken);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen keyboard>
      <View style={{ marginHorizontal: -16, marginTop: -16 }}>
        <Hero style={{ borderRadius: 0, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingTop: insets.top + 28, paddingBottom: 56, paddingHorizontal: 24, gap: 18 }}>
          <View style={{ alignSelf: "flex-start" }}>
            <LogoTile height={34} />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 30, fontWeight: "800", color: "#FFFFFF", letterSpacing: -0.5 }}>Welcome to Oncare</Text>
            <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 14, lineHeight: 20 }}>Attendance, leave, payslips and approvals in one place.</Text>
          </View>
        </Hero>
      </View>
      <Card style={{ gap: 14, marginTop: -44, padding: 20 }}>
        <Text style={{ color: colors.navyDeep, fontWeight: "700", fontSize: 18 }}>{mfaToken ? "Two-step verification" : "Sign in"}</Text>
        {mfaToken ? (
          <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" maxLength={8} autoFocus returnKeyType="go" onSubmitEditing={submit} />
        ) : (
          <>
            <Field label="Work email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} returnKeyType="next" onSubmitEditing={() => password.current?.focus()} />
            <Field ref={password} label="Password" value={pw} onChangeText={setPw} secureTextEntry autoComplete="current-password" returnKeyType="go" onSubmitEditing={submit} />
          </>
        )}
        {error ? <ErrorBox message={error} /> : null}
        <Button title={mfaToken ? "Verify" : "Sign in"} onPress={submit} loading={busy} />
        {mfaToken ? <Button title="Use a different account" variant="ghost" onPress={() => { setMfaToken(null); setCode(""); setError(null); }} /> : null}
      </Card>
      <Text style={{ color: colors.subtle, fontSize: 12, textAlign: "center" }}>Forgot your password? Ask HR to reset it, or use the website.</Text>
    </Screen>
  );
}