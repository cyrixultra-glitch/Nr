# GitHub Actions Auto-Signing Setup

Your CI workflow is now wired to automatically produce **Play Store-ready signed builds** on every push to `main`/`master`. You just need to add 4 secrets to your GitHub repo one time.

## What you'll get (per build)

| Artifact                             | Purpose                                       |
| ------------------------------------ | --------------------------------------------- |
| `F150-TUNE-release-aab-unsigned`     | Legacy unsigned AAB (kept for safety)         |
| `F150-TUNE-release-aab-signed`       | **Upload this to Play Console** (Play Store)  |
| `F150-TUNE-release-apk-signed`       | Universal signed APK (direct sideload / test) |

If the 4 secrets aren't set, CI still works — it just skips signing and produces the unsigned AAB only.

---

## Step 1 — Base64-encode your keystore

You need to convert `f150tune-upload.jks` (binary) into a base64 text string.

### On Termux (Android)
```bash
base64 -w 0 f150tune-upload.jks > keystore.b64.txt
```

### On Windows PowerShell
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("f150tune-upload.jks")) | Out-File keystore.b64.txt -Encoding ASCII
```

### On macOS / Linux
```bash
base64 -w 0 f150tune-upload.jks > keystore.b64.txt
```

Open `keystore.b64.txt` — it should be one long line of A-Z, a-z, 0-9, `+`, `/`, `=` characters (no spaces, no line breaks). Copy the entire contents.

> **Tip:** If your encoder inserts line breaks, the workflow still handles it (it strips whitespace before decoding). But cleaner is better.

---

## Step 2 — Add 4 secrets in GitHub

Go to your GitHub repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

Add these **exact** secret names:

| Secret Name                    | Value                                                     |
| ------------------------------ | --------------------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`      | Paste the entire base64 string from Step 1                |
| `ANDROID_KEYSTORE_PASSWORD`    | Your keystore password (currently: `love1.2`)             |
| `ANDROID_KEY_ALIAS`            | The alias you set when generating the keystore            |
| `ANDROID_KEY_PASSWORD`         | Your key password (usually same as keystore password)     |

> **Don't remember your alias?** Run this on Termux (or wherever your `.jks` lives):
> ```bash
> keytool -list -v -keystore f150tune-upload.jks
> ```
> It'll print `Alias name: <your-alias>` near the top.

---

## Step 3 — Trigger a build

Either:
- Push any commit to `main` / `master`, **or**
- Go to **Actions** → **Build Android APK** → **Run workflow** (manual dispatch)

When the run finishes, scroll to the **Artifacts** section at the bottom. You'll see:
- `F150-TUNE-release-aab-signed` ← download and upload to Play Console
- `F150-TUNE-release-apk-signed` ← download to sideload directly on your phone

---

## Step 4 — Verify the signature (optional but recommended)

Download `F150-TUNE-release-apk-signed`, unzip, then on any machine with Android SDK:
```bash
apksigner verify --verbose --print-certs app-release-signed.apk
```
You should see `Verified using v1 scheme: true`, `v2: true`, `v3: true`, and the SHA-256 fingerprint of your upload certificate.

---

## ⚠️ Security note — rotate `love1.2`

You typed `love1.2` in plain chat. That's fine for testing, **but before you publish to Play Store you should:**

1. Generate a new keystore with a strong password (12+ chars, mixed case + digits + symbols).
2. Update all 4 GitHub secrets.
3. **Keep a secure offline backup** of the new `.jks` — if you lose it, you can never update your Play Store listing again (unless you enrolled in Play App Signing, in which case Google can help you rotate).

Recommended: use a password manager like Bitwarden / 1Password to generate and store the new password.

---

## Troubleshooting

**"Decoded keystore is empty"** — your base64 string got corrupted or truncated when you pasted it. Re-copy and re-paste, making sure you got every character.

**`jarsigner: unable to open jks: keystore password was incorrect`** — the `ANDROID_KEYSTORE_PASSWORD` secret doesn't match. Double-check for trailing spaces or wrong case.

**`Failed to load key from keystore: alias not found`** — your `ANDROID_KEY_ALIAS` doesn't match. Run `keytool -list -v -keystore f150tune-upload.jks` to see the real alias.

**"Signing secrets missing — skipping auto-signing"** — one or more of the 4 secrets is unset or has an empty value. GitHub silently strips empty secrets. Re-add them.
