# Oncare People (mobile app)

The phone app for employees and managers: punch in and out, leave, payslips, approvals, notifications, helpdesk and assets. It is an Expo (React Native) app that talks to the same API as the website, using the `@peopleos/api-client` package in `mobile` mode (bearer tokens, no cookies).

## What is in it

| Screen | What it does |
|---|---|
| Sign in | Email and password, then the two-step code when the account has one. Tokens are kept in the phone's secure storage (Keychain or Keystore) and renewed by themselves. |
| Home | Today's attendance and the punch button. Where the centre uses a geofence the app sends the phone's position; where it asks for a selfie the app opens the front camera. |
| Leave | Balances, requests with their approval step, apply, cancel. |
| Pay | Final payslips, with earnings and deductions. |
| Approvals | Shown only to people who approve something. Approve or reject leave, attendance corrections, resignations and expense claims, with a reason when rejecting. |
| More | Notifications (opens the matching screen), attendance by month, my assets (confirm you received one), helpdesk (raise, reply, close, reopen), sign out. |

Tabs and links appear only for what the signed-in person's permissions allow; the API still checks every call.

## Running it

```
pnpm install
pnpm --filter @peopleos/api build && node apps/api/dist/main.js   # the API, port 4000
pnpm --filter @peopleos/mobile start                              # then scan the QR code with Expo Go
```

- **On a phone with Expo Go**, the phone and the computer must be on the same Wi-Fi. The app finds the API at the computer's address on port 4000 by itself. If it cannot (a firewall, a different network), set the address yourself: `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000/api/v1 pnpm --filter @peopleos/mobile start`.
- **On the Android emulator** the computer is `10.0.2.2`, which is the default there.
- **In production** use an `https` address. Android blocks plain `http` in release builds.

## Building the app

```
npx eas-cli@latest build --platform android   # or ios
```

Set `EXPO_PUBLIC_API_URL` to the real API in the build profile. The app ids are `com.oncarecancer.people` in `app.json`; change them before the first store upload if the company wants other ones. Nothing here has been built or published yet.

## What has and has not been tested

- Types are checked and the unit tests pass (`pnpm --filter @peopleos/mobile typecheck test`).
- The Android bundle builds (`npx expo export --platform android`).
- The screens and the sign-in, tabs, notifications and raise-a-ticket flow were run in a browser against the real API, using the web build (`npx expo export --platform web`). The web build keeps tokens in session storage and exists only for checking screens.
- **Not run on a real phone or emulator yet:** location and the geofence punch, the selfie camera, and the system secure storage. Try a punch at a real centre before rolling it out.

## Not built yet

Push notifications (the bell list is there, but nothing wakes the phone), biometric unlock, offline use, attendance corrections, comp-off and encashment requests, expense claims with a receipt photo, the org chart, and a "forgot password" flow in the app (use the website or ask HR).

## Look and feel

The app uses the official Oncare logo (ssets/brand/logo.png) and the same purple (#7126D9) and navy (#272F82) as the website. Headers and the home banner use the purple-to-navy gradient from src/ui/theme.ts. App icons in ssets/ are made from the ribbon mark of the logo. Screens are built from the parts in src/ui/kit.tsx, so a change there restyles every screen.

