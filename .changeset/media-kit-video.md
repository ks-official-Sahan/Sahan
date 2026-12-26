---
"@sahan-sac/media-kit": minor
---

Videos, listings and a chosen account.

- MP4 and WebM up to 100 MB are the `VIDEO` kind (`MEDIA_CONFIG.videos`). `validateMediaUpload` now accepts them: check the kind yourself where you take images or documents only.
- `CloudinaryClient.getAsset` and `deleteAsset` take a resource type, `image` by default. PDFs stay `image`; audio is `video`.
- `CloudinaryClient.listAssets` returns one page of the assets under a prefix, with the next cursor.
- `uploadToMediaLibrary` takes `accountId`, sent to the sign route as `account`. It then never tries another account.
- `RegisterUpload` gets the Cloudinary resource type as an optional fifth argument.
