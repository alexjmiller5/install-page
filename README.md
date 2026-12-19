# Install Page

Private over-the-air install page for signed iPhone (Ad Hoc) builds, on a
Cloudflare Worker with R2, behind Cloudflare Access.

- Open the page in Safari on the phone, sign in once (email code, one-month
  session), tap Install.
- Publish from any machine or CI with the `ios-app` template's
  `scripts/ota-install.py <App.ipa>` and an Access service token in
  `OTA_ACCESS_CLIENT_ID` / `OTA_ACCESS_CLIENT_SECRET` (`OTA_URL` points it at
  another deployment).
- Entries expire after 48 h, or at `--retain-until <signing expiry>`.

Deploy = push to main (GitHub Actions). Access and R2 are provisioned by
`scripts/cf-access.py` and `scripts/cf-r2.py`; no dashboard steps.
