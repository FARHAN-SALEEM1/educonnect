/**
 * Cleartext HTTP, for the builds that actually need it and no others.
 *
 * The `development` and `preview` profiles point at a plain-HTTP API — a dev
 * machine on the LAN, or localhost on an emulator. Android has blocked
 * cleartext by default since API 28, and Expo Go only works because Expo Go
 * itself is built with it allowed. So a standalone APK built from those
 * profiles would install, open, and then fail every request, with nothing on
 * screen explaining why. That failure is invisible until the build exists,
 * which is the worst time to find it.
 *
 * `production` must never get this. A release that can speak plain HTTP will
 * eventually be pointed at a plain-HTTP host by someone in a hurry, and a
 * guardian's password would cross a school's wifi in the clear. Keeping the
 * switch on the profile rather than in `app.json` means it cannot be inherited
 * by accident: production has to be added to this list deliberately, in a
 * diff someone has to read.
 *
 * `app.json` stays the source of truth for everything else — Expo hands its
 * contents in as `config`, and this only layers the one conditional plugin on
 * top.
 */

const CLEARTEXT_PROFILES = new Set(["development", "preview"]);

module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE;
  if (!CLEARTEXT_PROFILES.has(profile)) return config;

  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ["expo-build-properties", { android: { usesCleartextTraffic: true } }],
    ],
  };
};
