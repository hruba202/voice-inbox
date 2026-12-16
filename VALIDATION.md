# Validation — 0.4.3 release candidate

Prepared 2026-12-16 from the currently published repository plus the tested local changes.

- 47 dependency-free Python unittest tests passed against this repository.
- Combined frontend run: 17 Node test-runner entries passed across both repositories.
- Python syntax and JSON files parsed; repository archive integrity checked.
- VoIP compatibility reference: dev commit 77cfcb52834b5d4b530ee69be742163e208e5528.
- The doorbell contains one combined camera/call/messages panel. Voice Inbox remains its recording/storage backend, not a second implementation of that panel.

Pending: GitHub HACS/hassfest, the full Linux HA test jobs, update from the published version on an actual HA instance, and live SIP/RTP/recording checks. Local tests use doubles and do not establish end-to-end operation. No changes were uploaded and no tag or GitHub Release was published.
