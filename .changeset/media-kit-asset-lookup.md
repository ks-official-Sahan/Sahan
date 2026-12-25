---
"@sahan-sac/media-kit": minor
---

`CloudinaryClient.getAsset` returns `null` only when Cloudinary answers 404. Any other failure (an outage, a timeout, a rate limit, a refused key) now throws a `StorageError` with its `kind`, as the bucket client already does, so an outage no longer reads as a missing file. Callers that treated `null` as "could not read" should catch the error.
