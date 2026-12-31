#!/bin/bash
# In the Mac VM: one more agent, for this app's releases only. Its one-time token comes in on stdin.
# Leaves the agents that are there (agent1, agent2, agent3) alone.
# Usage: bash add.sh "$(cat guard.sh)" "<owner>/<repository>" < token
set -euo pipefail
u=agent4; uid=604; label=office-release
guard="${1:?the text of guard.sh}"; repo="${2:?owner/repository}"
r=/Users/$u/runner; G=/usr/local/libexec/office-guard.sh; P=/Library/LaunchDaemons/office.runner.$u.plist
[[ "$repo" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || { echo "not a repository: $repo" >&2; exit 1; }
[[ "$guard" == *'repo="@REPO@"'* ]] || { echo "the first argument is not guard.sh" >&2; exit 1; }
guard="${guard//@REPO@/$repo}"
read -r tok
sw_vers -productVersion; df -h / | tail -1 | awk '{print $4" free"}'; ls ~ | tr '\n' ' '; echo
if ! id $u >/dev/null 2>&1; then
  # With somebody else's number, the new user would own their files.
  if dscl . -list /Users UniqueID | awk '{print $2}' | grep -qx $uid; then echo "user number $uid is taken" >&2; exit 1; fi
  sudo dscl . -create /Users/$u; sudo dscl . -create /Users/$u UserShell /bin/bash
  sudo dscl . -create /Users/$u UniqueID $uid; sudo dscl . -create /Users/$u PrimaryGroupID 20
  sudo dscl . -create /Users/$u NFSHomeDirectory /Users/$u; sudo dscl . -create /Users/$u IsHidden 1
fi
sudo mkdir -p /Users/$u/Library/Preferences $r
sudo test -x $r/run.sh || sudo tar -xzf ~/runner.tgz -C $r
sudo chown -R $u:staff /Users/$u; sudo chmod 700 /Users/$u
sudo mkdir -p /usr/local/libexec; printf "%s\n" "$guard" | sudo tee $G >/dev/null; sudo chown root:wheel $G; sudo chmod 755 $G
sudo ls -ld /usr/local /usr/local/libexec $G
if ! sudo test -f $r/.runner; then
  sudo -H -u $u env PATH=/usr/bin:/bin:/usr/sbin:/sbin bash -c 'cd ~/runner; read -r t; ./config.sh --unattended --url "https://github.com/$1" --token "$t" --name "$2-mac" --no-default-labels --labels "$2" --work _work' _ "$repo" "$label" <<<"$tok" | grep -E "√|rror" || true
fi
sudo tee $P >/dev/null <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>office.runner.$u</string>
<key>UserName</key><string>$u</string>
<key>WorkingDirectory</key><string>$r</string>
<key>ProgramArguments</key><array><string>$r/run.sh</string></array>
<key>EnvironmentVariables</key><dict><key>HOME</key><string>/Users/$u</string><key>PATH</key><string>/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string><key>ACTIONS_RUNNER_HOOK_JOB_STARTED</key><string>$G</string></dict>
<key>SessionCreate</key><true/><key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>StandardOutPath</key><string>/Users/$u/runner.log</string><key>StandardErrorPath</key><string>/Users/$u/runner.log</string>
</dict></plist>
PL
sudo chown root:wheel $P; sudo chmod 644 $P; plutil -lint $P
sudo launchctl bootout system/office.runner.$u 2>/dev/null || true; sudo launchctl bootstrap system $P
sleep 12; sudo tail -3 /Users/$u/runner.log
# Three times "no": no sudo for it, no look at another agent, no change to its own guard.
sudo -u $u sudo -n true 2>&1 | head -1; sudo -u $u ls /Users/agent1 2>&1 | head -1; sudo -u $u bash -c "echo x >> $G" 2>&1 | head -1
pgrep -fl Runner.Listener | wc -l
