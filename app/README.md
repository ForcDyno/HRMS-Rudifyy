# Employee App (Expo)
New packages were added (icons, date picker, Google sign-in). From the `app` folder run ONCE:

    npx expo install @expo/vector-icons @react-native-community/datetimepicker expo-auth-session expo-web-browser expo-crypto

(`expo install` picks the versions that match your Expo SDK. Do not overwrite your own package.json with the one in the zip.)

Then `npx expo start` and scan the QR code with Expo Go (phone and computer on the same WiFi).

- Server address: on the login screen tap "Server settings", type `http://YOUR-COMPUTER-IP:3000` and tap "Save and test connection". No code change needed.
- If the connection fails: backend running? Windows Firewall allows port 3000? Phone on the same WiFi (not mobile data)? Try http://YOUR-COMPUTER-IP:3000 in the phone browser.
- Google sign-in needs a Google Cloud project and a dev build (see the main README). The button shows a "not set up" message until the client IDs are filled in at the top of App.js.
- Background tracking for field staff on Android needs a dev build: `npx expo run:android`.
