# Glossary: media-kit

**Media account**:
One place files are stored, reached with its own credentials: a Cloudinary cloud, or one bucket on Cloudflare R2, AWS S3 or another S3-compatible service. Its id never changes, and every file names the Media account that holds it.
_Avoid_: Provider (that is the kind of service), storage, bucket (on its own), slot

**Environment account**:
A Media account set up in the environment instead of the admin panel. It takes new files only while the panel has no Media account, and always keeps serving the files it holds.
_Avoid_: Default account, legacy account

**Upload chain**:
The ordered list of Media accounts tried for a new file. Accounts that cannot take the file are skipped. It never affects files already stored.
_Avoid_: Chain (on its own, that belongs to AI), fallback list, priority

**Main upload chain**:
The Upload chain every type of upload uses unless it has one of its own.
_Avoid_: Global chain, default chain

**Storage cap**:
The most an operator lets a Media account hold before new files go elsewhere.
_Avoid_: Quota, limit (on its own)

**Recorded storage**:
The total size of the files the admin panel knows a Media account holds.
_Avoid_: Usage, used space

**Measured storage**:
The storage a Media account really uses, read from the service itself. It can be larger than Recorded storage when other things are kept there too.
_Avoid_: Actual usage, real size

**Read-only account**:
A Media account that serves and deletes its files but takes no new ones.
_Avoid_: Disabled, archived, retired

**Move**:
Taking files from one Media account to another. Every saved address of a file changes with it, and the old copy is kept for a time so that it can be undone.
_Avoid_: Migration, transfer, sync

**Old copy**:
The file as it still exists on the Media account it was moved from, until it is deleted.
_Avoid_: Backup, original
