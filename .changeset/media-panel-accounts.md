---
"@sahan-sac/media-kit": minor
---

Media accounts can be saved by your app, not only set in the environment.

- `./build-account`: `ACCOUNT_FIELDS` and `buildStorageAccount` check saved values and build a `StorageAccount` for Cloudinary, R2, AWS S3 or another S3 service. There is no limit on the number of accounts.
- `./seal`: AES-256-GCM sealing of the secret fields, with a current and a previous key.
- `./accounts` also exports `parseCloudinaryUrl`, `httpsBase`, `ACCOUNT_ID`, `BUCKET_NAME` and `REGION_NAME`.
- `uploadCandidates` and `withFailover` return the account type they were given.
- `MediaKind` has a new value, `AUDIO`. A `switch` that lists every kind needs a case for it.
- `storageAccountsFromEnv` is unchanged, with its limit of 10 accounts per service.
