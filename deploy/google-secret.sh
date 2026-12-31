#!/bin/bash
# Takes the secret of our Google client from Bitwarden, for the server: deploy.sh puts google.env there.
# Asks for the Bitwarden password itself, looks only at entries that match a few words, shows no secret, and locks again.
set -euo pipefail
cd "$(dirname "$0")"
CLIENT=469043082480-k75gjfrulrcmq6dhbvqghhni2d8b7197.apps.googleusercontent.com
echo "Unlock Bitwarden to get the Google client secret. Only that one value is taken."
BW_SESSION=$(bw unlock --raw); export BW_SESSION
trap 'bw lock >/dev/null 2>&1 || true' EXIT
bw sync >/dev/null
for word in office google oauth; do bw list items --search "$word"; done |
  python3 -I -c '
import json, os, re, sys
text, at, found = sys.stdin.read(), 0, {}
while text[at:].strip():
    at += len(text[at:]) - len(text[at:].lstrip())
    items, at = json.JSONDecoder().raw_decode(text, at)
    for item in items:
        whole = json.dumps(item)
        for secret in re.findall(r"GOCSPX-[A-Za-z0-9_-]{20,}", whole):
            found.setdefault(secret, (item["name"], sys.argv[1] in whole))
ours = [s for s, (_, sure) in found.items() if sure] or list(found)
if len(ours) != 1:
    sys.exit("Found %d possible secrets, need exactly one. Entries: %s" % (len(ours), ", ".join(sorted({found[s][0] for s in ours})) or "none"))
with open(os.open("google.env", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as file:
    file.write("OFFICE_GOOGLE_CLIENT_ID=%s\nOFFICE_GOOGLE_CLIENT_SECRET=%s\n" % (sys.argv[1], ours[0]))
print("Saved from the entry \"%s\" in deploy/google.env, which stays out of git." % found[ours[0]][0])
' "$CLIENT"
