# EduConnect — mobile app

The parent and teacher portals as an installable app, on the same API the web
app uses. Nothing here is a mobile-only feature: it is the same server, the
same endpoints and the same figures, reached from a phone.

## Running it

    npm install
    npx expo start

Then scan the QR code with Expo Go, or press `a` for an Android emulator.

The app finds the API by itself in development — it borrows the host serving
the bundle, so a phone on the same wi-fi reaches the laptop rather than its
own `localhost`. To point a build somewhere else:

    EXPO_PUBLIC_API_URL=https://api.example.com/api npx expo start

`npx expo start --web` also works and is useful for checking a screen
quickly, but it is not the product: `expo-secure-store` has no web build, so
on web the session lives in memory and ends with the tab. See `src/api.ts`.

## How a session is kept

The web app's refresh token lives in an httpOnly cookie it cannot read. A
phone has no cookie jar the app controls, so this app sends
`X-EduConnect-Client: mobile`, the API returns the refresh token in the login
body instead of a cookie, and it is stored in the device keystore.

The two channels never mix — a caller read from the body never falls back to
the cookie, and vice versa. Why that matters, and the hole it would reopen if
either half were dropped, is written out in
`backend/src/controllers/auth.controller.js` and held down by
`backend/tests/mobilesession.test.js`.

## Screens

Parent: Dashboard (with attendance), Grades, Fees, Messages, Notices.
Teacher: Classes, Attendance, Grade Entry, Messages, Notices.
