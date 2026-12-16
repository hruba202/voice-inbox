# Publishing the prepared update

Repository: https://github.com/hruba202/voice-inbox

This is a local release candidate, not an uploaded or published release.

1. Review and upload this repository content, including `.github`, without the outer folder. Preserve the existing repository and integration domain.
2. Run Validate and require HACS, hassfest and all tests to pass. Local tests do not replace these jobs.
3. Test an update of the existing installed version on HA and the actual phone/recorder workflows. Record results in VALIDATION.md.
4. Create a GitHub Release with tag `v0.4.3` from the validated commit. Paste RELEASE_NOTES.md as the user-facing description. Do not use a reviewer discussion as release notes.
5. Publish as the normal latest release only after those checks. A draft or prerelease is useful for testing but is not the normal stable update channel.
6. This repository uses source-tree distribution; hacs.json does not require a separate release ZIP asset. The repository ZIP supplied locally is for updating source files, not a HA backup.

Do not delete existing accounts or integrations. Marketplace catalog approval is separate from releases in this already existing repository. No release or tag was pushed by this preparation task.
