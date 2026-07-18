HOW TO UPDATE THE DOWNLOAD APK
================================

Every time you build a new signed release, do these 3 steps:

1) DOWNLOAD the signed APK from GitHub Actions
   - GitHub → your repo → Actions tab
   - Click the most recent successful workflow run
   - Scroll to the bottom → Artifacts section
   - Download "F150-TUNE-release-apk-signed" (it downloads as a .zip)
   - Unzip it → you get "app-release-signed.apk"

2) RENAME it to exactly: f150tune-latest.apk

3) UPLOAD it into this folder (/app/frontend/public/downloads/)
   - From the Emergent chat: drag the .apk into the message input
     (paperclip icon) and send it
   - Ask me to "drop the APK into public/downloads" and I'll place it here
   - OR use the Emergent file browser if available

4) REDEPLOY the app so production picks up the new file:
   - Click the "Deploy" button in the Emergent chat UI
   - Wait ~10 minutes
   - Verify at https://truck-tune-builder-1.emergent.host/download

That's it. Users visiting /download will always get the latest APK you dropped here.

FILE MUST BE NAMED: f150tune-latest.apk
LOCATION: /app/frontend/public/downloads/f150tune-latest.apk
SERVED AT: {your-production-url}/downloads/f150tune-latest.apk
