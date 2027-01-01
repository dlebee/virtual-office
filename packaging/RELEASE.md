# Releases

```sh
git tag client/0.2.0 && git push origin client/0.2.0     # the apps
git tag server/0.2.0 && git push origin server/0.2.0     # the server
```

First write what is new in `packaging/notes/client-0.2.0.md` (or `server-0.2.0.md`) and push it to main: that is the text of
the release. Without it the pipeline stops at once.

The tag must be on `main`. Each has its own pipeline, `.github/workflows/client.yml` and `server.yml`, which tests, builds,
signs and publishes. So the apps and the server can move at different versions:

- `client/*`: macOS, one DMG for Apple and Intel Macs. It and the app inside are signed and notarized. macOS 14 or later.
  Windows, an MSI for x64 and one for arm64, signed. If WebView2 is missing, the installer gets it from Microsoft.
  Linux, a `.deb` for amd64 and one for arm64, not signed. Ubuntu 22.04 or later, Debian 12 or later. The window is
  one of an installed Chrome or Chromium.
- `server/*`: the server for Linux, amd64 and arm64. LiveKit is not in it: it has its own [releases](https://github.com/livekit/livekit/releases) and image.

Every release also has `SHA256SUMS.txt`.

A tag like `client/0.2.0-rc.1` makes a pre-release. An app pre-release is built even when the signing below isn't set up, so
start with it. A real app release without signing stops.

All names of the app are in `app.env`. The icons are
`desktop/build/darwin/icons.icns`, `desktop/build/windows/icon.ico` and `packaging/linux/icon.png`.

## Set up once

**1. Repository.** Set `REPO` in `app.env`. In the repository's settings:

- Rules > Rulesets: a tag ruleset for `client/*` and `server/*`, so only you can create, change or
  delete those tags, and one that protects `main`.
- Actions > General: "Require approval for all external contributors", and "Require actions to be pinned to a
  full-length commit SHA".

**2. Environment.** Settings > Environments: make one called `release`. Under "Deployment branches and tags" allow only
the tag `client/*`.

| Kind | Name | What it is |
| --- | --- | --- |
| Environment secret | `MACOS_CERT_P12_BASE64` | the Developer ID Application certificate with its key |
| Environment secret | `MACOS_CERT_PASSWORD` | the password of that .p12 file |
| Environment secret | `AC_APPLE_ID` | the Apple account for notarizing |
| Environment secret | `AC_APP_PASSWORD` | an app-specific password of that account |
| Variable | `MACOS_SIGNING_IDENTITY` | `Developer ID Application: …` |
| Variable | `AC_TEAM_ID` | the Apple team |
| Variable | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | the Entra app that may sign |
| Variable | `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT`, `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE` | where it signs |
| Variable, optional | `LINUX_APP` | `off` leaves the Linux app out. Must be a repository variable |

These are the names k8s-buddy uses, and the same values work. `packaging/macos/set-signing-secrets.sh <file.p12>` stores
the four secrets and `MACOS_SIGNING_IDENTITY`. The others you can see in k8s-buddy's settings.

**3. Azure.** Windows signing has no secret: Azure trusts this repository. On the Entra app that k8s-buddy uses, add a
federated credential:

- Issuer `https://token.actions.githubusercontent.com`, audience `api://AzureADTokenExchange`
- Subject, for a repository made after July 15, 2026:
  `repo:<owner>@<owner id>/<repository>@<repository id>:environment:release`

That is [GitHub's new form](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims), with
the ids in it. The credential of k8s-buddy has the old form without ids, so don't copy it. The ids:
`gh api repos/<owner>/<repository> --jq '.owner.id, .id'`. If Azure refuses the login, its error shows the subject.

**4. The Mac.** `runner/add.sh` adds a user `agent4` with its own runner, labelled `office-release`, to the Mac VM where
k8s-buddy's runner is. It leaves the others alone. Take a token from Settings > Actions > Runners > New self-hosted
runner. It works for one hour. With `runner.tgz`, GitHub's runner for macOS, in the home folder of the VM, run there:

```sh
bash add.sh "$(cat guard.sh)" "<owner>/<repository>" < token
```

`guard.sh` refuses every job but the macOS one of a `client/*` tag. So don't rename the workflow file or that job, and don't
use the label elsewhere. When either changes, run `add.sh` again.

## Private repository

- [Environments, and their secrets and tag rules](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments),
  need GitHub Pro, Team or Enterprise. On Free they don't exist, and when a public repository becomes private, its
  environment secrets are ignored: a real release then stops. Rulesets need the same plans.
- Required reviewers for an environment need Enterprise. In a public repository they are free.
- Hosted runners use up the plan's included minutes. In a public repository they are free. The own Mac costs nothing.
- Outside pull requests: Actions > General has "Run workflows from fork pull requests". Leave it off.
- People who aren't in the repository can't download from its releases.

GitHub [recommends own runners only for private repositories](https://docs.github.com/en/actions/reference/security/secure-use#hardening-for-self-hosted-runners),
as a pull request can bring its own workflow. In a public one, `guard.sh` and the approval above keep others out.

## Linux signatures

apt doesn't check a downloaded `.deb`. Later options: sign `SHA256SUMS.txt` with GPG, GitHub's artifact attestations,
or an own apt repository, where apt does check.

## Try it here

```sh
packaging/build-client.sh 0.0.1
packaging/macos/build-app.sh 0.0.1 build
packaging/macos/build-dmg.sh "build/3D Virtual Office.app" build/3D-Virtual-Office.dmg   # works on this Mac, not signed for others
```
